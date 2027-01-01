import {createHash} from 'node:crypto'
import {Prisma} from '@prisma/client'
import {db} from './db'
import {checkoutTransaction,acquireCheckoutKey} from './checkout-write'
export type HistoryKind='search'|'viewed'
export type HistorySelection={kind:HistoryKind;scope:'one'|'all';itemId:string|null}
export class HistoryIssue extends Error{constructor(readonly status:number,readonly code:string){super(code)}}
const H=(s:string)=>createHash('sha256').update(s).digest('hex')
const record=(owner:string,key:string)=>'private-history-original-'+H(JSON.stringify([1,owner,key]))
const action='private_history_selection_cleared',entityType='private_history'
const same=(a:HistorySelection,b:HistorySelection)=>a.kind===b.kind&&a.scope===b.scope&&a.itemId===b.itemId
async function snapshot(tx:Prisma.TransactionClient,owner:string,s:HistorySelection){
 // Normal account writers retain a small list. A restored large archive is
 // traversed by primary key in bounded batches, never sent to a public endpoint.
 const hash=createHash('sha256').update(JSON.stringify([1,owner,s.kind,s.scope,s.itemId])),start=s.itemId
 let after='',count=0
 for(;;){
  const byId=start?{id:start}:after?{id:{gt:after}}:{}
  const rows=s.kind==='search'?(await tx.searchHistory.findMany({where:{userId:owner,...byId},select:{id:true,createdAt:true,query:true,searchType:true,filters:true,selectedItemId:true,selectedItemType:true,resultCount:true},orderBy:{id:'asc'},take:128})).map(r=>({id:r.id,date:r.createdAt,revision:[r.query,r.searchType,r.filters,r.selectedItemId,r.selectedItemType,r.resultCount]})):
   (await tx.browsingHistory.findMany({where:{buyerId:owner,...byId},select:{id:true,viewedAt:true},orderBy:{id:'asc'},take:128})).map(r=>({id:r.id,date:r.viewedAt,revision:null}))
  for(const r of rows){hash.update(JSON.stringify([r.id,r.date.toISOString(),r.revision]));count++;after=r.id}
  if(start||rows.length<128)break
 }
 if(start&&!count)throw new HistoryIssue(404,'HISTORY_ITEM_NOT_FOUND')
 return {ownerId:owner,...s,recordCount:count,canClear:count>0,reviewKey:hash.digest('hex'),scopeDescription:'private_account_only',publicRecordChanged:false}
}
type Intent=HistorySelection&{ownerId:string;reviewKey:string}
type Receipt=Intent&{removedCount:number;filedAt:string;source:'private_history_removal';publicRecordChanged:false;otherAccountsChanged:false}
async function original(tx:Prisma.TransactionClient,owner:string,s:HistorySelection,key:string,review?:string){
 const row=await tx.auditLogs.findFirst({where:{id:record(owner,key),actorId:owner,entityType,action},select:{metadata:true}})
 if(!row)return null
 const r=JSON.parse(row.metadata??'null') as Receipt
 if(!r||r.ownerId!==owner||!same(r,s)||(review!==undefined&&r.reviewKey!==review))throw new HistoryIssue(409,'ORIGINAL_HISTORY_SELECTION_CHANGED')
 return r
}
export async function reviewHistory(owner:string,s:HistorySelection,key:string|null){
 return db.$transaction(async tx=>{if(!key)return snapshot(tx,owner,s);const result=await original(tx,owner,s,key);if(!result)throw new HistoryIssue(404,'HISTORY_RECEIPT_NOT_FOUND');return result})
}
export async function clearHistory(owner:string,s:Intent,key:string){
 if(s.ownerId!==owner)throw new HistoryIssue(409,'ACCOUNT_CHANGED')
 const release=await acquireCheckoutKey(owner,key)
 try{return await checkoutTransaction(true,async tx=>{
  const prior=await original(tx,owner,s,key,s.reviewKey);if(prior)return {data:prior,created:false}
  const current=await snapshot(tx,owner,s)
  if(!current.canClear||current.reviewKey!==s.reviewKey)throw new HistoryIssue(409,'REVIEWED_HISTORY_CHANGED')
  const only=s.itemId?{id:s.itemId}:{},del=s.kind==='search'?await tx.searchHistory.deleteMany({where:{userId:owner,...only}}):await tx.browsingHistory.deleteMany({where:{buyerId:owner,...only}})
  if(del.count!==current.recordCount)throw new HistoryIssue(409,'REVIEWED_HISTORY_CHANGED')
  const now=new Date(),receipt:Receipt={ownerId:owner,kind:s.kind,scope:s.scope,itemId:s.itemId,reviewKey:s.reviewKey,removedCount:del.count,filedAt:now.toISOString(),source:'private_history_removal',otherAccountsChanged:false,publicRecordChanged:false}
  await tx.auditLogs.create({data:{id:record(owner,key),actorId:owner,action,entityType,entityId:s.itemId,metadata:JSON.stringify(receipt),createdAt:now}});return {data:receipt,created:true}
 })}catch(e){if(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002'){const prior=await db.$transaction(tx=>original(tx,owner,s,key,s.reviewKey));if(prior)return {data:prior,created:false}}throw e}finally{release()}
}
