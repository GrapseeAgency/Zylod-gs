import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { restorationBasisConflict } from '@/lib/order-restoration-basis'
import { inventoryChange, InventoryGridError } from '@/lib/inventory-quantity-grid'
import { authenticateRequest } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { broadcastToRoom } from '@/lib/realtime-broadcast'
import { notifyBackInStock, notifyVariantBackInStock } from '@/lib/stock-alerts'

/** Buyer self-service cancellation, only for unpaid pre-pack shipments
 * without outstanding claimed external transfers. Partial cancellation derives
 * the remaining charge from live shipment rows inside the transaction, and
 * fails closed if an order-level discount or charge has no allocation rule.
 * Reference-free pending instructions follow the actual outstanding amount.
 * Inventory restoration, cancellation, and audit commit atomically.
 */
const RATE_LIMIT = { limit: 10, windowMs: 60_000 }

const CANCELLABLE_SUBORDER_STATUSES = ['pending', 'confirmed'] as const

const cancelBodySchema = z
  .object({
    subOrderIds: z.array(z.string().min(1)).min(1).max(50).optional(),
  })
  .strict()

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  // 1) Auth first — 401 before anything else.
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  // 2) Rate limit second.
  const rl = checkRateLimit(request, 'order-cancel', RATE_LIMIT.limit, RATE_LIMIT.windowMs)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const { id } = await params

    // Optional scoped body — absent/invalid JSON means "whole order".
    let scopedIds: string[] | null = null
    const raw = await request.text().catch(() => '')
    if (raw.trim().length > 0) {
      let parsedJson: unknown
      try {
        parsedJson = JSON.parse(raw)
      } catch {
        return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
      }
      const parsed = cancelBodySchema.safeParse(parsedJson)
      if (!parsed.success) {
        const issue = parsed.error.issues[0]
        return NextResponse.json(
          { error: issue ? `${issue.path.join('.') || 'body'}: ${issue.message}` : 'Invalid request body' },
          { status: 400 }
        )
      }
      if (parsed.data.subOrderIds && parsed.data.subOrderIds.length > 0) {
        scopedIds = [...new Set(parsed.data.subOrderIds)]
      }
    }

    // 3) Ownership — buyer-owner only, no-leak 404 otherwise.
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
      },
    })
    if (!order || order.buyerId !== auth.user.id) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 })
    }

    // 4a) Money guard — verified payment means the seller already holds the
    // funds; self-service cannot claw that back.
    if (order.paymentStatus !== 'unpaid') {
      return NextResponse.json(
        {
          error: `This order is ${order.paymentStatus} — paid orders cannot be self-cancelled. Contact the supplier for a refund.`,
        },
        { status: 409 }
      )
    }

    // 4b) Whole-order state guards.
    const allCancelled =
      order.subOrders.length > 0 &&
      order.subOrders.every((so) => so.status === 'cancelled')
    if (allCancelled) {
      return NextResponse.json({ error: 'This order is already cancelled' }, { status: 409 })
    }

    // Resolve the target set: the scoped shipments, or — for a whole-order
    // cancel — every shipment still pending|confirmed (already-cancelled
    // shipments from an earlier partial cancel are simply skipped; the
    // buyer's intent is "cancel everything that can still be cancelled").
    let selected = order.subOrders.filter((so) =>
      CANCELLABLE_SUBORDER_STATUSES.includes(so.status as 'pending' | 'confirmed')
    )
    if (scopedIds) {
      const known = new Set(order.subOrders.map((so) => so.id))
      const foreign = scopedIds.filter((sid) => !known.has(sid))
      if (foreign.length > 0) {
        return NextResponse.json(
          { error: 'One or more shipments do not belong to this order' },
          { status: 400 }
        )
      }
      selected = order.subOrders.filter((so) => scopedIds!.includes(so.id))
    }
    if (selected.length === 0) {
      if (scopedIds) {
        return NextResponse.json({ error: 'This shipment is already cancelled' }, { status: 409 })
      }
      // Whole-order cancel with nothing cancellable: hand the FULL list to
      // the guards below so a shipped/packed order gets its verbatim 409.
      selected = order.subOrders
    }

    // 4c) Fulfillment guard — every SELECTED subOrder must still be pre-pack.
    const allSelectedCancelled =
      selected.length > 0 && selected.every((so) => so.status === 'cancelled')
    if (allSelectedCancelled) {
      return NextResponse.json({ error: 'This shipment is already cancelled' }, { status: 409 })
    }
    const blocking = selected.find(
      (so) => !CANCELLABLE_SUBORDER_STATUSES.includes(so.status as 'pending' | 'confirmed')
    )
    if (blocking) {
      return NextResponse.json(
        {
          error: `This shipment cannot be cancelled — it is already ${blocking.status}. Contact the supplier.`,
        },
        { status: 409 }
      )
    }

    // Items whose stock must come back (only the selected shipments').
    const items = selected.flatMap((so) => so.items)

    // 5) ONE transaction: cancel + (full-cancel only) void pending payments
    //    + honest total adjustment + restore stock + audit.
    const result = await db.$transaction(async (tx) => {
      const current=await tx.orders.findUniqueOrThrow({where:{id:order.id},include:{subOrders:{select:{id:true,status:true,subtotal:true,shippingCost:true}},payments:{select:{status:true,transactionId:true}}}})
      if(current.paymentStatus!=='unpaid'||current.payments.some(p=>p.status==='success')) throw new ConcurrentCancelError()
      if(current.payments.some(p=>p.status==='pending'&&p.transactionId)) throw new CancelGuardError('An external payment claim is awaiting verification; reconcile it before cancellation.')
      const currentActive=current.subOrders.filter(so=>so.status!=='cancelled')
      const remainingActive=currentActive.filter(so=>!selected.some(s=>s.id===so.id)).length
      const isFullCancel=remainingActive===0
      const currentCharge=currentActive.reduce((n,so)=>n+cents(so.subtotal)+cents(so.shippingCost??0),0)
      if(!isFullCancel&&cents(current.totalAmount)!==currentCharge) throw new CancelGuardError('This order has unallocated order-level charges or discounts; contact finance to reconcile a partial cancellation.')
      const basisConflict = await restorationBasisConflict(tx, current.financialSnapshot, items)
      if (basisConflict) throw new CancelGuardError(basisConflict)
      // RACE GUARD: only rows still pending|confirmed flip; fewer rows than
      // selected means a concurrent request won — roll back so stock is
      // never restored twice.
      const cancelled = await tx.subOrders.updateMany({
        where: { id: { in: selected.map((so) => so.id) }, status: { in: [...CANCELLABLE_SUBORDER_STATUSES] } },
        data: { status: 'cancelled' },
      })
      if (cancelled.count !== selected.length) {
        throw new ConcurrentCancelError()
      }
      await tx.deliveryAssignments.updateMany({where:{subOrderId:{in:selected.map(so=>so.id)},status:'active'},data:{status:'cancelled',completedAt:new Date()}})

      const totalBefore=current.totalAmount
      const totalAfter=isFullCancel?0:currentActive.filter(so=>!selected.some(s=>s.id===so.id)).reduce((n,so)=>n+cents(so.subtotal)+cents(so.shippingCost??0),0)/100
      let paymentsVoided=0
      if(isFullCancel){
        paymentsVoided=(await tx.payments.updateMany({where:{orderId:order.id,status:'pending',transactionId:null},data:{status:'failed'}})).count
      }else{
        // Pending instructions without a submitted reference may be adjusted.
        await tx.payments.updateMany({where:{orderId:order.id,status:'pending',transactionId:null},data:{amount:totalAfter}})
      }
      await tx.orders.update({where:{id:order.id},data:{totalAmount:totalAfter}})

      // Restore stock exactly inversely to the orders POST decrement.
      const stockFeed = new Map<
        string,
        { stockQuantity: number; unit: string; bundleSize: number | null; soldCount: number }
      >()
      // Task 65: variant goods this cancel puts back on the shelf — each
      // completes only the watches pinned to THAT variant.
      const variantFeed = new Map<string, string>() // variantId → productId
      for (const item of items) {
        if (!Number.isFinite(item.quantity) || item.quantity <= 0) throw new CancelGuardError('The recorded order quantity must be reconciled before cancellation.')
        const product = await tx.products.findUnique({
          where: { id: item.productId },
          select: { stockQuantity: true, soldCount: true, inventoryRevision: true, unit: true, bundleSize: true },
        })
        if (!product) throw new CancelGuardError('The original inventory record must be reconciled before cancellation.')
        const stock = inventoryChange(product.stockQuantity, item.quantity)
        const sold = inventoryChange(product.soldCount, -item.quantity)
        if (item.variantId) {
          const variant = await tx.productVariants.findFirst({
            where: { id: item.variantId, productId: item.productId }, select: { stockQuantity: true },
          })
          if (!variant) throw new CancelGuardError('The original inventory option must be reconciled before cancellation.')
          const restored = inventoryChange(variant.stockQuantity, item.quantity)
          const updated = await tx.productVariants.updateMany({
            where: { id: item.variantId, productId: item.productId, stockQuantity: restored.matches },
            data: { stockQuantity: restored.next },
          })
          if (updated.count !== 1) throw new ConcurrentCancelError()
          variantFeed.set(item.variantId, item.productId)
        }
        const updated = await tx.products.updateMany({
          where: { id: item.productId, inventoryRevision: product.inventoryRevision, stockQuantity: stock.matches, soldCount: sold.matches },
          data: { stockQuantity: stock.next, soldCount: sold.next, inventoryRevision: { increment: 1 } },
        })
        if (updated.count !== 1) throw new ConcurrentCancelError()
        // A multi-line order may restore multiple exact variants of this product.
        stockFeed.set(item.productId, { stockQuantity: stock.next, unit: product.unit, bundleSize: product.bundleSize, soldCount: sold.next })
      }

      await tx.auditLogs.create({
        data: {
          actorId: auth.user!.id,
          action: 'order_cancelled',
          entityType: 'orders',
          entityId: order.id,
          metadata: JSON.stringify({
            orderNumber: order.orderNumber,
            partial: !isFullCancel,
            cancelledSubOrderIds: selected.map((so) => so.id),
            before: {
              subOrderStatuses: order.subOrders.map((so) => so.status),
              paymentStatus: order.paymentStatus,
              totalAmount: totalBefore,
            },
            after: {
              subOrdersCancelled: cancelled.count,
              remainingActive,
              paymentsVoided,
              itemsRestored: items.length,
              totalAmount: totalAfter,
            },
          }),
        },
      })

      return {
        subOrdersCancelled: cancelled.count,
        remainingActive,
        paymentsVoided,
        itemsRestored: items.length,
        totalBefore,
        totalAfter,
        stockFeed,
        variantFeed,
      }
    })

    // 6) Fire-and-forget broadcasts of REAL persisted state.
    const affectedSupplierIds = [...new Set(selected.map((so) => so.supplierId))]
    const admins = await db.users.findMany({
      where: { userType: 'admin' },
      select: { id: true },
    })
    const cancelPayload = {
      orderId: order.id,
      orderNumber: order.orderNumber,
      paymentStatus: order.paymentStatus,
      subOrdersCancelled: result.subOrdersCancelled,
      remainingActive: result.remainingActive,
      totalAmount: result.totalAfter,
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
    // Task 61: every restored product may complete somebody's back-in-stock
    // watch — event-driven evaluation (no cron), after commit, fire-and-forget.
    for (const productId of result.stockFeed.keys()) {
      notifyBackInStock(productId)
    }
    // Task 65: variant goods restored by this cancel complete the watches
    // pinned to THAT variant only.
    for (const [variantId, productId] of result.variantFeed) {
      notifyVariantBackInStock(productId, variantId)
    }

    return NextResponse.json({
      success: true,
      data: {
        orderId: order.id,
        orderNumber: order.orderNumber,
        subOrdersCancelled: result.subOrdersCancelled,
        remainingActive: result.remainingActive,
        paymentsVoided: result.paymentsVoided,
        itemsRestored: result.itemsRestored,
        totalBefore: result.totalBefore,
        totalAmount: result.totalAfter,
      },
    })
  } catch (error) {
    if (error instanceof InventoryGridError) return NextResponse.json({ error: 'Stock counters are inconsistent; reconcile inventory before cancellation.' }, { status: 409 })
    if(error instanceof CancelGuardError) return NextResponse.json({error:error.message},{status:409})
    if (error instanceof ConcurrentCancelError) {
      return NextResponse.json(
        { error: 'This order was just updated by another request — reload and try again' },
        { status: 409 }
      )
    }
    console.error('Order cancel POST error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

/** Internal control-flow signal: lost the concurrent-cancel race. */
class ConcurrentCancelError extends Error {}
class CancelGuardError extends Error {}
const cents=(n:number)=>Math.round(n*100)
