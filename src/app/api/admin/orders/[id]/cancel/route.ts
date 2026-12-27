import { transferEvidenceSchema, validateExternalTransfer, recordExternalTransfer, assertUnusedTransferReference, TransferEvidenceConflict } from '@/lib/outbound-transfers'
import { inventoryChange, InventoryGridError } from '@/lib/inventory-quantity-grid'
import { restorationBasisConflict } from '@/lib/order-restoration-basis'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { broadcastToRoom } from '@/lib/realtime-broadcast'
import { notifyBackInStock, notifyVariantBackInStock } from '@/lib/stock-alerts'

/** Admin reconciliation of a wholly pre-fulfillment cancellation. No
 * physical recovery is invented and no transfer is initiated here. Unpaid
 * orders without an outstanding claimed receipt can be cancelled. A verified
 * order can be cancelled only against one exact externally completed refund,
 * with evidence and no existing released proceeds or recorded returns. */
const RATE_LIMIT = { limit: 20, windowMs: 60_000 }

const bodySchema = z
  .object({
    reason: z.string().trim().min(1).max(500).optional(),
    refund:z.object({method:z.enum(['bank_transfer','mobile_banking','cash']),reference:z.string().trim().min(4).max(120), transferEvidence:transferEvidenceSchema}).strict().optional(),
  })
  .strict()

/** Internal control-flow signal: lost the concurrent-cancel race. */
class ConcurrentCancelError extends Error {}
class CancelReconcileError extends Error { constructor(message:string, public status=409){super(message)} }
const cents=(n:number)=>Math.round(n*100)
const CANCELLABLE=['pending','confirmed']

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  // 1) Admin-only — 401 before anything else.
  const authResult = await requireUserType(request, ['admin'])
  if (!authResult.authenticated || !authResult.user) {
    return NextResponse.json({ error: authResult.error || 'Admin access required' }, { status: 401 })
  }

  // 2) Rate limit second.
  const rl = checkRateLimit(request, 'admin-order-cancel', RATE_LIMIT.limit, RATE_LIMIT.windowMs)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const { id } = await params

    // Optional reason — strict body, absent/empty JSON means no reason.
    let reason: string | undefined
    let refund: z.infer<typeof bodySchema>['refund']
    const raw = await request.text().catch(() => '')
    if (raw.trim().length > 0) {
      let parsedJson: unknown
      try {
        parsedJson = JSON.parse(raw)
      } catch {
        return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
      }
      const parsed = bodySchema.safeParse(parsedJson)
      if (!parsed.success) {
        const issue = parsed.error.issues[0]
        return NextResponse.json(
          { error: issue ? `${issue.path.join('.') || 'body'}: ${issue.message}` : 'Invalid request body' },
          { status: 400 }
        )
      }
      reason = parsed.data.reason
      refund = parsed.data.refund
    }

    // 3) Load the order with everything the cancel touches.
    const order = await db.orders.findUnique({
      where: { id },
      include: {
        subOrders: {
          select: {
            id: true,
            status: true,
            supplierId: true,
            subtotal: true,
            shippingCost: true,
            items: { select: { id: true, productId: true, variantId: true, quantity: true } },
          },
        },
        payments: { select: { id: true, status: true, amount: true,paidAt:true,transactionId:true } },
      },
    })
    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 })
    }

    const active = order.subOrders.filter((so) => so.status !== 'cancelled')
    if (active.length === 0) {
      return NextResponse.json({ error: 'This order is already cancelled' }, { status: 409 })
    }

    if (active.some(so=>!CANCELLABLE.includes(so.status))) return NextResponse.json({error:'Packed, shipped, delivered, or returned goods must be physically reconciled via the return/dispute workflow; cannot restore stock by force cancellation.'},{status:409})
    const adminId=authResult.user.id
    const result = await db.$transaction(async (tx) => {
      const current = await tx.orders.findUniqueOrThrow({where:{id:order.id},include:{payments:true,subOrders:{select:{id:true,status:true}}}})
      const currentActive=current.subOrders.filter(so=>so.status!=='cancelled')
      if(currentActive.length!==active.length || currentActive.some(so=>!CANCELLABLE.includes(so.status)||!active.some(a=>a.id===so.id))) throw new ConcurrentCancelError()
      const basisConflict = await restorationBasisConflict(tx, current.financialSnapshot, active.flatMap(so => so.items))
      if (basisConflict) throw new CancelReconcileError(basisConflict)
      if(current.payments.some(p=>p.status==='pending'&&p.transactionId)) throw new CancelReconcileError('An external payment claim is awaiting verification; reconcile it before cancellation.')
      if(await tx.returnRequests.findFirst({where:{orderId:current.id,status:{not:'rejected'}},select:{id:true}}) ||
         await tx.refunds.findFirst({where:{orderId:current.id,status:'processed'},select:{id:true}})) throw new CancelReconcileError('Existing return/refund remedies must be reconciled before cancellation.')
      const receipts=current.payments.filter(p=>p.status==='success')
      const paid=receipts.reduce((n,p)=>n+cents(p.amount),0)
      const verifiedMoney=paid>0||['paid','partial'].includes(current.paymentStatus)
      const holds=await tx.escrowAccounts.findMany({where:{orderId:current.id}})
      if(holds.some(h=>h.status!=='held')||holds.reduce((n,h)=>n+cents(h.amount),0)>paid) throw new CancelReconcileError('Legacy/released or inconsistent supplier funds require separate finance reconciliation.')
      let refundRecordId:string|null=null
      if(verifiedMoney){
        if(!refund||!reason?.trim()) throw new CancelReconcileError('Verified receipts require a reason and evidence of the exact already-completed external cancellation refund.')
        if(paid<=0||paid>cents(current.totalAmount)||receipts.some(p=>!p.paidAt)) throw new CancelReconcileError('Verified historical receipts are inconsistent or missing timestamps; reconcile before cancellation.')
        const lastPaidAt=new Date(Math.max(...receipts.map(p=>p.paidAt!.getTime())))
        const settledAt=validateExternalTransfer(refund.transferEvidence,paid/100,lastPaidAt)
        const referenceKey=await assertUnusedTransferReference(tx,refund.reference)
        const evidence=await recordExternalTransfer(tx,{rail:'cancellation_refund',ledgerEntryId:current.id,beneficiaryUserId:current.buyerId,amount:paid/100,method:refund.method,reference:refund.reference,referenceKey,evidence:refund.transferEvidence,settledAt,actorId:adminId,scopeJson:JSON.stringify({cancelledSubOrderIds:currentActive.map(so=>so.id)})})
        refundRecordId=evidence.id
      }else if(refund||current.paymentStatus!=='unpaid'){
        throw new CancelReconcileError('An unpaid order cannot claim a refunded transfer or proceed from an unknown payment state.')
      }
      // The CAS includes pre-pack states, not merely "not cancelled".
      const cancelled = await tx.subOrders.updateMany({
        where: { id: { in: active.map(so=>so.id) },status:{in:CANCELLABLE} },
        data: { status:'cancelled' }
      })
      if(cancelled.count!==active.length) throw new ConcurrentCancelError()
      await tx.deliveryAssignments.updateMany({where:{subOrderId:{in:active.map(so=>so.id)},status:'active'},data:{status:'cancelled',completedAt:new Date()}})
      const paymentsFailed=await tx.payments.updateMany({where:{orderId:current.id,status:'pending',transactionId:null},data:{status:'failed'}})
      // Successfully received historical receipts remain success records.
      // The separate attested outgoing ledger proves the reversal.
      const refundedAmount=verifiedMoney?paid/100:0
      const totalAmount=verifiedMoney?current.totalAmount:0
      const paymentStatus=verifiedMoney?'refunded':'unpaid'
      const paymentsRefunded=0
      if(verifiedMoney){
        await tx.escrowAccounts.updateMany({where:{orderId:current.id,status:'held'},data:{status:'refunded'}})
      }
      await tx.orders.update({where:{id:current.id},data:{totalAmount,paymentStatus}})
      await tx.notifications.create({data:{userId:current.buyerId,type:'order',title:'Order cancellation recorded',body:verifiedMoney?`Order ${current.orderNumber} cancelled; an operator recorded an external refund of ৳${refundedAmount.toLocaleString()} against reference ${refund!.reference}.`:`Order ${current.orderNumber} cancelled before fulfillment. No verified receipt was recorded.`,relatedEntityId:current.id}})

      // Restore stock exactly inversely to the orders POST decrement.
      const items = active.flatMap((so) => so.items)
      const stockFeed = new Map<
        string,
        { stockQuantity: number; unit: string; bundleSize: number | null; soldCount: number }
      >()
      // Task 65: variant goods this force-cancel puts back — each completes
      // only the watches pinned to THAT variant.
      const variantFeed = new Map<string, string>() // variantId → productId
      for (const item of items) {
        if (!Number.isFinite(item.quantity) || item.quantity <= 0) throw new CancelReconcileError('The recorded order quantity must be reconciled before cancellation.')
        const owner = await tx.products.findUnique({ where: { id: item.productId },
          select: { stockQuantity: true, soldCount: true, inventoryRevision: true, unit: true, bundleSize: true } })
        if (!owner) throw new CancelReconcileError('Original inventory is missing; reconcile before cancellation.')
        const stock = inventoryChange(owner.stockQuantity, item.quantity), sold = inventoryChange(owner.soldCount, -item.quantity)
        if (item.variantId) {
          const variant = await tx.productVariants.findFirst({ where: { id: item.variantId, productId: item.productId }, select: { stockQuantity: true } })
          if (!variant) throw new CancelReconcileError('The original inventory option must be reconciled before cancellation.')
          const restored = inventoryChange(variant.stockQuantity, item.quantity)
          const changed = await tx.productVariants.updateMany({ where: { id: item.variantId, productId: item.productId, stockQuantity: restored.matches },
            data: { stockQuantity: restored.next } })
          if (changed.count !== 1) throw new ConcurrentCancelError()
          variantFeed.set(item.variantId, item.productId)
        }
        const changed = await tx.products.updateMany({ where: { id: item.productId, inventoryRevision: owner.inventoryRevision,
          stockQuantity: stock.matches, soldCount: sold.matches },
          data: { stockQuantity: stock.next, soldCount: sold.next, inventoryRevision: { increment: 1 } } })
        if (changed.count !== 1) throw new ConcurrentCancelError()
        stockFeed.set(item.productId, { stockQuantity: stock.next, unit: owner.unit, bundleSize: owner.bundleSize, soldCount: sold.next })
      }

      await tx.auditLogs.create({
        data: {
          actorId: authResult.user!.id,
          action: 'order_force_cancelled',
          entityType: 'orders',
          entityId: order.id,
          metadata: JSON.stringify({
            actorType: 'admin',
            orderNumber: order.orderNumber,
            force: true,
            reason: reason ?? null,
            before: {
              subOrderStatuses: order.subOrders.map((so) => so.status),
              paymentStatus: order.paymentStatus,
              totalAmount: order.totalAmount,
            },
            after: {
              subOrdersCancelled: cancelled.count,
              paymentsFailed: paymentsFailed.count,
              paymentsRefunded,
              refundedAmount: Math.round(refundedAmount * 100) / 100,
              itemsRestored: items.length,
              paymentStatus,
              totalAmount,
              refundRecordId,
              verifiedReceiptsReconciled:verifiedMoney?receipts.length:0,
            },
          }),
        },
      })

      return {
        subOrdersCancelled: cancelled.count,
        paymentsFailed: paymentsFailed.count,
        paymentsRefunded,
        refundedAmount,
        itemsRestored: items.length,
        paymentStatus,
        totalAmount,
        refundRecordId,
        verifiedReceiptsReconciled:verifiedMoney?receipts.length:0,
        stockFeed,
        variantFeed,
      }
    })

    // 5) Fire-and-forget broadcasts of REAL persisted state.
    const affectedSupplierIds = [...new Set(active.map((so) => so.supplierId))]
    const admins = await db.users.findMany({
      where: { userType: 'admin' },
      select: { id: true },
    })
    const cancelPayload = {
      orderId: order.id,
      orderNumber: order.orderNumber,
      force: true,
      paymentStatus: result.paymentStatus,
      refundedAmount: Math.round(result.refundedAmount * 100) / 100,
      subOrdersCancelled: result.subOrdersCancelled,
      totalAmount: result.totalAmount,
    }
    void Promise.allSettled([
      broadcastToRoom(`order:${order.id}`, 'order:cancelled', cancelPayload),
      ...affectedSupplierIds.map((supplierId) =>
        broadcastToRoom(`seller:${supplierId}`, 'order:cancelled', cancelPayload)
      ),
      ...admins.map((admin) =>
        broadcastToRoom(`admin:${admin.id}`, 'order:cancelled', cancelPayload)
      ),
      ...[...result.stockFeed.entries()].map(([productId, s]) =>
        broadcastToRoom(`product:${productId}`, 'product:stock', {
          productId,
          stockQuantity: s.stockQuantity,
          unit: s.unit,
          bundleSize: s.bundleSize,
          soldCount: s.soldCount,
          inStock: s.stockQuantity > 0,
        })
      ),
    ])
    // Task 61: force-cancel restores stock too — event-driven back-in-stock
    // evaluation (no cron), after commit, fire-and-forget.
    for (const productId of result.stockFeed.keys()) {
      notifyBackInStock(productId)
    }
    // Task 65: variant goods restored by this force-cancel complete the
    // watches pinned to THAT variant only.
    for (const [variantId, productId] of result.variantFeed) {
      notifyVariantBackInStock(productId, variantId)
    }

    return NextResponse.json({
      success: true,
      data: {
        orderId: order.id,
        orderNumber: order.orderNumber,
        subOrdersCancelled: result.subOrdersCancelled,
        paymentsFailed: result.paymentsFailed,
        paymentsRefunded: result.paymentsRefunded,
        refundRecordId:result.refundRecordId,
        verifiedReceiptsReconciled:result.verifiedReceiptsReconciled,
        refundedAmount: Math.round(result.refundedAmount * 100) / 100,
        itemsRestored: result.itemsRestored,
        paymentStatus: result.paymentStatus,
        totalAmount: result.totalAmount,
      },
    })
  } catch (error) {
    if (error instanceof InventoryGridError) return NextResponse.json({ error: 'Stock counters are inconsistent; reconcile inventory before cancellation.' }, { status: 409 })
    if(error instanceof CancelReconcileError||error instanceof TransferEvidenceConflict) return NextResponse.json({error:error.message},{status:error.status})
    if (error instanceof ConcurrentCancelError) {
      return NextResponse.json(
        { error: 'This order was just updated by another request — reload and try again' },
        { status: 409 }
      )
    }
    console.error('Admin order force-cancel error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
