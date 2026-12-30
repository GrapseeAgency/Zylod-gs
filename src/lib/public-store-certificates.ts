import type {Prisma} from '@prisma/client'
import {db} from '@/lib/db'
import {certificationStatus,certStatuses,CERTIFICATION_EXPIRING_WINDOW_MS,type CertificationStatus} from './certification-date'

export const certificateStoreScope=(supplierId:string):Prisma.productCertificationsWhereInput=>({product:{supplierId,isActive:true,isApproved:true}})
export function dateFilter(status:CertificationStatus,now:Date):Prisma.productCertificationsWhereInput {
  const cut=new Date(now.getTime()+CERTIFICATION_EXPIRING_WINDOW_MS),issued=db.productCertifications.fields.issuedAt
  if(status==='inconsistent_dates')return {expiresAt:{lte:issued}}
  if(status==='not_yet_issued')return {issuedAt:{gt:now},OR:[{expiresAt:null},{expiresAt:{gt:issued}}]}
  if(status==='no_expiry_recorded')return {issuedAt:{lte:now},expiresAt:null}
  if(status==='expired')return {issuedAt:{lte:now},expiresAt:{gt:issued,lte:now}}
  if(status==='expiring_soon')return {issuedAt:{lte:now},expiresAt:{gt:now,lte:cut}}
  return {issuedAt:{lte:now},expiresAt:{gt:cut}}
}
export const fileFields={id:true,certName:true,issuedBy:true,issuedAt:true,expiresAt:true,product:{select:{id:true,name:true}}} as const
export function publicStoreFiling(r:{id:string;certName:string;issuedBy:string;issuedAt:Date;expiresAt:Date|null;product:{id:string;name:string}},now:Date){
  return {id:r.id,certName:r.certName,issuedBy:r.issuedBy,issuedAt:r.issuedAt,expiresAt:r.expiresAt,
    status:certificationStatus(r.issuedAt,r.expiresAt,now),productId:r.product.id,productName:r.product.name}
}
export async function publicStoreCertificateRollup(supplierId:string){
  const scope=certificateStoreScope(supplierId),now=new Date()
  return db.$transaction(async tx=>{
    // The header needs counts and a small preview, not the supplier's entire document history.
    const counts=await Promise.all(certStatuses.map(s=>tx.productCertifications.count({where:{AND:[scope,dateFilter(s,now)]}})))
    const [active,expiringSoon,expired,notYetIssued,noExpiryRecorded,inconsistentDates]=counts
    const issuers=await tx.productCertifications.groupBy({by:['issuedBy'],where:scope,orderBy:{issuedBy:'asc'}})
    const rows=await tx.productCertifications.findMany({where:scope,orderBy:[{issuedAt:'desc'},{id:'desc'}],select:fileFields,take:6})
    return {total:counts.reduce((a,b)=>a+b,0),active,expiringSoon,expired,notYetIssued,noExpiryRecorded,inconsistentDates,
      issuers:issuers.map(i=>i.issuedBy).filter(s=>s.trim()),recent:rows.map(r=>publicStoreFiling(r,now))}
  })
}
