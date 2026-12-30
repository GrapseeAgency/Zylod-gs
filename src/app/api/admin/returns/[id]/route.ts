import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { serializeAdminReturn } from '@/lib/admin-returns'
import { listEvidence } from '@/lib/evidence'

/**
 * PATCH /api/admin/returns/[id] — approve or reject a pending buyer return request (ADMIN ONLY).
 *
 * Real behavior (no fake financial truth):
 * - Only a 'pending' request can be approved/rejected; anything else → 409.
 * - Rejection REQUIRES a real note (min 3 chars) — the buyer sees it.
 * - Approving may set a REAL refundAmount decision (≥ 0) on estimatedRefund;
 *   omitting it keeps the buyer's original estimate.
 * - There is deliberately NO bare 'refunded' status flip here: refunds are
 *   recorded via POST /api/admin/returns/[id]/refund, which writes the real
 *   ledger row (with the actual transfer reference) inside one transaction
 *   and THAT record flips the status. Flipping it from this endpoint without
 *   a refund record would fake financial truth → 409.
 * - Every decision is audit-logged (action 'return_reviewed') with the
 *   authenticated admin's id as actor (never client-supplied).
 * - orders.paymentStatus is never modified by this API (no payment rail).
 */

const BodySchema = z.object({
  action: z.enum(['approve', 'reject', 'refunded']),
  note: z.string().max(2000).optional(),
  refundAmount: z.number().min(0).optional(),
}).strict()

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireUserType(request, ['admin'])
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: auth.error || 'Admin authentication required' }, { status: 401 })
  }

  const rl = checkRateLimit(request, 'admin-returns-action', 30, 60 * 1000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const { id } = await params

    let body: unknown
    try {
      body = await request.json()
    } catch {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
    }

    const parsed = BodySchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid payload', issues: parsed.error.flatten().fieldErrors },
        { status: 400 }
      )
    }
    const { action, note, refundAmount } = parsed.data

    // A bare 'refunded' status flip is no longer allowed — the real refunds
    // rail records the ledger row (with the actual transfer reference) and
    // THAT record flips the status inside one transaction.
    if (action === 'refunded') {
      return NextResponse.json(
        {
          error:
            "Returns cannot be marked as refunded with this endpoint — refunds are recorded via POST /api/admin/returns/[id]/refund, which writes the real refund ledger row (with the actual transfer reference) and flips the status itself. A bare status flip without a refund record would fake financial truth.",
        },
        { status: 409 }
      )
    }

    if (refundAmount !== undefined && !Number.isFinite(refundAmount)) {
      return NextResponse.json(
        { error: 'refundAmount must be a finite number of at least 0' },
        { status: 422 }
      )
    }

    // Rejection requires a real, visible note (honest decision record).
    const trimmedNote = (note ?? '').trim()
    if (action === 'reject' && trimmedNote.length < 3) {
      return NextResponse.json(
        { error: 'A rejection note of at least 3 characters is required — the buyer will see this decision on their order.' },
        { status: 422 }
      )
    }

    const existing = await db.returnRequests.findUnique({ where: { id } })
    if (!existing) {
      return NextResponse.json({ error: 'Return request not found' }, { status: 404 })
    }

    // Server-side transition guard: only pending → approved/rejected is legal.
    if (existing.status !== 'pending') {
      return NextResponse.json(
        { error: `This return request (${existing.returnNumber}) is already '${existing.status}' — only pending requests can be approved or rejected.` },
        { status: 409 }
      )
    }

    if (action === 'approve' && refundAmount !== undefined && refundAmount > existing.estimatedRefund + 1e-8) {
      return NextResponse.json({ error: 'Approved refund cannot exceed the verified return estimate' }, { status: 422 })
    }
    if(action==='approve'){
      const proposed=refundAmount??existing.estimatedRefund
      if(!Number.isSafeInteger(Math.round(proposed*100)) || proposed<=0 || Math.abs(proposed-Math.round(proposed*100)/100)>1e-8){
        return NextResponse.json({error:'Approve a positive refund in whole poisha. If no financial remedy is due, record a reasoned rejection or use the separate complaint process.'},{status:422})
      }
    }
    const adminId = auth.user.id
    const now = new Date()
    const updated = await db.$transaction(async tx=>{
      const changed = await tx.returnRequests.updateMany({
      where: { id,status:'pending' },
      data:
        action === 'approve'
          ? {
              status: 'approved',
              resolutionNote: trimmedNote.length > 0 ? trimmedNote : null,
              resolvedById: adminId,
              resolvedAt: now,
              // The admin's real refund decision, when explicitly provided.
              ...(refundAmount !== undefined
                ? { estimatedRefund: Math.round(refundAmount * 100) / 100 }
                : {}),
            }
          : {
              status: 'rejected',
              resolutionNote: trimmedNote,
              resolvedById: adminId,
              resolvedAt: now,
            },
      })
      if(changed.count!==1) return null
      const row=await tx.returnRequests.findUniqueOrThrow({where:{id}})
      await tx.auditLogs.create({
      data: {
        actorId: adminId,
        action: 'return_reviewed',
        entityType: 'returnRequests',
        entityId: row.id,
        metadata: JSON.stringify({
          returnNumber: row.returnNumber,
          decision: action,
          adminId: adminId,
          previousStatus: existing.status,
          newStatus: row.status,
          ...(refundAmount !== undefined ? { refundAmount: row.estimatedRefund } : {}),
          note: row.resolutionNote,
        }),
      },
      })
      await tx.notifications.create({data:{userId:row.buyerId,type:'payment',title:action==='approve'?'Return reviewed and approved':'Return rejected',body:action==='approve'?`Return ${row.returnNumber} approved for ৳${row.estimatedRefund.toLocaleString()}. This is not a completed refund.`:`Return ${row.returnNumber} rejected. Review the decision note.`,relatedEntityId:row.orderId,relatedReturnId:row.id}})
      return row
    })
    if(!updated) return NextResponse.json({error:'Return was already reviewed; reload the current decision'},{status:409})

    // Serialize the updated row exactly like GET so the UI can replace state
    // (includes the real refunds ledger, if any, for refundTotal accuracy,
    // and the real seller receipts + supplier denominator, Task 60-a).
    const items = await db.returnRequestItems.findMany({ where: { returnRequestId: updated.id } })
    const refunds = await db.refunds.findMany({
      where: { returnRequestId: updated.id },
      orderBy: { createdAt: 'desc' },
    })
    const receiptRows = await db.returnReceipts.findMany({
      where: { returnRequestId: updated.id },
      orderBy: { createdAt: 'asc' },
    })
    const itemSupplierRows = items.length
      ? await db.orderItems.findMany({
          where: { id: { in: items.map((i) => i.orderItemId) } },
          select: { id: true, quantity: true, subOrder: { select: { supplierId: true } } },
        })
      : []
    const supplierCount = new Set(itemSupplierRows.map((i) => i.subOrder.supplierId)).size
    const order = await db.orders.findUnique({
      where: { id: updated.orderId },
      select: {
        orderNumber: true,
        paymentStatus: true,
        financialSnapshot: true,
        subOrders: { select: { status: true } },
      },
    })
    const buyerUser = await db.users.findUnique({
      where: { id: updated.buyerId },
      select: { id: true, email: true, buyerProfile: { select: { fullName: true } } },
    })

    return NextResponse.json({
      success: true,
      data: serializeAdminReturn(
        updated,
        items,
        order,
        buyerUser
          ? { id: buyerUser.id, email: buyerUser.email, fullName: buyerUser.buyerProfile?.fullName ?? null }
          : null,
        refunds,
        // The row's real evidence metadata so the queue UI can replace state
        // without losing the evidence section (same shape as the list GET).
        await listEvidence('return', updated.id),
        receiptRows,
        supplierCount, undefined,
        new Map(itemSupplierRows.map(i => [i.id, { supplierId: i.subOrder.supplierId, quantity: i.quantity }]))
      ),
      message:
        action === 'approve'
          ? `Return request ${updated.returnNumber} approved.`
          : `Return request ${updated.returnNumber} rejected. The buyer can see the decision note on their order.`,
    })
  } catch (error) {
    console.error('Admin returns PATCH error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
