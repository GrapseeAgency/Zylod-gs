import { Prisma } from '@prisma/client'
import { positivePageParam, procurementHistoryPage } from './procurement-history-page'

type Rail='buyer'|'seller'
export function supportMessagePagingRequested(query:URLSearchParams){
  return ['limit','page','cursor'].some(key=>query.has(key))
}

/** Select newest positions first so opening a conversation shows its latest
 * messages. Return each page chronologically; the older cursor is the oldest
 * actual selected message. The caller already resolved the existing ticket
 * scope in this same read transaction. */
export async function supportMessageHistoryPage(tx:Prisma.TransactionClient,rail:Rail,ticketId:string,query:URLSearchParams){
  const limit=positivePageParam(query.get('limit'),40,100),page=positivePageParam(query.get('page'),1,20_000_000)
  const eligible=rail==='buyer'?Prisma.sql`SELECT id,createdAt FROM supportTicketMessages WHERE ticketId=${ticketId}`
    :Prisma.sql`SELECT id,createdAt FROM sellerSupportMessages WHERE ticketId=${ticketId}`
  const window=await procurementHistoryPage(tx,eligible,{kind:rail==='buyer'?'buyer_support_message':'seller_support_message',search:ticketId,status:''},
    {page,limit,cursor:query.get('cursor')})
  if(!window)return null
  return {ids:[...window.ids].reverse(),pagination:{page:window.page,limit,total:window.total,totalPages:Math.ceil(window.total/limit),
    hasMore:window.hasMore,nextCursor:window.nextCursor}}
}

export function chronologicalMessageRows<T extends {id:string}>(ids:string[],rows:T[]){
  const byId=new Map(rows.map(row=>[row.id,row]))
  return ids.flatMap(id=>{const row=byId.get(id);return row?[row]:[]})
}
