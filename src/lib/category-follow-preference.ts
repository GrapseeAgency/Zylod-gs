import {createHash} from 'node:crypto'
import {Prisma} from '@prisma/client'
import {db} from './db'
import {acquireCheckoutKey,checkoutTransaction} from './checkout-write'
const action='saved_category_notice_preference',entityType='followedCategories'
type Expected={ownerId:string;itemId:string;categoryId:string;expectedEnabled:boolean;revision:number;value:boolean}
export class PreferenceIssue extends Error{constructor(readonly status:number,readonly code:string){super(code)}}
export const notificationRevision=(tx:Prisma.TransactionClient,owner:string,item:string)=>tx.auditLogs.count({where:{actorId:owner,entityType,entityId:item,action}})
const record=(owner:string,key:string)=>'category-follow-setting-'+createHash('sha256').update(JSON.stringify([owner,key])).digest('hex')
async function original(tx:Prisma.TransactionClient,owner:string,item:string,key:string,expected?:Expected){
 const r=await tx.auditLogs.findFirst({where:{id:record(owner,key),actorId:owner,action,entityType},select:{metadata:true}})
 if(!r)return null
 const saved=JSON.parse(r.metadata??'null')
 if(!saved||saved.ownerId!==owner||saved.itemId!==item||(expected&&['categoryId','expectedEnabled','revision','value'].some(k=>expected[k as keyof Expected]!==saved[k])))throw new PreferenceIssue(409,'ORIGINAL_SETTING_CHANGED')
 return saved
}
export const categoryNoticeOriginal=async(owner:string,item:string,key:string)=>{const r=await db.$transaction(tx=>original(tx,owner,item,key));if(!r)throw new PreferenceIssue(404,'ORIGINAL_SETTING_NOT_FOUND');return r}
export async function changeNotice(owner:string,s:Expected,key:string){
 if(owner!==s.ownerId)throw new PreferenceIssue(409,'ACCOUNT_CHANGED')
 const release=await acquireCheckoutKey(owner,key)
 try{return await checkoutTransaction(true,async tx=>{
  const earlier=await original(tx,owner,s.itemId,key,s);if(earlier)return {data:earlier,created:false}
  const row=await tx.followedCategories.findFirst({where:{id:s.itemId,buyerId:owner,categoryId:s.categoryId},include:{category:{select:{isActive:true}}}})
  if(!row)throw new PreferenceIssue(404,'FOLLOW_NOT_FOUND')
  const rev=await notificationRevision(tx,owner,row.id)
  if(rev!==s.revision||row.notifyOnNew!==s.expectedEnabled||(!row.category.isActive&&s.value))throw new PreferenceIssue(409,'REVIEWED_FOLLOW_CHANGED')
  const n=await tx.followedCategories.updateMany({where:{id:row.id,buyerId:owner,categoryId:s.categoryId,notifyOnNew:s.expectedEnabled},data:{notifyOnNew:s.value}})
  if(n.count!==1)throw new PreferenceIssue(409,'REVIEWED_FOLLOW_CHANGED')
  const now=new Date(),out={...s,newRevision:rev+1,filedAt:now.toISOString(),source:'buyer_category_notice_choice',providerEnrolled:false,notificationSent:false}
  await tx.auditLogs.create({data:{id:record(owner,key),actorId:owner,entityType,action,entityId:row.id,createdAt:now,metadata:JSON.stringify(out)}});return {data:out,created:true}
 })}catch(e){if(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002'){const previous=await db.$transaction(tx=>original(tx,owner,s.itemId,key,s));if(previous)return {data:previous,created:false}}throw e}finally{release()}
}
