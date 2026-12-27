import { Prisma } from '@prisma/client'
import { db } from './db'
import { overallOrderStatus, type OrderOverallStatus } from './order-overall-status'

type RequestLink = { id: string; buyerId: string; convertedOrderId: string | null; convertedOrderNumber: string | null }
type Fulfillment = { evidence: 'verified_shipment'; orderId: string; orderNumber: string; shipmentId: string; status: OrderOverallStatus }
  | { evidence: 'unknown'; orderId: null; orderNumber: null; shipmentId: null; status: null }
const unknown: Fulfillment = { evidence: 'unknown', orderId: null, orderNumber: null, shipmentId: null, status: null }
const shipmentStatuses = new Set(['pending', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled', 'returned'])
type EventLink = { rfqId: string; actorId: string | null; quoteId: unknown; revision: unknown; orderId: unknown; orderNumber: unknown }

function group<T>(rows: T[], key: (row: T) => string | null) {
  const result = new Map<string, T[]>()
  for (const row of rows) {
    const id = key(row)
    if (id) { const existing = result.get(id); if (existing) existing.push(row); else result.set(id, [row]) }
  }
  return result
}

/** Read only after the caller's existing RFQ scope is resolved. The seller
 * caller passes only its own accepted quote's request. One whole award maps
 * to one shipment. Never infer a shipment from a similar order or SKU. */
export async function rfqFulfillmentLinks(requests: RequestLink[], winningSupplierId?: string) {
  const result = new Map<string, Fulfillment>()
  const linked = requests.filter(r => r.convertedOrderId || r.convertedOrderNumber)
  for (const r of linked) result.set(r.id, unknown)
  const orderIds = [...new Set(linked.flatMap(r => r.convertedOrderId ? [r.convertedOrderId] : []))]
  if (!orderIds.length) return result
  const requestIds = linked.map(r => r.id)
  const [orders, quotes, events, references] = await db.$transaction([
    db.orders.findMany({ where: { id: { in: orderIds }, buyerId: { in: [...new Set(linked.map(r => r.buyerId))] } },
      select: { id: true, buyerId: true, orderNumber: true, subOrders: { select: { id: true, supplierId: true, status: true } } } }),
    db.rfqQuotes.findMany({ where: { rfqId: { in: requestIds }, status: 'accepted', ...(winningSupplierId ? { supplierId: winningSupplierId } : {}) },
      select: { id: true, rfqId: true, supplierId: true, revision: true } }),
    // Project only conversion linkage, not quote terms, notes or payment data.
    db.$queryRaw<EventLink[]>(Prisma.sql`
      SELECT rfqId,actorId,json_extract(m,'$.quoteId') AS quoteId,json_extract(m,'$.revision') AS revision,
        json_extract(m,'$.after.convertedOrderId') AS orderId,json_extract(m,'$.after.convertedOrderNumber') AS orderNumber
      FROM (SELECT entityId AS rfqId,actorId,CASE WHEN json_valid(metadata) THEN metadata ELSE '{}' END AS m
        FROM auditLogs WHERE action='rfq_converted_to_order' AND entityType='rfqRequests' AND entityId IN (${Prisma.join(requestIds)}))`),
    db.rfqRequests.findMany({ where: { convertedOrderId: { in: orderIds } }, select: { id: true, convertedOrderId: true } }),
  ])
  const byOrder = new Map(orders.map(o => [o.id, o]))
  const byQuote = group(quotes, q => q.rfqId), byEvent = group(events, e => e.rfqId), byReference = group(references, r => r.convertedOrderId)
  for (const r of linked) {
    const order = r.convertedOrderId && byOrder.get(r.convertedOrderId)
    if (!order || order.orderNumber !== r.convertedOrderNumber || order.buyerId !== r.buyerId || order.subOrders.length !== 1) continue
    if (byReference.get(order.id)?.length !== 1) continue
    const accepted = byQuote.get(r.id), history = byEvent.get(r.id), shipment = order.subOrders[0]
    if (accepted?.length !== 1 || history?.length !== 1 || !shipmentStatuses.has(shipment.status)) continue
    const q = accepted[0], event = history[0]
    if (q.supplierId !== shipment.supplierId || event.actorId !== r.buyerId || event.quoteId !== q.id ||
      !(typeof event.revision === 'bigint' || typeof event.revision === 'number') || Number(event.revision) !== q.revision ||
      event.orderId !== order.id || event.orderNumber !== order.orderNumber) continue
    result.set(r.id, { evidence: 'verified_shipment', orderId: order.id, orderNumber: order.orderNumber,
      shipmentId: shipment.id, status: overallOrderStatus([shipment.status]) })
  }
  return result
}
