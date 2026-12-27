import { Prisma } from '@prisma/client'
import { positivePageParam, procurementHistoryPage } from './procurement-history-page'

type Scope = { buyerId: string } | { supplierId: string }
export async function privateInquiryPage(tx: Prisma.TransactionClient, query: URLSearchParams, scope: Scope) {
  const buyer = 'buyerId' in scope
  const owner = buyer ? Prisma.sql`q.buyerId=${scope.buyerId}` : Prisma.sql`q.supplierId=${scope.supplierId}`
  const search = (query.get('q') ?? '').trim(), requestedStatus = query.get('status') ?? ''
  const status = requestedStatus === 'all' ? '' : requestedStatus
  const page = positivePageParam(query.get('page'), 1, 20_000_000)
  // Keep the old default first 100 for both existing list clients.
  const limit = positivePageParam(query.get('limit'), 100, 100)
  const match = await procurementHistoryPage(tx, Prisma.sql`
    SELECT q.id,q.createdAt FROM sellerCustomerQueries q WHERE ${owner}
    ${status ? Prisma.sql`AND q.status=${status}` : Prisma.empty}
    ${search ? Prisma.sql`AND (
      q.id=${search} OR q.productId=${search}
      OR instr(lower(q.subject),lower(${search}))>0 OR instr(lower(q.message),lower(${search}))>0
      OR instr(lower(q.replyMessage),lower(${search}))>0
      OR instr(lower(json_extract(CASE WHEN json_valid(q.requestSnapshot) THEN q.requestSnapshot ELSE '{}' END,'$.product.productName')),lower(${search}))>0
      OR json_extract(CASE WHEN json_valid(q.requestSnapshot) THEN q.requestSnapshot ELSE '{}' END,'$.product.productSku')=${search}
      OR EXISTS (SELECT 1 FROM sellerQueryReplies r WHERE r.queryId=q.id AND instr(lower(r.replyMessage),lower(${search}))>0)
    )` : Prisma.empty}`, { search, status, kind: buyer ? 'buyer_query' : 'supplier_query' }, { page, limit, cursor: query.get('cursor') })
  if (!match) return null
  return { ids: match.ids, pagination: { page: match.page, limit, total: match.total, totalPages: Math.ceil(match.total / limit),
    hasMore: match.hasMore, nextCursor: match.nextCursor } }
}
