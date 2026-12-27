import type { Prisma } from '@prisma/client'
import { serviceHistoryRequested, serviceRequestHistoryPage, serviceHistoryRows, type ServiceHistoryWindow } from '@/lib/service-request-history'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { existingServiceFiling, serviceFilingMetadata, serviceRequestHash, validServiceRequestKey, ServiceFilingConflict } from '@/lib/service-request-filing-receipt'
import { checkoutTransaction } from '@/lib/checkout-write'
import { inspectionNoteViews } from '@/lib/inspection-notes'
import { InspectionLifecycleError, inspectionLifecycleError } from '@/lib/inspection-lifecycle-error'
import { sendNotification } from '@/lib/notifications'
import { broadcastToRoom } from '@/lib/realtime-broadcast'

/**
 * THE INSPECTION RAIL (Task 91) — "have someone check it before you accept
 * the bulk shipment". The inspectionRequests table existed in the schema
 * from day one with NO route and NO UI. This is the buyer side:
 *
 * POST /api/inspections — request an inspection of the buyer's OWN order:
 *   - 401-first, then 'inspections-create' 10/min.
 *   - The order must exist AND belong to this buyer — a foreign id is a REAL
 *     404 (the platform's no-leak rule, same as order detail).
 *   - inspectorType 'self' (the buyer's own QC team) or 'third_party' (the
 *     platform coordinates an agency) — the buyer declares intent; only an
 *     ADMIN moves the request through pending → scheduled → completed/failed.
 *   - One ACTIVE (pending|scheduled) inspection per order → 409; a completed
 *     or failed one does not block a fresh look at a NEW shipment.
 *   - EVERY admin is told: a durable notification each + a live
 *     'inspection:new' tap on their admin:<id> room (fire-and-forget; the
 *     DB row is the truth, the 30s poll degrades).
 *
 * GET /api/inspections — the buyer's own inspections, newest first, order
 * number embedded, report URL only present when an admin actually recorded
 * one (never invented).
 */

const InspectionCreateSchema = z
  .object({
    orderId: z.string().trim().min(1).max(64),
    inspectorType: z.enum(['self', 'third_party']).default('self'),
    note: z.string().trim().max(500).optional(),
  })
  .strict()

async function tapAllAdmins(event: string, payload: unknown): Promise<void> {
  try {
    const admins = await db.users.findMany({ where: { userType: 'admin' }, select: { id: true } })
    await Promise.all(admins.map((a) => broadcastToRoom(`admin:${a.id}`, event, payload)))
  } catch {
    // Non-fatal: clients degrade to the 30s poll.
  }
}

export async function POST(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
  }

  const rl = checkRateLimit(request, 'inspections-create', 10, 60 * 1000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const body = await request.json().catch(() => null)
    const parsed = InspectionCreateSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid inspection request', details: parsed.error.flatten().fieldErrors },
        { status: 400 }
      )
    }
    const { orderId, inspectorType, note } = parsed.data

    const buyerId = auth.user.id
    const key=request.headers.get('Idempotency-Key')||null
    if(key&&!validServiceRequestKey(key)) throw new InspectionLifecycleError('Use a valid inspection request retry key.',400)
    const hash=key ? serviceRequestHash({orderId,inspectorType,note:note||null}) : null
    const result = await checkoutTransaction(true, async tx => {
      if(key&&hash) {
        const receipt=await existingServiceFiling(tx,'inspection',buyerId,key,hash)
        if(receipt) {
          const inspection=await tx.inspectionRequests.findFirst({where:{id:receipt.id,buyerId}})
          if(!inspection) throw new ServiceFilingConflict('Earlier inspection request is unavailable. Review your request history.',receipt.id)
          return {kind:'replay' as const,inspection,receipt}
        }
      }
      const order = await tx.orders.findFirst({ where: { id: orderId, buyerId }, select: { id: true, orderNumber: true } })
      if (!order) throw new InspectionLifecycleError('Order not found', 404)
      const activeDuplicate = await tx.inspectionRequests.findFirst({
        where: { orderId, status: { in: ['pending', 'scheduled'] } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { id: true },
      })
      if (activeDuplicate) throw new InspectionLifecycleError('This order already has an inspection in progress', 409, activeDuplicate.id)
      const inspection = await tx.inspectionRequests.create({ data: { orderId, buyerId, inspectorType, status: 'pending', requestNote: note || null } })
      const filing=serviceFilingMetadata('inspection',inspection,key,hash)
      await tx.auditLogs.create({ data: { actorId: buyerId, action: 'inspection_requested', entityType: 'inspectionRequests', entityId: inspection.id,
        metadata: JSON.stringify({ orderId, orderNumber: order.orderNumber, inspectorType, note: note || null,...filing.metadata }) } })
      return {kind:'created' as const,order,inspection,receipt:filing.receipt}
    })
    const {inspection,receipt}=result
    const data={inspectionId:inspection.id,status:inspection.status}
    if(result.kind==='replay') return NextResponse.json({success:true,data,filingReceipt:receipt,replayed:true})
    const {order}=result

    // EVERY admin is told — durable each:
    const buyerProfile = await db.buyerProfiles.findUnique({
      where: { userId: auth.user.id },
      select: { fullName: true },
    })
    const admins = await db.users.findMany({ where: { userType: 'admin' }, select: { id: true } })
    await Promise.all(
      admins.map((a) =>
        sendNotification({
          userId: a.id,
          type: 'order',
          title: `Inspection requested — ${order.orderNumber}`,
          body: `${buyerProfile?.fullName || 'A buyer'} asked for a ${inspectorType === 'third_party' ? 'third-party' : 'self'} inspection of order ${order.orderNumber}${note ? `: "${note.slice(0, 160)}"` : ''}.`,
          relatedEntityId: inspection.id,
          relatedServiceKind: 'inspection',
          relatedServiceOrderId: order.id,
        })
      )
    )
    // PLUS one live tap per admin room:
    void tapAllAdmins('inspection:new', {
      inspectionId: inspection.id,
      orderId,
      orderNumber: order.orderNumber,
      inspectorType,
    })

    return NextResponse.json(
      {success:true,data,...(receipt?{filingReceipt:receipt,replayed:false}:{})},
      {status:201}
    )
  } catch (err) {
    if(err instanceof ServiceFilingConflict) return inspectionLifecycleError(new InspectionLifecycleError(err.message,409,err.existingId))!
    const known = inspectionLifecycleError(err)
    if (known) return known
    console.error('POST /api/inspections error:', err)
    return NextResponse.json({ error: 'Failed to request inspection' }, { status: 500 })
  }
}

export async function GET(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
  }

  const rl = checkRateLimit(request, 'inspections-list', 60, 60 * 1000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const buyerId=auth.user.id,query=request.nextUrl.searchParams
    const read=async(client:Prisma.TransactionClient,window:ServiceHistoryWindow|null)=>{
      const loaded = await client.inspectionRequests.findMany({
        where: { buyerId,...(window?{id:{in:window.ids}}:{}) },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        include: { order: { select: { orderNumber: true, totalAmount: true } } },
      })

      const rows=serviceHistoryRows(window,loaded)
      const noteViews=await inspectionNoteViews(rows,client)
      const inspections = rows.map((r) => ({
        id: r.id,
        orderId: r.orderId,
        orderNumber: r.order?.orderNumber ?? null,
        orderTotal: r.order?.totalAmount ?? null,
        inspectorType: r.inspectorType,
        status: r.status,
        reportUrl: r.reportUrl,
        ...noteViews.get(r.id),
        scheduledAt: r.scheduledAt,
        completedAt: r.completedAt,
        createdAt: r.createdAt,
      }))

      return NextResponse.json({success:true,data:{inspections},...(window?{pagination:window.pagination}:{})})
    }
    if(!serviceHistoryRequested(query,'buyer_inspection'))return await read(db,null)
    return await db.$transaction(async tx=>{
      const window=await serviceRequestHistoryPage(tx,'buyer_inspection',buyerId,query)
      if(!window)return NextResponse.json({error:'Inspection history position changed; start a new page.'},{status:400})
      return read(tx,window)
    })
  } catch (err) {
    console.error('GET /api/inspections error:', err)
    return NextResponse.json({ error: 'Failed to load inspections' }, { status: 500 })
  }
}
