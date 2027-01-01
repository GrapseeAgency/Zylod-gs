import {createHash} from 'node:crypto'
import type {Prisma} from '@prisma/client'
type Client=Pick<Prisma.TransactionClient,'auditLogs'|'sellerCustomerQueries'>
const action='private_inquiry_original_recorded',entityType='sellerCustomerQueries'
const originalId=(owner:string,key:string)=>'private-inquiry-original-'+createHash('sha256').update(JSON.stringify([1,owner,key])).digest('hex')
export const validInquiryKey=(key:string|null):key is string=>!!key&&/^[A-Za-z0-9_-]{16,100}$/.test(key)

export async function recordInquiryOriginal(tx:Client,ownerId:string,key:string,row:{id:string,supplierId:string,createdAt:Date}){
  await tx.auditLogs.create({data:{id:originalId(ownerId,key),actorId:ownerId,action,entityType,entityId:row.id,
    metadata:JSON.stringify({v:1,supplierProfileId:row.supplierId,filedAt:row.createdAt.toISOString()})}})
}
export async function inquiryOriginalExists(tx:Client,owner:string,key:string){
  return !!(await tx.auditLogs.findUnique({where:{id:originalId(owner,key)},select:{id:true}}))
}
export async function privateInquiryOriginal(tx:Client,ownerId:string,supplierProfileId:string,key:string){
  const stamp=await tx.auditLogs.findUnique({where:{id:originalId(ownerId,key)},select:{action:true,actorId:true,entityType:true,entityId:true,metadata:true}})
  if(stamp){
    const m=JSON.parse(stamp.metadata??'null')
    if(stamp.action!==action||stamp.actorId!==ownerId||stamp.entityType!==entityType||!stamp.entityId||m?.v!==1||typeof m.supplierProfileId!=='string'||typeof m.filedAt!=='string'||new Date(m.filedAt).toISOString()!==m.filedAt)throw Error('Invalid private filing record')
    return m.supplierProfileId===supplierProfileId?{ownerId,supplierProfileId,inquiryId:stamp.entityId,filedAt:m.filedAt as string,source:'immutable_filing' as const}:null
  }
  // Older filings have no original stamp. Return only retained origin fields,
  // never the current status, the buyer's subject/message, or a guessed shop.
  const row=await tx.sellerCustomerQueries.findFirst({where:{buyerId:ownerId,requestKey:key,supplierId:supplierProfileId},select:{id:true,createdAt:true}})
  return row?{ownerId,supplierProfileId,inquiryId:row.id,filedAt:row.createdAt.toISOString(),source:'retained_legacy_inquiry' as const}:null
}
