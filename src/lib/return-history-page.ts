import { Prisma } from '@prisma/client'
import { positivePageParam, procurementHistoryPage } from './procurement-history-page'

export const RETURN_HISTORY_STATUSES = ['pending', 'approved', 'rejected', 'refunded'] as const
export type ReturnHistoryStatus = (typeof RETURN_HISTORY_STATUSES)[number]
export function invalidReturnStatus(raw: string | null) {
  return Boolean(raw && raw !== 'all' && !RETURN_HISTORY_STATUSES.includes(raw as ReturnHistoryStatus))
}
export const RETURN_HISTORY_STATUS_ERROR = `Invalid status — use one of ${RETURN_HISTORY_STATUSES.join(', ')} or all`

type Scope = { buyerId: string } | { supplierId: string } | { admin: true; take: number }

/** Match actual return lines before paginating, never a seller's most recent
 * catalog/order activity. The same stable keyset/numbered window used by the
 * other procurement archives keeps the participant default 50 and admin
 * queue's existing validated take (default 100, max 200). */
export async function returnHistoryPage(tx: Prisma.TransactionClient, query: URLSearchParams, scope: Scope) {
  const buyer = 'buyerId' in scope
  const supplier = 'supplierId' in scope
  const search = (query.get('q') ?? '').trim()
  const requestedStatus = query.get('status') ?? ''
  const status = requestedStatus === 'all' ? '' : requestedStatus
  const orderId = query.get('orderId') || ''
  const page = positivePageParam(query.get('page'), 1, 20_000_000)
  const limit = 'admin' in scope ? scope.take : positivePageParam(query.get('limit'), 50, 100)
  const ownedLine = supplier ? Prisma.sql`
    SELECT 1 FROM returnRequestItems ri
    JOIN orderItems oi ON oi.id=ri.orderItemId
    JOIN subOrders so ON so.id=oi.subOrderId
    WHERE ri.returnRequestId=r.id AND so.orderId=r.orderId AND so.supplierId=${scope.supplierId}
  ` : Prisma.sql`SELECT 1 FROM returnRequestItems ri WHERE ri.returnRequestId=r.id`
  const owner = buyer ? Prisma.sql`r.buyerId=${scope.buyerId}` : supplier ? Prisma.sql`EXISTS (${ownedLine})` : Prisma.sql`1=1`
  const orderOwner = buyer ? Prisma.sql`AND o.buyerId=${scope.buyerId}` : Prisma.empty
  const match = await procurementHistoryPage(tx, Prisma.sql`
    SELECT r.id,r.createdAt FROM returnRequests r WHERE ${owner}
    ${status ? Prisma.sql`AND r.status=${status}` : Prisma.empty}
    ${orderId ? Prisma.sql`AND r.orderId=${orderId}` : Prisma.empty}
    ${search ? Prisma.sql`AND (
      r.id=${search} OR lower(r.returnNumber)=lower(${search}) OR r.orderId=${search}
      OR EXISTS (SELECT 1 FROM orders o WHERE o.id=r.orderId ${orderOwner} AND lower(o.orderNumber)=lower(${search}))
      OR EXISTS (${ownedLine} AND instr(lower(ri.reason),lower(${search}))>0)
    )` : Prisma.empty}
  `, { search, status: JSON.stringify([status, orderId]), kind: buyer ? 'buyer_return' : supplier ? 'supplier_return' : 'admin_return' },
    { page, limit, cursor: query.get('cursor') })
  if (!match) return null
  return { ids: match.ids, pagination: { page: match.page, limit, total: match.total,
    totalPages: Math.ceil(match.total / limit), hasMore: match.hasMore, nextCursor: match.nextCursor } }
}
