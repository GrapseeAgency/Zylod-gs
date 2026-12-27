import { Prisma } from '@prisma/client'
import { positivePageParam, procurementHistoryPage } from './procurement-history-page'

type Rail = 'buyer' | 'seller'
export function buyerSupportArchiveRequested(query: URLSearchParams) {
  return ['limit','page','cursor','ticketId','relatedOrderId','status'].some(key=>query.has(key))
}

/** Select actual existing ticket references before loading heavier rows and
 * message counts. A null owner comes only from the existing admin registry.
 * Existing status values are literal, never inferred from messages. */
export async function supportTicketHistoryPage(tx: Prisma.TransactionClient, rail: Rail, ownerId: string | null, query: URLSearchParams) {
  const ticketId = query.get('ticketId') || ''
  const relatedOrderId=query.get('relatedOrderId')||''
  const relatedShipmentId=rail==='seller'?query.get('relatedShipmentId')||'':''
  const status = query.get('status') || ''
  const limit = positivePageParam(query.get('limit'),rail === 'seller'?100:30,100)
  const page = positivePageParam(query.get('page'),1,20_000_000)
  const eligible = rail === 'buyer'
    ? Prisma.sql`SELECT id,createdAt FROM supportTickets WHERE 1=1
      ${ownerId!==null ? Prisma.sql`AND userId=${ownerId}` : Prisma.empty}
      ${relatedOrderId ? Prisma.sql`AND relatedOrderId=${relatedOrderId}` : Prisma.empty}`
    : Prisma.sql`SELECT id,createdAt FROM sellerSupportTickets WHERE 1=1
      ${ownerId!==null ? Prisma.sql`AND supplierId=${ownerId}` : Prisma.empty}
      ${relatedOrderId ? Prisma.sql`AND relatedOrderId=${relatedOrderId}` : Prisma.empty}
      ${relatedShipmentId ? Prisma.sql`AND relatedShipmentId=${relatedShipmentId}` : Prisma.empty}`
  const window = await procurementHistoryPage(tx,Prisma.sql`${eligible}
    ${ticketId ? Prisma.sql`AND id=${ticketId}` : Prisma.empty}
    ${status ? Prisma.sql`AND status=${status}` : Prisma.empty}`,
    {kind:rail==='seller'?'seller_support':'buyer_support',search:JSON.stringify(relatedShipmentId?[ticketId,relatedOrderId,relatedShipmentId]:[ticketId,relatedOrderId]),status},
    {page,limit,cursor:query.get('cursor')})
  if (!window) return null
  const groups = rail === 'buyer'
    ? await tx.supportTickets.groupBy({ by:['status'],where:ownerId!==null?{userId:ownerId}:{},_count:{id:true} })
    : await tx.sellerSupportTickets.groupBy({ by:['status'],where:ownerId!==null?{supplierId:ownerId}:{},_count:{id:true} })
  return {ids:window.ids,pagination:{page:window.page,limit,total:window.total,totalPages:Math.ceil(window.total/limit),
    hasMore:window.hasMore,nextCursor:window.nextCursor},countsByStatus:Object.fromEntries(groups.map(g=>[g.status,g._count.id]))}
}
