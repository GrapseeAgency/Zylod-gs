import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { checkoutTransaction, isCheckoutBusy } from '@/lib/checkout-write'
import { realRescheduleCalendarDate, rescheduleCalendarEvidence } from '@/lib/order-reschedule-date'
import {Prisma,type orderReschedules} from '@prisma/client'
import {originalPreference,preferenceKey,PreferenceProblem,priorPreference,reschedulableStatuses} from '@/lib/buyer-reschedule-filing'

/**
 * The delivery-reschedule circuit (audit unit 20).
 *
 * POST /api/orders/[id]/reschedule — the BUYER-OWNER asks for a different
 *      delivery date/window on THEIR order. The old page faked the whole
 *      thing with a setTimeout "Delivery Rescheduled" screen and a
 *      hard-coded order number; nothing was ever persisted and no seller
 *      ever heard about it.
 *      Guards: 401-first (buyer only) → rate limit → ownership (foreign or
 *      phantom order = the SAME 404) → the order must still be reschedulable
 *      (delivered / cancelled / returned are final) → ONE pending request
 *      per order (409 — honest friction beats ambiguous duplicates) →
 *      Zod strict body.
 *      Persisted atomically: orderReschedules row (status pending) + auditLogs row +
 *      a durable notifications row per supplier feed (the seller side of
 *      the circuit — the subOrders' suppliers' users in one findMany).
 *      This records a request only; no delivery date or seller/carrier
 *      confirmation is applied by this existing endpoint.
 *
 * GET /api/orders/[id]/reschedule — the owner (or admin) lists the
 *      reschedule requests for the order, newest first.
 */

const rescheduleSchema = z
  .object({
    requestedDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'requestedDate must be a YYYY-MM-DD date'),
    window: z.enum(['morning', 'afternoon']),
    instructions: z.string().trim().max(500, 'Instructions are limited to 500 characters').optional().nullable(),
  })
  .strict()

class RescheduleProblem extends Error {
  constructor(message: string, readonly status: number) { super(message) }
}

function requestView(row: orderReschedules, evidence: ReturnType<typeof rescheduleCalendarEvidence>) {
  return { id: row.id, requestedDate: row.requestedDate.toISOString(), ...evidence,
    window: row.window, instructions: row.instructions, status: row.status,
    confirmationStatus: row.status === 'pending' ? 'not_confirmed' : null,
    createdAt: row.createdAt.toISOString() }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUserType(request, ['buyer'])
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
  }
  const rl = checkRateLimit(request, 'order-reschedule-write', 5, 60_000)
  if (!rl.ok) return rateLimitResponse(rl)

  const { id } = await params
  const userId = auth.user.id // narrow once for the tx closure
  try {
    const parsed = rescheduleSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid reschedule payload' },
        { status: 400 }
      )
    }

    const { requestedDate, window } = parsed.data
    const instructions = parsed.data.instructions?.trim() || null
    const key=preferenceKey(request.headers.get('Idempotency-Key'),false),terms={requestedDate,window,instructions}
    const file=()=>checkoutTransaction(true, async tx => {
      if(key){const original=await priorPreference(tx,userId,id,key,terms);if(original)return {keyed:true as const,created:false,data:original}}
      const order = await tx.orders.findUnique({
        where: { id },
        select: { id: true, orderNumber: true, buyerId: true, subOrders: { select: { supplierId: true, status: true } } },
      })
      if (!order || order.buyerId !== userId) throw new RescheduleProblem('Order not found', 404)
      const eligible=order.subOrders.filter(s=>reschedulableStatuses.has(s.status))
      if (!eligible.length) {
        throw new RescheduleProblem(order.subOrders.length&&order.subOrders.every(s=>['delivered','cancelled','returned'].includes(s.status))?'Every shipment on this order is already delivered/closed — there is no delivery left to reschedule.':'This order has no known open shipment to reschedule.', 409)
      }

      // A date-only request is not permission to silently roll February 30
      // into March. Retain the existing server-local future-day policy.
      if (!realRescheduleCalendarDate(requestedDate)) throw new RescheduleProblem('Enter an actual calendar date (YYYY-MM-DD).', 400)
      const requested = new Date(`${requestedDate}T00:00:00`)
      if (Number.isNaN(requested.getTime())) throw new RescheduleProblem('requestedDate is not a valid date', 400)
      const today = new Date(); today.setHours(0, 0, 0, 0)
      if (requested.getTime() <= today.getTime()) throw new RescheduleProblem('Pick a future date — the delivery cannot move into the past.', 400)

      // Existing one-pending policy must be checked within the SAME
      // transaction as the request, audit and durable supplier notices.
      const pending = await tx.orderReschedules.findMany({
        where: { orderId: order.id, status: 'pending' },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 2,
      })
      if (pending.length) {
        const row = pending[0]
        const logs = await tx.auditLogs.findMany({ where: { entityType: 'orderReschedules', action: 'delivery_reschedule_requested', entityId: row.id, actorId: userId },
          select: { metadata: true } })
        const evidence = rescheduleCalendarEvidence(logs.map(l => l.metadata))
        const sameIntent = pending.length === 1 && evidence.requestedCalendarDate === requestedDate
          && row.window === window && row.instructions === instructions
        if(key)throw new PreferenceProblem(409,'OTHER_PENDING_RESCHEDULE_EXISTS')
        return { keyed:false as const,order, row, evidence, existing: true as const, sameIntent, multiplePending: pending.length > 1 }
      }

      const row = await tx.orderReschedules.create({
        data: { orderId: order.id, buyerId: userId, requestedDate: requested, window, instructions },
      })
      const metadata = JSON.stringify({ orderId: order.id, orderNumber: order.orderNumber, requestedDate, window })
      await tx.auditLogs.create({ data: { actorId: userId, action: 'delivery_reschedule_requested',
        entityType: 'orderReschedules', entityId: row.id, metadata } })

      // Only suppliers with a presently open shipment, one durable notice per actual
      // supplier user. A committed pending request cannot lose this record
      // due to a separate post-commit notification creation failure.
      const supplierIds = [...new Set(eligible.map(s => s.supplierId))]
      const sellerUsers = supplierIds.length ? await tx.supplierProfiles.findMany({
        where: { id: { in: supplierIds } }, select: { userId: true },
      }) : []
      const userIds = [...new Set(sellerUsers.map(s => s.userId).filter((v): v is string => Boolean(v)))]
      const noticeCount = userIds.length ? (await tx.notifications.createMany({
        data: userIds.map(userId => ({
          userId, type: 'order', title: `Reschedule request — ${order.orderNumber}`,
          body: `The buyer requested ${requestedDate} (${window === 'morning' ? '8:00 AM–12:00 PM' : '12:00 PM–4:00 PM'}). This is a pending request, not a confirmed delivery date. Open the seller order details for the buyer’s note.`,
          relatedEntityId: order.id,
        })),
      })).count : 0
      const filing=await tx.buyerRescheduleFilings.create({data:{requestId:row.id,orderId:order.id,buyerId:userId,requestKey:key,orderNumber:order.orderNumber,requestedDate:row.requestedDate,requestedCalendarDate:requestedDate,window,instructions,noticeCount,filedAt:row.createdAt}})
      if(userIds.length)await tx.rescheduleSupplierRecipients.createMany({data:userIds.map(supplierUserId=>({requestId:row.id,supplierUserId,filedAt:row.createdAt}))})
      if(key)return {keyed:true as const,created:true,data:originalPreference(filing)}
      return { keyed:false as const,order, row, evidence: rescheduleCalendarEvidence([metadata]), existing: false as const, noticeCount }
    })
    let result
    try{result=await file()}catch(e){
      if(!key||!(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002')&&!isCheckoutBusy(e))throw e
      const original=await db.$transaction(tx=>priorPreference(tx,userId,id,key,terms));if(!original)throw e
      result={keyed:true as const,created:false,data:original}
    }
    if(result.keyed)return NextResponse.json({success:true,created:result.created,data:result.data,noticeCount:result.data.noticeCount},{status:result.created?201:200,headers:{'Cache-Control':'private, no-store'}})

    const data = { ...requestView(result.row, result.evidence), orderId: result.order.id, orderNumber: result.order.orderNumber }
    if (result.existing) {
      return NextResponse.json({
        error: result.multiplePending ? 'This order has multiple earlier pending requests. Review the recorded history before requesting another date.'
          : result.sameIntent ? 'This exact request is already pending; no new request was recorded.'
          : 'This order already has a pending reschedule request — track it from the order page.',
        existingRequestId: result.row.id, sameIntent: result.sameIntent, multiplePending: result.multiplePending, data,
      }, { status: 409 })
    }
    return NextResponse.json({ success: true, data, noticeCount: result.noticeCount,
      message: 'Reschedule request recorded and pending. The delivery date has not been changed or confirmed.' }, { status: 201 })
  } catch (error) {
    if(error instanceof PreferenceProblem)return NextResponse.json({error:error.code,code:error.code},{status:error.status,headers:{'Cache-Control':'private, no-store'}})
    if (error instanceof RescheduleProblem) return NextResponse.json({ error: error.message }, { status: error.status })
    if (isCheckoutBusy(error)) return NextResponse.json({ error: 'The request is temporarily busy. Reload the existing request history before retrying.' }, { status: 503, headers: { 'Retry-After': '2' } })
    console.error('Order reschedule POST error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUserType(request, ['buyer', 'admin'])
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
  }
  const rl = checkRateLimit(request, 'order-reschedule-read', 60, 60_000)
  if (!rl.ok) return rateLimitResponse(rl)

  const { id } = await params
  try {
    const order = await db.orders.findUnique({
      where: { id },
      select: { id: true, buyerId: true },
    })
    if (!order || (auth.user.userType !== 'admin' && order.buyerId !== auth.user.id)) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 })
    }
    const q=request.nextUrl.searchParams,raw=q.get('cursor'),size=q.get('limit')??'20'
    const bad=()=>NextResponse.json({code:'INVALID_RESCHEDULE_PAGE',error:'Invalid delivery preference history page.'},{status:400,headers:{'Cache-Control':'private, no-store'}})
    if(q.getAll('limit').length>1||q.getAll('cursor').length>1||!/^\d{1,2}$/.test(size)||+size<1||+size>50)return bad()
    const scope=JSON.stringify([auth.user.id,auth.user.userType,order.buyerId,order.id])
    let anchor:{at:Date;id:string}|null=null
    if(raw!==null)try{
      if(raw.length>1800)throw Error()
      const c=JSON.parse(Buffer.from(raw,'base64url').toString()),at=new Date(c.at)
      if(c.v!==1||c.scope!==scope||at.toISOString()!==c.at||typeof c.id!=='string'||!c.id||c.id.length>160)throw Error()
      anchor={at,id:c.id}
    }catch{return bad()}
    const selected=await db.orderReschedules.findMany({
      where:{orderId:order.id,buyerId:order.buyerId,...(anchor?{OR:[{createdAt:{lt:anchor.at}},{createdAt:anchor.at,id:{lt:anchor.id}}]}:{})},
      orderBy:[{createdAt:'desc'},{id:'desc'}],take:+size+1,
    })
    const rows=selected.slice(0,+size),last=rows.at(-1)
    const nextCursor=selected.length>+size&&last?Buffer.from(JSON.stringify({v:1,scope,at:last.createdAt.toISOString(),id:last.id})).toString('base64url'):null
    const logs = rows.length ? await db.auditLogs.findMany({
      where: { entityType: 'orderReschedules', action: 'delivery_reschedule_requested',
        entityId: { in: rows.map(r => r.id) }, actorId: order.buyerId },
      select: { entityId: true, metadata: true },
    }) : []
    const byRequest = new Map<string, (string | null)[]>()
    for (const log of logs) if (log.entityId) {
      const list = byRequest.get(log.entityId) ?? []
      list.push(log.metadata); byRequest.set(log.entityId, list)
    }
    return NextResponse.json({ success: true,
      data: rows.map(r => requestView(r, rescheduleCalendarEvidence(byRequest.get(r.id) ?? []))),
      nextCursor,hasMore:nextCursor!==null,
    },{headers:{'Cache-Control':'private, no-store'}})
  } catch (error) {
    console.error('Order reschedule GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
