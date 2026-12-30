import {createHash} from 'node:crypto'
import type {Prisma} from '@prisma/client'

export const withdrawalStatuses=['pending','processing','completed','failed'] as const
export type WithdrawalRail='buyer'|'supplier'
type Status=typeof withdrawalStatuses[number]
type Db=Pick<Prisma.TransactionClient,'buyerPayouts'|'sellerPayouts'>
export class WithdrawalArchiveError extends Error{}
const invalid=()=>new WithdrawalArchiveError('Invalid page or filter for this withdrawal archive.')
const scopeOf=(ownerId:string,rail:WithdrawalRail,status:string)=>createHash('sha256').update(JSON.stringify([1,ownerId,rail,status])).digest('hex')
const next=(scope:string,d:Date,id:string)=>Buffer.from(JSON.stringify({v:1,scope,at:d.toISOString(),id})).toString('base64url')
function parse(raw:string|null,scope:string){
 if(raw===null)return null
 if(raw.length>800||!/^[A-Za-z0-9_-]+$/.test(raw))throw invalid()
 try{
  const p=JSON.parse(Buffer.from(raw,'base64url').toString('utf8')),date=new Date(p.at)
  if(p.v!==1||p.scope!==scope||typeof p.id!=='string'||!p.id||p.id.length>140||typeof p.at!=='string'||date.toISOString()!==p.at)throw invalid()
  return {createdAt:date,id:p.id as string}
 }catch{throw invalid()}
}
export async function withdrawalFilingWindow(tx:Db,ownerId:string,rail:WithdrawalRail,supplierId:string|null,search:URLSearchParams){
 if(['rail','status','limit','cursor'].some(k=>search.getAll(k).length>1))throw invalid()
 const status=search.get('status')??'all',rawLimit=search.get('limit')??'20'
 if(status!=='all'&&!withdrawalStatuses.includes(status as Status)||!/^\d{1,2}$/.test(rawLimit)||+rawLimit<1||+rawLimit>50)throw invalid()
 const limit=+rawLimit,scope=scopeOf(ownerId,rail,status),anchor=parse(search.get('cursor'),scope)
 const bound=anchor?{OR:[{createdAt:{lt:anchor.createdAt}},{createdAt:anchor.createdAt,id:{lt:anchor.id}}]}:{}
 const filter=status==='all'?{}:{status}
 const select={id:true,amount:true,method:true,status:true,reference:true,processedAt:true,createdAt:true} as const
 const opts={take:limit+1,orderBy:[{createdAt:'desc' as const},{id:'desc' as const}],select}
 const [all,rows]=rail==='buyer'
   ?await Promise.all([tx.buyerPayouts.groupBy({by:['status'],where:{userId:ownerId},_count:{_all:true}}),tx.buyerPayouts.findMany({...opts,where:{userId:ownerId,...filter,...bound}})])
   :await Promise.all([tx.sellerPayouts.groupBy({by:['status'],where:{supplierId:supplierId!},_count:{_all:true}}),tx.sellerPayouts.findMany({...opts,where:{supplierId:supplierId!,...filter,...bound}})])
 const counts={all:0,pending:0,processing:0,completed:0,failed:0,other:0}
 for(const part of all){const count=part._count._all;counts.all+=count;if(withdrawalStatuses.includes(part.status as Status))counts[part.status as Status]+=count;else counts.other+=count}
 const visible=rows.slice(0,limit),last=visible.at(-1)
 return {rail,source:'withdrawal_filings',status,counts,matching:status==='all'?counts.all:counts[status as Status],
  items:visible.map(p=>({id:p.id,amount:p.amount,currency:'BDT',method:p.method,status:p.status,reference:p.reference,submittedAt:p.createdAt.toISOString(),processedAt:p.processedAt?.toISOString()??null})),
  nextCursor:rows.length>limit&&last?next(scope,last.createdAt,last.id):null}
}
