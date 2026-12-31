import type {Prisma} from '@prisma/client'
import {REQUIRED_KYC,reviewDocumentUrl} from './kyc-private'
type Tx=Prisma.TransactionClient
type Stamp={id:string;documentType:string;uploadedAt:Date;status:string;fileUrl:string|null;reviewedAt:Date|null}
export function latestDocument<T extends {documentType:string;uploadedAt:Date}>(rows:T[],type:string){
 const matching=rows.filter(r=>r.documentType===type)
 if(!matching.length)return {kind:'not_recorded' as const,row:null,tiedCount:0}
 const latest=matching.reduce((n,r)=>Math.max(n,r.uploadedAt.getTime()),-Infinity),tied=matching.filter(r=>r.uploadedAt.getTime()===latest)
 return tied.length===1?{kind:'latest_record' as const,row:tied[0],tiedCount:1}:{kind:'ambiguous_latest' as const,row:null,tiedCount:tied.length}
}
function status(s:string){return ['pending','under_review','verified','rejected'].includes(s)?s:'other_recorded'}
export async function documentEvidence(tx:Tx,supplierId:string){
 // Only two rows are needed to detect a tie at the most recent recorded instant.
 return Promise.all(REQUIRED_KYC.map(async type=>{
  const rows:Stamp[]=await tx.sellerVerificationDocuments.findMany({where:{supplierId,documentType:type},orderBy:[{uploadedAt:'desc'},{id:'desc'}],take:2,select:{id:true,documentType:true,uploadedAt:true,status:true,fileUrl:true,reviewedAt:true}})
  const picked=latestDocument(rows,type),r=picked.row
  return {type,source:picked.kind,status:r?status(r.status):null,recordedAt:r?.uploadedAt.toISOString()??null,reviewedAt:r?.reviewedAt?.toISOString()??null,privateReferenceRecorded:r?Boolean(reviewDocumentUrl(r.id,r.fileUrl)):false,fileReadPerformed:false,issuerVerified:false}
 }))
}
export async function profileEvidence(tx:Tx,ownerId:string){
 const u=await tx.users.findUnique({where:{id:ownerId},select:{userType:true,email:true,phone:true,isEmailVerified:true,isPhoneVerified:true}})
 if(!u)return null
 const contact=(v:string|null,verified:boolean)=>!v?.trim()?'not_recorded':verified?'verified':'unverified'
 const supplier=u.userType==='supplier'?await tx.supplierProfiles.findUnique({where:{userId:ownerId},select:{id:true,verificationStatus:true,verifiedAt:true}}):null
 return {ownerId,role:u.userType,contacts:{email:contact(u.email,u.isEmailVerified),phone:contact(u.phone,u.isPhoneVerified)},supplierReview:supplier?{supplierId:supplier.id,status:supplier.verificationStatus,approvalRecorded:supplier.verificationStatus==='approved',approvedAt:supplier.verificationStatus==='approved'?supplier.verifiedAt?.toISOString()??null:null,documents:await documentEvidence(tx,supplier.id),source:'marketplace_supplier_review',issuerVerified:false}:null,rankProgram:null,salesMilestone:null,benefits:[],nextLevel:null,level:null,levelName:null,source:'account_verification_records'}
}
