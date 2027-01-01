import {createHash} from 'node:crypto'
import {Prisma} from '@prisma/client'
import {db} from './db'
import {acquireCheckoutKey,checkoutTransaction} from './checkout-write'
import type {Shelf} from './buyer-saved-register'
type Row={id:string;createdAt:Date;productId?:string;categoryId?:string;variantId?:string|null;quantity?:number;note?:string|null;notifyOnNew?:boolean}
const hash=(s:string)=>createHash('sha256').update(s).digest('hex')
export function removalReview(owner:string,kind:Shelf,r:Row){return hash(JSON.stringify([1,owner,kind,r.id,r.createdAt.toISOString(),r.productId??r.categoryId,r.variantId??null,r.quantity??null,r.note??null,r.notifyOnNew??null]))}
export class RemovalIssue extends Error{constructor(readonly status:number,readonly code:string){super(code)}}
type Selection={ownerId:string;kind:Shelf;itemId:string;review:string}
type Receipt={ownerId:string;kind:Shelf;itemId:string;entityId:string;review:string;source:'buyer_saved_record_removed';removedAt:string;cartChanged:false;orderCreated:false}
function fileId(owner:string,key:string){return 'saved-register-original-'+hash(JSON.stringify([owner,key]))}
const action='buyer_saved_record_removed'
async function original(tx:Prisma.TransactionClient,owner:string,kind:Shelf,id:string,key:string,expected?:string):Promise<Receipt|null>{
 const record=await tx.auditLogs.findFirst({where:{id:fileId(owner,key),actorId:owner,action,entityType:'buyer_saved_register'},select:{metadata:true}})
 if(!record)return null
 const r=JSON.parse(record.metadata??'null') as Receipt
 if(!r||r.kind!==kind||r.itemId!==id||r.ownerId!==owner||(expected!==undefined&&r.review!==expected))throw new RemovalIssue(409,'ORIGINAL_SELECTION_CHANGED')
 return r
}
export async function readRemoval(owner:string,kind:Shelf,id:string,key:string){const r=await db.$transaction(tx=>original(tx,owner,kind,id,key));if(!r)throw new RemovalIssue(404,'REMOVAL_RECEIPT_NOT_FOUND');return r}
export async function removeReviewed(owner:string,s:Selection,key:string){
 if(owner!==s.ownerId)throw new RemovalIssue(409,'ACCOUNT_CHANGED')
 const release=await acquireCheckoutKey(owner,key)
 try{return await checkoutTransaction(true,async tx=>{
  const prior=await original(tx,owner,s.kind,s.itemId,key,s.review);if(prior)return {data:prior,created:false}
  const w={id:s.itemId,buyerId:owner}
  const row=s.kind==='later'?await tx.savedForLater.findFirst({where:{id:s.itemId,userId:owner}}):
   s.kind==='categories'?await tx.followedCategories.findFirst({where:w}):await tx.wishlists.findFirst({where:w})
  if(!row)throw new RemovalIssue(404,'SAVED_RECORD_NOT_FOUND')
  if(removalReview(owner,s.kind,row)!==s.review)throw new RemovalIssue(409,'REVIEWED_SELECTION_CHANGED')
  const now=new Date(),receipt:Receipt={ownerId:owner,kind:s.kind,itemId:s.itemId,entityId:'productId' in row?row.productId:row.categoryId,review:s.review,source:action,removedAt:now.toISOString(),cartChanged:false,orderCreated:false}
  const change=s.kind==='later'?await tx.savedForLater.deleteMany({where:{id:s.itemId,userId:owner}}):s.kind==='categories'?await tx.followedCategories.deleteMany({where:w}):await tx.wishlists.deleteMany({where:w})
  if(change.count!==1)throw new RemovalIssue(409,'REVIEWED_SELECTION_CHANGED')
  await tx.auditLogs.create({data:{id:fileId(owner,key),actorId:owner,action,entityType:'buyer_saved_register',entityId:s.itemId,metadata:JSON.stringify(receipt),createdAt:now}});return {data:receipt,created:true}
 })}catch(e){if(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002'){const prior=await db.$transaction(tx=>original(tx,owner,s.kind,s.itemId,key,s.review));if(prior)return {data:prior,created:false}}throw e}finally{release()}
}
