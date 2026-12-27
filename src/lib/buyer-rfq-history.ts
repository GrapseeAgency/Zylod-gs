import { Prisma } from '@prisma/client'
import { procurementHistoryPage, type HistoryPaging } from './procurement-history-page'
export { positivePageParam } from './procurement-history-page'

export function buyerRfqHistoryPage(tx: Prisma.TransactionClient, filters: { buyerId: string; search: string; status: string }, paging: HistoryPaging) {
  const { buyerId, status, search } = filters
  return procurementHistoryPage(tx, Prisma.sql`
    SELECT id,createdAt FROM rfqRequests WHERE buyerId=${buyerId}
    ${status ? Prisma.sql`AND status=${status}` : Prisma.empty}
    ${search ? Prisma.sql`AND (id=${search} OR convertedOrderId=${search} OR lower(convertedOrderNumber)=lower(${search})
      OR instr(lower(title),lower(${search}))>0)` : Prisma.empty}`, { search, status, kind: 'buyer' }, paging)
}
