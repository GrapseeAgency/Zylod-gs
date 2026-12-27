import { Prisma } from '@prisma/client'
import { positivePageParam, procurementHistoryPage } from './procurement-history-page'

type Kind='buyer_sample'|'supplier_sample'|'buyer_inspection'|'admin_inspection'
const sampleKind=(kind:Kind)=>kind==='buyer_sample'||kind==='supplier_sample'
export function serviceHistoryRequested(query:URLSearchParams,kind:Kind){
  const specific=sampleKind(kind)?['sampleId','productId']:['inspectionId','orderId']
  // The existing admin inspection status-only filter remains a complete
  // filtered legacy list; bounded history is an explicit additional choice.
  return ['limit','page','cursor',...specific,...(kind==='admin_inspection'?[]:['status'])].some(key=>query.has(key))
}
export type ServiceHistoryWindow={ids:string[];pagination:{page:number;limit:number;total:number;totalPages:number;hasMore:boolean;nextCursor:string|null}}

/** Select actual requested service record references before loading heavier
 * product/address/audit-note evidence. Callers retain their existing owner
 * scope; only the existing admin inspection view has no buyer filter. */
export async function serviceRequestHistoryPage(tx:Prisma.TransactionClient,kind:Kind,ownerId:string|null,query:URLSearchParams):Promise<ServiceHistoryWindow|null>{
  const isSample=sampleKind(kind)
  const recordId=query.get(isSample?'sampleId':'inspectionId')||'',linkedId=query.get(isSample?'productId':'orderId')||''
  const status=query.get('status')||'',limit=positivePageParam(query.get('limit'),30,100),page=positivePageParam(query.get('page'),1,20_000_000)
  const eligible=isSample
    ? Prisma.sql`SELECT id,createdAt FROM sampleOrders WHERE 1=1
      ${kind==='supplier_sample'?Prisma.sql`AND supplierId=${ownerId}`:Prisma.sql`AND buyerId=${ownerId}`}
      ${linkedId?Prisma.sql`AND productId=${linkedId}`:Prisma.empty}`
    : Prisma.sql`SELECT id,createdAt FROM inspectionRequests WHERE 1=1
      ${kind==='buyer_inspection'?Prisma.sql`AND buyerId=${ownerId}`:Prisma.empty}
      ${linkedId?Prisma.sql`AND orderId=${linkedId}`:Prisma.empty}`
  const window=await procurementHistoryPage(tx,Prisma.sql`${eligible}
    ${recordId?Prisma.sql`AND id=${recordId}`:Prisma.empty}
    ${status?Prisma.sql`AND status=${status}`:Prisma.empty}`,
    {kind,search:JSON.stringify([recordId,linkedId]),status},{page,limit,cursor:query.get('cursor')})
  if(!window)return null
  return {ids:window.ids,pagination:{page:window.page,limit,total:window.total,totalPages:Math.ceil(window.total/limit),
    hasMore:window.hasMore,nextCursor:window.nextCursor}}
}
export function serviceHistoryRows<T extends {id:string}>(window:ServiceHistoryWindow|null,rows:T[]){
  if(!window)return rows
  const byId=new Map(rows.map(row=>[row.id,row]))
  return window.ids.flatMap(id=>{const row=byId.get(id);return row?[row]:[]})
}
