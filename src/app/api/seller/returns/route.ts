import { Prisma } from '@prisma/client'
import { originalPickingIdentity, recordedOrderPickingIndex } from '@/lib/order-picking-identity'
import { NextRequest, NextResponse } from 'next/server'
import { recordedOrderPurchaseBases, purchaseBasisForOrderItem } from '@/lib/order-restoration-basis'
import { returnHistoryPage, invalidReturnStatus, RETURN_HISTORY_STATUS_ERROR } from '@/lib/return-history-page'
import { receiptMeasurementView } from '@/lib/return-receipt-measurements'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { resolveSupplierProfile, SUPPLIER_PROFILE_REQUIRED } from '@/lib/supplier-scope'

/**
 * GET /api/seller/returns — the seller's returns queue (Task 59-a: the leg
 * that was missing). Every return request that touches THIS supplier's
 * goods: a returnRequestItem points at an orderItem, that orderItem lives
 * on a subOrder, and the subOrder carries the supplierId. A multi-supplier
 * return is ONE request on the order, so a seller sees only their own
 * items of it — never another supplier's lines, never the buyer's other
 * orders.
 *
 * Contract:
 * - 401-first (authenticateRequest), then the supplier-profile resolution —
 *   a session without a real supplierProfile gets the honest 403
 *   SUPPLIER_PROFILE_REQUIRED (never a fabricated or borrowed profile).
 * - Rate limit 30/min 'seller-returns-list'.
 * - ?status=pending|approved|rejected|refunded|all (default all), 400 on
 *   anything else. Newest-first inside the result.
 * - Resolution is the Zylod team's job (admin PATCH /api/admin/returns/[id]
 *   + refund ledger). Receipt of the returned GOODS is the seller's own
 *   action (Task 60-a): POST .../[id]/confirm-receipt restores stock for
 *   their items once the goods physically arrive — each row carries the
 *   caller's myReceipt state so the UI can offer/reflect exactly that.
 * - sellerShare = the seller's own prorated value of the returned goods:
 *   Σ(orderItem.totalPrice × returnedQty ÷ orderedQty) over their items.
 *   The return's estimatedRefund covers the whole request (all suppliers);
 *   the seller's honest slice is computed here from real order rows.
 * - Search and page the actual requests that contain this supplier's goods,
 *   independent of later order activity. The default remains 50 returns.
 */

export async function GET(request: NextRequest) {
  // 1) Auth first — 401 before anything else.
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  // 2) Seller scope — no supplier profile, no seller data (honest 403).
  const profile = await resolveSupplierProfile(auth.user)
  if (!profile) {
    return NextResponse.json(SUPPLIER_PROFILE_REQUIRED, { status: 403 })
  }

  // 3) Rate limit third.
  const rl = checkRateLimit(request, 'seller-returns-list', 30, 60_000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const query = request.nextUrl.searchParams
    if (invalidReturnStatus(query.get('status'))) {
      return NextResponse.json({ error: RETURN_HISTORY_STATUS_ERROR }, { status: 400 })
    }
    return await db.$transaction(async tx => {
      const window = await returnHistoryPage(tx, query, { supplierId: profile.id })
      if (!window) return NextResponse.json({ error: 'Return history position changed; start a new page.' }, { status: 400 })
      // Match the existing request rows first; read exactly their relevant order lines.
      const rows = await tx.returnRequests.findMany({
        where: { id: { in: window.ids } },
        select: {
          id: true,
          returnNumber: true,
          orderId: true,
          status: true,
          shippingMethod: true,
          estimatedRefund: true,
          resolutionNote: true,
          resolvedAt: true,
          createdAt: true,
          updatedAt: true,
        },
      })

      const rowById = new Map(rows.map(r => [r.id, r]))
      const returns = window.ids.flatMap(id => { const row = rowById.get(id); return row ? [row] : [] })
      const returnItems = await tx.returnRequestItems.findMany({
        where: { returnRequestId: { in: returns.map(r => r.id) } },
      })
      const joinedOrderItems = await tx.orderItems.findMany({
        where: { id: { in: [...new Set(returnItems.map(i => i.orderItemId))] },
          subOrder: { supplierId: profile.id, orderId: { in: [...new Set(returns.map(r => r.orderId))] } } },
        select: {
          id: true,
          quantity: true,
          totalPrice: true, unitPrice:true,
          subOrder: { select: { id:true,supplierId:true,orderId: true } },
          product: { select: { name: true, unit: true } },
          variant: { select: { variantName: true, variantValue: true } },
        },
      })
      const orderItemById = new Map(joinedOrderItems.map((i) => [i.id, i]))
      const myItems = returnItems.filter(i => orderItemById.get(i.orderItemId)?.subOrder.orderId === rowById.get(i.returnRequestId)?.orderId)
      const receiptLines = new Map(joinedOrderItems.map(i => [i.id, { supplierId: profile.id, quantity: i.quantity }]))

      // 8) Order context (orderNumber only — the seller already sees their
      //    orders; no other buyer data rides along).
      const orders = await tx.orders.findMany({
        where: { id: { in: [...new Set(returns.map((r) => r.orderId))] } },
        select: { id: true, orderNumber: true, paymentStatus: true, financialSnapshot: true },
      })
      const orderById = new Map(orders.map((o) => [o.id, o]))

      // 8b) THIS supplier's receipt rows for these returns (Task 60-a) — one
      //     per (return, supplier) by the unique constraint, so the map is flat.
      const myReceipts = await tx.returnReceipts.findMany({
        where: { returnRequestId: { in: returns.map((r) => r.id) }, supplierId: profile.id },
      })
      const receiptByReturnId = new Map(myReceipts.map((rc) => [rc.returnRequestId, rc]))

      // A requested line value is not a seller liability. Only completed
      // refund records explicitly funded by this supplier substantiate the separate figure.
      const allocations=returns.length?await tx.$queryRaw<Array<{returnId:string;amount:number}>>(Prisma.sql`
        SELECT a.returnRequestId AS returnId,SUM(a.amount) AS amount FROM refundFundingAllocations a
        JOIN refunds f ON f.id=a.refundId AND f.orderId=a.orderId AND f.returnRequestId=a.returnRequestId
        WHERE a.supplierId=${profile.id} AND a.returnRequestId IN (${Prisma.join(returns.map(r=>r.id))})
          AND f.status='processed' GROUP BY a.returnRequestId`):[]
      const recordedFunding=new Map(allocations.map(a=>[a.returnId,Math.round(Number(a.amount)*100)/100]))
      let sellerShareTotal = 0
      const data = returns.map((r) => {
        const order = orderById.get(r.orderId)
        const picking=recordedOrderPickingIndex(order?.financialSnapshot??null)
        const bases = recordedOrderPurchaseBases(order?.financialSnapshot ?? null)
        const items = myItems
          .filter((i) => i.returnRequestId === r.id)
          .map((i) => {
            const oi = orderItemById.get(i.orderItemId)
            const identity=oi?originalPickingIdentity(picking,oi.subOrder,oi):null
            const purchaseBasis=purchaseBasisForOrderItem(bases,i.orderItemId,oi?.quantity)
            const prorated = oi ? Math.round(((oi.totalPrice * i.quantity) / oi.quantity) * 100) / 100 : 0
            sellerShareTotal += prorated
            return {
              id: i.id,
              orderItemId: i.orderItemId,
              pickingIdentity:identity,
              productName:identity?.productName??oi?.product.name??null,
              unit:purchaseBasis?.unit??null, purchaseBasis,
              variant:identity?.variantLabel??null,
              quantity: i.quantity,
              orderedQuantity: oi?.quantity ?? null,
              reason: i.reason,
              comments: i.comments,
              estimatedItemValue: prorated,
            }
          })

        return {
          id: r.id,
          returnNumber: r.returnNumber,
          orderId: r.orderId,
          orderNumber: order?.orderNumber ?? null,
          orderPaymentStatus: order?.paymentStatus ?? null,
          status: r.status,
          shippingMethod: r.shippingMethod,
          estimatedRefund: r.estimatedRefund,
          recordedSupplierRefundFundingBDT:recordedFunding.get(r.id)??null,
          requestedLineValueBDT:Math.round(items.reduce((n,i)=>n+i.estimatedItemValue,0)*100)/100,
          sellerShare: Math.round(items.reduce((s, i) => s + i.estimatedItemValue, 0) * 100) / 100,
          resolutionNote: r.resolutionNote,
          resolvedAt: r.resolvedAt?.toISOString() ?? null,
          createdAt: r.createdAt.toISOString(),
          updatedAt: r.updatedAt.toISOString(),
          myReceipt: receiptByReturnId.has(r.id)
            ? {
                ...receiptMeasurementView(receiptByReturnId.get(r.id)!, items, receiptLines, order?.financialSnapshot ?? null),
                itemsRestored: receiptByReturnId.get(r.id)!.itemsRestored,
                restoredValue: receiptByReturnId.get(r.id)!.restoredValue,
                note: receiptByReturnId.get(r.id)!.note,
                createdAt: receiptByReturnId.get(r.id)!.createdAt.toISOString(),
              }
            : null,
          items,
        }
      })

      return NextResponse.json({
        success: true,
        data,
        pagination: window.pagination,
        meta: {
          count: data.length,
          scope: 'page',
          requestedLineValueBDT:Math.round(sellerShareTotal*100)/100,
          sellerShareTotal: Math.round(sellerShareTotal * 100) / 100,
          note: 'Returns are reviewed and resolved by the Zylod team. Once a return is approved, confirm receipt here when the goods physically arrive — that is what restores your stock.'
        },
      })
    })
  } catch (error) {
    console.error('Seller returns list error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
