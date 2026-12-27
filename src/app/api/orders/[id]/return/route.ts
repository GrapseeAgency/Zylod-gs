import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { getSettingValue, RETURNS_WINDOW_DAYS_DEFAULT } from '@/lib/admin-settings'
import { broadcastToRoom } from '@/lib/realtime-broadcast'
import { createHash } from 'node:crypto'
import type { returnRequests, returnRequestItems } from '@prisma/client'
import { checkoutTransaction, isCheckoutBusy } from '@/lib/checkout-write'
import { readPurchaseInputJson } from '@/lib/purchase-input-json'
import { exactPurchaseQuantity } from '@/lib/purchase-quantity'
import { roundQty } from '@/lib/product-contract'

class ReturnGuard extends Error { constructor(public status: number, message: string) { super(message) } }

function generateReturnNumber(): string {
  // RTN-<base36 timestamp>-<random suffix>; uniqueness enforced by the unique column + retry below
  const ts = Date.now().toString(36).toUpperCase()
  const rnd = Math.random().toString(36).substring(2, 6).toUpperCase()
  return `RTN-${ts}-${rnd}`
}

function filingReceipt(orderNumber: string, created: returnRequests, items: returnRequestItems[]) {
  return { success: true, data: { id: created.id, returnNumber: created.returnNumber, orderId: created.orderId, orderNumber,
    status: created.status, shippingMethod: created.shippingMethod, estimatedRefund: created.estimatedRefund, refundCurrency: 'BDT',
    items: items.map(i => ({ id: i.id, orderItemId: i.orderItemId, reason: i.reason, quantity: i.quantity, comments: i.comments })),
    createdAt: created.createdAt.toISOString() },
    message: 'Return request submitted. It is pending review by the Zylod team — you will see the decision on this order.' }
}
type SavedFiling = Pick<returnRequests,'id'|'orderId'|'requestHash'|'requestReceipt'|'status'|'estimatedRefund'>
function replayFiling(row: SavedFiling, orderId: string, hash: string | null) {
  if (row.orderId !== orderId || row.requestHash !== hash) throw new ReturnGuard(409, 'This return retry key belongs to a different return intent.')
  let saved: ReturnType<typeof filingReceipt>
  try { saved = JSON.parse(row.requestReceipt ?? 'null') } catch { throw new ReturnGuard(409, 'The original filing acknowledgement must be reconciled.') }
  if (!saved?.success || saved.data?.id !== row.id || saved.data?.orderId !== row.orderId || !Array.isArray(saved.data.items))
    throw new ReturnGuard(409, 'The original filing acknowledgement must be reconciled.')
  return NextResponse.json({ success: true, replayed: true,
    data: { ...saved.data, status: row.status, estimatedRefund: row.estimatedRefund },
    filingReceipt: saved.data, message: `Existing return request retrieved. Current status: ${row.status}.` })
}

/**
 * POST /api/orders/[id]/return — buyer submits a return request for a PAID, DELIVERED order.
 *
 * Real behavior (no fake success):
 * - Creates a real returnRequests row (status 'pending') + per-item rows.
 * - NOTHING is scheduled (no pickup), NO order status is flipped here.
 * - The Zylod team reviews the request; approval/refund happens server-side later.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params

    const auth = await authenticateRequest(request)
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
    }

    const rl = checkRateLimit(request, 'return-request', 5, 60 * 1000)
    if (!rl.ok) return rateLimitResponse(rl)

    const submitted = await readPurchaseInputJson(request).catch(() => null)
    if (!submitted) return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
    const { items: rawItems, shippingMethod } = (submitted.body ?? {}) as {
      items?: Array<{ itemId?: string; reason?: string; quantity?: unknown; comments?: string }>
      shippingMethod?: string
    }
    if (!Array.isArray(rawItems) || rawItems.length === 0) return NextResponse.json({ error: 'Please select at least one item to return' }, { status: 400 })
    if (rawItems.length > 50) return NextResponse.json({ error: 'Too many items in one return request' }, { status: 400 })
    const items: Array<{ itemId: string; reason: string; quantity: number; comments: string | null }> = []
    for (const [index, item] of rawItems.entries()) {
      if (!item?.itemId || typeof item.itemId !== 'string') return NextResponse.json({ error: 'Each returned item must reference an order item' }, { status: 400 })
      if (!item.reason || typeof item.reason !== 'string' || !item.reason.trim()) return NextResponse.json({ error: 'Please provide a reason for each returned item' }, { status: 400 })
      if (item.reason.trim().length > 500) return NextResponse.json({ error: 'Return reason must be 500 characters or fewer' }, { status: 400 })
      if (item.comments != null && typeof item.comments !== 'string') return NextResponse.json({ error: 'Comments must be text' }, { status: 400 })
      // Retain the previous omitted/null quantity default, but do not round an explicitly supplied value.
      const quantity = exactPurchaseQuantity(submitted.itemQuantities[index] ?? 1)
      if (quantity === null || quantity > 100000) return NextResponse.json({ error: 'Return quantity must be positive with at most two decimal places' }, { status: 400 })
      items.push({ itemId: item.itemId, reason: item.reason.trim(), quantity, comments: item.comments?.trim() || null })
    }
    const method = shippingMethod === 'dropoff' ? 'dropoff' : 'pickup'

    const order = await db.orders.findUnique({
      where: { id },
      select: { id: true, buyerId: true, orderNumber: true, paymentStatus: true },
    })
    if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 })
    if (order.buyerId !== auth.user.id && auth.user.userType !== 'admin') {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 })
    }

    const actor = auth.user
    const requestKey = request.headers.get('Idempotency-Key') || null
    if (requestKey && !/^[A-Za-z0-9_-]{16,100}$/.test(requestKey)) return NextResponse.json({ error: 'Invalid return retry key' }, { status: 400 })
    const itemIds = [...new Set(items.map(i => i.itemId))]
    if (itemIds.length !== items.length) return NextResponse.json({ error: 'List each item only once in a return request' }, { status: 400 })
    // Order-independent exact intent: line IDs are unique and each submitted
    // quantity, reason, comment and requested method belongs to the same filing.
    const requestHash = requestKey ? createHash('sha256').update(JSON.stringify({
      orderId: id, method, items: [...items].sort((a,b)=>a.itemId < b.itemId ? -1 : a.itemId > b.itemId ? 1 : 0),
    })).digest('hex') : null
    const retryWhere = requestKey ? { requestActorId_requestKey: { requestActorId: actor.id, requestKey } } : null
    const saved = async () => {
      const row = retryWhere ? await db.returnRequests.findUnique({ where: retryWhere }) : null
      return row ? replayFiling(row, id, requestHash) : null
    }
    const existingReceipt = await saved()
    if (existingReceipt) return existingReceipt

    // A return only makes sense for an order that was actually paid.
    if (order.paymentStatus !== 'paid') {
      const replay = await saved(); if (replay) return replay
      return NextResponse.json(
        { error: `Only paid orders can be returned — this order is ${order.paymentStatus}` },
        { status: 409 }
      )
    }

    // No duplicate open return for the same order.
    const openReturn = await db.returnRequests.findFirst({
      where: { orderId: id, status: { in: ['pending', 'approved'] } },
      select: { id: true, returnNumber: true, status: true },
    })
    if (openReturn) {
      const replay = await saved(); if (replay) return replay
      return NextResponse.json(
        { error: `A return for this order is already ${openReturn.status} (${openReturn.returnNumber})` },
        { status: 409 }
      )
    }

    // Items must belong to this order, from DELIVERED sub-orders, with sane quantities.
    const dbItems = await db.orderItems.findMany({
      where: { id: { in: itemIds }, subOrder: { orderId: id } },
      // supplierId rides along so the affected sellers can be told in real
      // time (return:new push) after the request is persisted (Task 59-a).
      select: { id: true, quantity: true, subOrderId: true, subOrder: { select: { status: true, supplierId: true } } },
    })
    const dbItemsById = new Map(dbItems.map(i => [i.id, i]))

    for (const item of items) {
      const dbItem = dbItemsById.get(item.itemId as string)
      if (!dbItem) {
        return NextResponse.json({ error: 'One or more selected items do not belong to this order' }, { status: 400 })
      }
      const qty = item.quantity
      if (qty > dbItem.quantity) {
        return NextResponse.json(
          { error: `Return quantity cannot exceed the ordered quantity (${dbItem.quantity})` },
          { status: 400 }
        )
      }
      if (dbItem.subOrder.status !== 'delivered') {
        const replay = await saved(); if (replay) return replay
        return NextResponse.json(
          { error: `Items can only be returned after delivery — this order is still ${dbItem.subOrder.status}` },
          { status: 409 }
        )
      }
    }

    // ── Return-filing window — REAL admin setting 'returns.windowDays' ────
    // The window is measured against the REAL delivery timestamp only.
    // subOrders has NO deliveredAt column: orderTracking rows with status
    // 'delivered' are the ONLY real delivery timestamps in this database, so
    // the latest such event on this order's sub-orders is what the window is
    // computed from.
    // Honest fallbacks (deliberate):
    // - With NO delivered tracking event we do NOT enforce the window — we
    //   never invent a delivery date to reject a buyer with.
    // - windowDays 0 disables the window entirely.
    const windowValue = await getSettingValue('returns.windowDays')
    const windowDays = typeof windowValue === 'number' ? windowValue : RETURNS_WINDOW_DAYS_DEFAULT
    if (windowDays > 0) {
      const orderSubOrders = await db.subOrders.findMany({
        where: { orderId: id },
        select: { id: true },
      })
      const latestDelivered = orderSubOrders.length
        ? await db.orderTracking.findFirst({
            where: { subOrderId: { in: orderSubOrders.map((s) => s.id) }, status: 'delivered' },
            orderBy: { trackedAt: 'desc' },
          })
        : null
      if (latestDelivered) {
        const windowMs = windowDays * 24 * 60 * 60 * 1000
        if (Date.now() - latestDelivered.trackedAt.getTime() > windowMs) {
          const replay = await saved(); if (replay) return replay
          return NextResponse.json(
            {
              error: `Return window expired — delivered ${latestDelivered.trackedAt.toISOString()}, window is ${windowDays} days`,
            },
            { status: 409 }
          )
        }
      }
      // No delivered tracking event → allow filing (honest fallback above).
    }

    // Real refund estimate: item total price prorated by returned quantity.
    const fullItems = await db.orderItems.findMany({
      where: { id: { in: itemIds }, subOrder: { orderId: id } },
      select: { id: true, quantity: true, totalPrice: true },
    })
    const fullById = new Map(fullItems.map(i => [i.id, i]))
    const refundEstimate = items.reduce((sum, item) => {
      const dbItem = fullById.get(item.itemId as string)
      if (!dbItem) return sum
      const qty = item.quantity
      return sum + (dbItem.totalPrice * qty) / dbItem.quantity
    }, 0)

    // Recheck quantities, state and previous non-rejected claims inside the same transaction.
    const result = await checkoutTransaction(Boolean(requestKey), async (tx) => {
      const replay = retryWhere ? await tx.returnRequests.findUnique({ where: retryWhere }) : null
      if (replay) return { kind: 'replayed' as const, response: replayFiling(replay, id, requestHash) }
      const prior = await tx.returnRequests.findMany({ where: { orderId: id, status: { not: 'rejected' } }, select: { id: true, status: true } })
      if (prior.some(r => r.status === 'pending' || r.status === 'approved')) throw new ReturnGuard(409, 'An open return already exists for this order')
      const priorItems = await tx.returnRequestItems.findMany({ where: { returnRequestId: { in: prior.map(r => r.id) }, orderItemId: { in: itemIds } } })
      const actual = await tx.orderItems.findMany({ where: { id: { in: itemIds }, subOrder: { orderId: id } }, select: { id: true, quantity: true, subOrder: { select: { status: true } } } })
      for (const item of items) {
        const line = actual.find(l => l.id === item.itemId)
        const previouslyClaimed = priorItems.filter(p => p.orderItemId === item.itemId).reduce((sum, p) => sum + p.quantity, 0)
        if (!line || line.subOrder.status !== 'delivered' || roundQty(previouslyClaimed + item.quantity) > roundQty(line.quantity)) {
          throw new ReturnGuard(409, 'Returned quantity must not exceed delivered quantity remaining after previous return claims')
        }
      }
      // The approved amount can be reduced by admin. It must not exceed confirmed order consideration.
      const [paid, existingRefunds] = await Promise.all([
        tx.payments.aggregate({ where: { orderId: id, status: 'success' }, _sum: { amount: true } }),
        tx.refunds.aggregate({ where: { orderId: id, status: 'processed' }, _sum: { amount: true } }),
      ])
      const confirmed = await tx.orders.findUnique({ where: { id }, select: { paymentStatus: true, totalAmount: true } })
      if (!confirmed || confirmed.paymentStatus !== 'paid') throw new ReturnGuard(409, 'Order payment must remain verified')
      const remaining = Math.max(0, Math.min(confirmed.totalAmount, paid._sum.amount ?? 0) - (existingRefunds._sum.amount ?? 0))
      const created = await tx.returnRequests.create({ data: {
        returnNumber: generateReturnNumber(), orderId: id, buyerId: order.buyerId, status: 'pending', shippingMethod: method,
        estimatedRefund: Math.round(Math.min(refundEstimate, remaining) * 100) / 100,
        requestActorId: requestKey ? actor.id : null, requestKey, requestHash,
      } })
      const createdItems = await tx.returnRequestItems.createManyAndReturn({ data: items.map(item => ({
        returnRequestId: created.id, orderItemId: item.itemId, reason: item.reason,
        quantity: item.quantity, comments: item.comments,
      })) })
      await tx.auditLogs.create({ data: { actorId: actor.id, action: 'order_return_request', entityType: 'returnRequests', entityId: created.id,
        metadata: JSON.stringify({ orderNumber: order.orderNumber, returnNumber: created.returnNumber, items: items.map(i => ({ itemId: i.itemId, reason: i.reason, quantity: i.quantity })), shippingMethod: method, estimatedRefund: created.estimatedRefund }) } })
      const receipt = filingReceipt(order.orderNumber, created, createdItems)
      if (requestKey) await tx.returnRequests.update({ where: { id: created.id }, data: { requestReceipt: JSON.stringify(receipt) } })
      return { kind: 'created' as const, created, createdItems, receipt }
    }).catch(async error => {
      const replay = await saved()
      if (replay) return { kind: 'replayed' as const, response: replay }
      throw error
    })
    if (result.kind === 'replayed') return result.response
    const { created, createdItems } = result

    // Real-time (Task 59-a): every seller whose goods are being returned
    // gets a live return:new push on their seller:<supplierId> room, and
    // every admin's own room hears it too. Real persisted values only — no
    // buyer PII; sellers refetch through their authenticated GET.
    const affectedSupplierIds = [...new Set(dbItems.map(i => i.subOrder.supplierId))]
    const admins = await db.users.findMany({
      where: { userType: 'admin' },
      select: { id: true },
    })
    const returnPayload = {
      returnId: created.id,
      returnNumber: created.returnNumber,
      orderId: id,
      orderNumber: order.orderNumber,
      itemCount: createdItems.length,
      estimatedRefund: created.estimatedRefund,
      createdAt: created.createdAt.toISOString(),
    }
    void Promise.allSettled([
      ...affectedSupplierIds.map(supplierId =>
        broadcastToRoom(`seller:${supplierId}`, 'return:new', returnPayload)
      ),
      ...admins.map(admin =>
        broadcastToRoom(`admin:${admin.id}`, 'return:new', returnPayload)
      ),
    ])

    return NextResponse.json(result.receipt)
  } catch (error) {
    if (error instanceof ReturnGuard) return NextResponse.json({ error: error.message }, { status: error.status })
    if (isCheckoutBusy(error)) return NextResponse.json({ error: 'This return filing is temporarily busy. Reload and retry the same request.' }, { status: 503, headers: { 'Retry-After': '2' } })
    console.error('Return request error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
