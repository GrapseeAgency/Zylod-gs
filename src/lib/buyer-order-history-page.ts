import { Prisma } from '@prisma/client'
import { positivePageParam, procurementHistoryPage } from './procurement-history-page'

export const buyerOrderPageRequested = (query: URLSearchParams) =>
  ['limit', 'page', 'cursor'].some(key => query.has(key))
export const buyerOrderSearch = (query: URLSearchParams) => query.get('search') ?? query.get('q') ?? ''

/** SQL projection of the existing canonical overallOrderStatus from the
 * original shipment states, including all terminal/mixed/empty cases.
 * It selects matching parent orders before page hydration; the response
 * still uses the shared canonical JS projection on the actual shipments. */
export const buyerOverallStatusSql = Prisma.sql`(
  SELECT CASE WHEN count(*)=0 THEN 'pending'
    WHEN sum(CASE WHEN lower(s.status)='delivered' THEN 1 ELSE 0 END)=count(*) THEN 'delivered'
    WHEN sum(CASE WHEN lower(s.status)='cancelled' THEN 1 ELSE 0 END)=count(*) THEN 'cancelled'
    WHEN sum(CASE WHEN lower(s.status)='returned' THEN 1 ELSE 0 END)=count(*) THEN 'returned'
    WHEN max(CASE WHEN lower(s.status) IN ('cancelled','returned','delivered') THEN 1 ELSE 0 END)=1 THEN 'partial'
    WHEN max(CASE WHEN lower(s.status)='shipped' THEN 1 ELSE 0 END)=1 THEN 'shipped'
    WHEN sum(CASE WHEN lower(s.status)='packed' THEN 1 ELSE 0 END)=count(*) THEN 'packed'
    WHEN max(CASE WHEN lower(s.status) IN ('confirmed','packed') THEN 1 ELSE 0 END)=1 THEN 'confirmed'
    ELSE 'pending' END
  FROM subOrders s WHERE s.orderId=o.id
)`

/** Compact buyer history pagination is explicit opt-in; maintain the older
 * list contract for callers not requesting a limit/page/cursor. */
export async function buyerOrderHistoryPage(tx: Prisma.TransactionClient, query: URLSearchParams, buyerId: string) {
  const rawStatus = query.get('status') ?? '', status = rawStatus === 'all' ? '' : rawStatus
  const search = buyerOrderSearch(query), orderId = query.get('orderId') || ''
  const page = positivePageParam(query.get('page'), 1, 20_000_000)
  const limit = positivePageParam(query.get('limit'), 20, 100)
  // Keep the existing visible supplier-name search's Unicode case behavior.
  // Resolve only distinct supplier names in the buyer's own actual orders,
  // not all order bodies or all supplier records.
  const names = search ? await tx.$queryRaw<Array<{ id: string; companyName: string | null }>>(Prisma.sql`
    SELECT DISTINCT so.supplierId AS id,p.companyName FROM orders o
    JOIN subOrders so ON so.orderId=o.id LEFT JOIN supplierProfiles p ON p.id=so.supplierId
    WHERE o.buyerId=${buyerId}
  `) : []
  const matchingSuppliers = names.filter(n => (n.companyName || 'Supplier').toLowerCase().includes(search.toLowerCase())).map(n => n.id)
  const statusMatch = status === 'processing'
    ? Prisma.sql`${buyerOverallStatusSql} IN ('pending','confirmed','packed')`
    : Prisma.sql`${buyerOverallStatusSql}=${status}`
  const window = await procurementHistoryPage(tx, Prisma.sql`
    SELECT o.id,o.placedAt AS createdAt FROM orders o WHERE o.buyerId=${buyerId}
    ${orderId ? Prisma.sql`AND o.id=${orderId}` : Prisma.empty}
    ${status ? Prisma.sql`AND ${statusMatch}` : Prisma.empty}
    ${search ? Prisma.sql`AND (o.id=${search} OR instr(lower(o.orderNumber),lower(${search}))>0
      OR EXISTS (SELECT 1 FROM subOrders so WHERE so.orderId=o.id AND so.supplierId IN
        (SELECT value FROM json_each(${JSON.stringify(matchingSuppliers)}))))` : Prisma.empty}
  `, { search, status: JSON.stringify([status,orderId]), kind: 'buyer_order' },
    { page, limit, cursor: query.get('cursor') })
  if (!window) return null
  return { ids: window.ids, pagination: { page: window.page, limit, total: window.total,
    totalPages: Math.ceil(window.total / limit), hasMore: window.hasMore, nextCursor: window.nextCursor } }
}
