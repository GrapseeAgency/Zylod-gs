import { Prisma } from '@prisma/client'
import { positivePageParam, procurementHistoryPage } from './procurement-history-page'

const SHIPMENT_STATUSES = ['pending', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled', 'returned'] as const

/** Ordinary supplier fulfillment archive. Preserve the existing status
 * normalization and the initial 100 shipments; select actual matching
 * shipment ids before loading order lines or pricing evidence. */
export async function supplierOrderHistoryPage(tx: Prisma.TransactionClient, query: URLSearchParams, supplierId: string) {
  const rawStatus = (query.get('status') || '').trim().toLowerCase()
  const status = (SHIPMENT_STATUSES as readonly string[]).includes(rawStatus) ? rawStatus : ''
  const search = (query.get('q') ?? '').trim(), orderId = query.get('orderId') || ''
  const page = positivePageParam(query.get('page'), 1, 20_000_000)
  const limit = positivePageParam(query.get('limit'), 100, 100)
  const window = await procurementHistoryPage(tx, Prisma.sql`
    SELECT s.id,s.createdAt FROM subOrders s JOIN orders o ON o.id=s.orderId
    WHERE s.supplierId=${supplierId}
    ${status ? Prisma.sql`AND s.status=${status}` : Prisma.empty}
    ${orderId ? Prisma.sql`AND s.orderId=${orderId}` : Prisma.empty}
    ${search ? Prisma.sql`AND (s.id=${search} OR s.orderId=${search}
      OR lower(o.orderNumber)=lower(${search}) OR lower(s.trackingNumber)=lower(${search})
      OR EXISTS (SELECT 1 FROM buyerProfiles bp WHERE bp.userId=o.buyerId
        AND (instr(lower(bp.fullName),lower(${search}))>0 OR instr(lower(bp.businessName),lower(${search}))>0)))` : Prisma.empty}
  `, { search, status: JSON.stringify([status,orderId,supplierId]), kind: 'supplier_order' },
    { page, limit, cursor: query.get('cursor') })
  if (!window) return null
  return { ids: window.ids, pagination: { page: window.page,limit,total: window.total,
    totalPages: Math.ceil(window.total / limit),hasMore: window.hasMore,nextCursor: window.nextCursor } }
}
