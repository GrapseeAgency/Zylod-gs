import { NextRequest, NextResponse } from 'next/server'
import { recordedOrderPurchaseBases, purchaseBasisForOrderItem } from '@/lib/order-restoration-basis'
import { returnHistoryPage, invalidReturnStatus, RETURN_HISTORY_STATUS_ERROR } from '@/lib/return-history-page'
import { receiptMeasurementView } from '@/lib/return-receipt-measurements'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'

/**
 * GET /api/returns — the authenticated buyer's return requests (newest first).
 * Optional exact order/status/reference filters and numbered or cursor pages.
 * Every row is real DB data; no fabricated statuses or pickup promises.
 * Refunds (Task 47): each row carries the real refunds[] ledger rows (money
 * that actually moved outside the system) — empty array when nothing refunded.
 * Receipts (Task 60-a): each row carries the real seller receipts of the
 * returned GOODS (returnReceipts) + the supplier denominator, so the buyer
 * sees the physical loop close on their own returns.
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request)
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
    }

    const rl = checkRateLimit(request, 'returns-list', 60, 60 * 1000)
    if (!rl.ok) return rateLimitResponse(rl)

    const query = request.nextUrl.searchParams
    if (invalidReturnStatus(query.get('status'))) {
      return NextResponse.json({ error: RETURN_HISTORY_STATUS_ERROR }, { status: 400 })
    }
    return await db.$transaction(async tx => {
      const window = await returnHistoryPage(tx, query, { buyerId: auth.user!.id })
      if (!window) return NextResponse.json({ error: 'Return history position changed; start a new page.' }, { status: 400 })
      const rows = await tx.returnRequests.findMany({ where: { id: { in: window.ids }, buyerId: auth.user!.id } })
      const rowById = new Map(rows.map(r => [r.id, r]))
      const returns = window.ids.flatMap(id => { const row = rowById.get(id); return row ? [row] : [] })

      // Items are fetched separately (plain string FK, no Prisma relation).
      const returnIds = returns.map(r => r.id)
      const allItems = returnIds.length
        ? await tx.returnRequestItems.findMany({ where: { returnRequestId: { in: returnIds } } })
        : []
      const itemsByReturn = new Map<string, typeof allItems>()
      for (const item of allItems) {
        const list = itemsByReturn.get(item.returnRequestId) ?? []
        list.push(item)
        itemsByReturn.set(item.returnRequestId, list)
      }

      // Real refund ledger rows (one batched query) — only for THIS buyer's
      // returns, so no other buyer's refund data can leak through this endpoint.
      const allRefunds = returnIds.length
        ? await tx.refunds.findMany({
            where: { returnRequestId: { in: returnIds }, buyerId: auth.user!.id },
            orderBy: { createdAt: 'desc' },
          })
        : []
      const refundsByReturn = new Map<string, typeof allRefunds>()
      for (const refund of allRefunds) {
        const list = refundsByReturn.get(refund.returnRequestId) ?? []
        list.push(refund)
        refundsByReturn.set(refund.returnRequestId, list)
      }

      // Attach minimal real order info for context (orderNumber only).
      const orderIds = [...new Set(returns.map(r => r.orderId))]
      const orders = orderIds.length
        ? await tx.orders.findMany({
            where: { id: { in: orderIds }, buyerId: auth.user!.id },
            select: { id: true, orderNumber: true, paymentStatus: true, financialSnapshot: true },
          })
        : []
      const orderById = new Map(orders.map(o => [o.id, o]))
      const basesByOrder = new Map(orders.map(o => [o.id, recordedOrderPurchaseBases(o.financialSnapshot)]))

      // Seller receipts of the returned goods (Task 60-a) — one batched query +
      // the supplier denominator from the items' orderItems → subOrders chain.
      const allReceipts = returnIds.length
        ? await tx.returnReceipts.findMany({
            where: { returnRequestId: { in: returnIds } },
            orderBy: { createdAt: 'asc' },
          })
        : []
      const receiptsByReturn = new Map<string, typeof allReceipts>()
      for (const rc of allReceipts) {
        const list = receiptsByReturn.get(rc.returnRequestId) ?? []
        list.push(rc)
        receiptsByReturn.set(rc.returnRequestId, list)
      }
      const itemSupplierRows = allItems.length
        ? await tx.orderItems.findMany({
            where: { id: { in: [...new Set(allItems.map(i => i.orderItemId))] } },
            select: { id: true, quantity: true, subOrder: { select: { supplierId: true } } },
          })
        : []
      const receiptLines = new Map(itemSupplierRows.map(i => [i.id, { supplierId: i.subOrder.supplierId, quantity: i.quantity }]))
      const supplierByOrderItem = new Map(itemSupplierRows.map(i => [i.id, i.subOrder.supplierId]))
      const supplierSetsByReturn = new Map<string, Set<string>>()
      for (const item of allItems) {
        const sid = supplierByOrderItem.get(item.orderItemId)
        if (!sid) continue
        const set = supplierSetsByReturn.get(item.returnRequestId) ?? new Set<string>()
        set.add(sid)
        supplierSetsByReturn.set(item.returnRequestId, set)
      }

      return NextResponse.json({
        success: true,
        pagination: window.pagination,
        data: returns.map(r => ({
          id: r.id,
          returnNumber: r.returnNumber,
          orderId: r.orderId,
          orderNumber: orderById.get(r.orderId)?.orderNumber ?? null,
          status: r.status,
          shippingMethod: r.shippingMethod,
          estimatedRefund: r.estimatedRefund,
          resolutionNote: r.resolutionNote,
          resolvedAt: r.resolvedAt?.toISOString() ?? null,
          createdAt: r.createdAt.toISOString(),
          updatedAt: r.updatedAt.toISOString(),
          items: (itemsByReturn.get(r.id) ?? []).map(i => ({
            id: i.id,
            orderItemId: i.orderItemId,
            reason: i.reason,
            quantity: i.quantity,
            purchaseBasis: purchaseBasisForOrderItem(basesByOrder.get(r.orderId), i.orderItemId, receiptLines.get(i.orderItemId)?.quantity),
            comments: i.comments,
          })),
          refunds: (refundsByReturn.get(r.id) ?? []).map(f => ({
            id: f.id,
            amount: f.amount,
            method: f.method,
            reference: f.reference,
            status: f.status,
            processedAt: f.createdAt.toISOString(),
            note: f.note,
          })),
          receipts: (receiptsByReturn.get(r.id) ?? []).map(rc => ({
            supplierId: rc.supplierId,
            ...receiptMeasurementView(rc, itemsByReturn.get(r.id) ?? [], receiptLines, orderById.get(r.orderId)?.financialSnapshot ?? null),
            itemsRestored: rc.itemsRestored,
            restoredValue: rc.restoredValue,
            note: rc.note,
            receivedAt: rc.createdAt.toISOString(),
          })),
          supplierCount: supplierSetsByReturn.get(r.id)?.size ?? 0,
        })),
      })
    })
  } catch (error) {
    console.error('Returns list error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
