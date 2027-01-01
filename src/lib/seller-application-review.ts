import {Prisma} from '@prisma/client'
import {createHash} from 'node:crypto'
import {z} from 'zod'
import {db} from './db'
import {REQUIRED_KYC,readKyc,invalidateKycCaches} from './kyc-private'
import {policyRevision} from './registration-consent'
import {ApplicationIssue} from './seller-application'
import {bankReference} from './saved-bank-reference'
import {acquireCheckoutKey,checkoutTransaction} from './checkout-write'
type Tx=Prisma.TransactionClient
const H=(x:unknown)=>createHash('sha256').update(JSON.stringify(x)).digest('hex'),err=(s:number,c:string)=>new ApplicationIssue(s,c),pick={id:true,documentType:true,byteLength:true,mimeType:true,decision:true,filedAt:true,reviewedAt:true,reason:true,privateRef:true} as const
async function facts(tx:Tx,id:string){
 const a=await tx.buyerSellerApplications.findUnique({where:{id}});if(!a)throw err(404,'APPLICATION_NOT_FOUND');const owner=await tx.users.findUnique({where:{id:a.ownerId},select:{userType:true,phone:true,isPhoneVerified:true,accountStatus:true}}),existing=await tx.supplierProfiles.findUnique({where:{userId:a.ownerId},select:{id:true}})
 const ps=await tx.legalDocuments.findMany({where:{isActive:true,effectiveDate:{lte:new Date()},docType:{in:['terms_of_service','privacy_policy','wholesale_terms']}}})
 const policiesCurrent=Object.entries({terms_of_service:a.termsRevision,privacy_policy:a.privacyRevision,wholesale_terms:a.wholesaleRevision}).every(([kind,rev])=>{const p=ps.find(r=>r.docType===kind);return !!p&&policyRevision(p).revisionId===rev})
 const bank=a.bankReferenceId?await tx.paymentMethods.findFirst({where:{id:a.bankReferenceId,userId:a.ownerId,type:'bank'}}):null,b=bank?bankReference(bank):null,bankCurrent=!a.bankReferenceId||!!b&&JSON.stringify({id:b.id,bankName:b.bankName,last4:b.last4,verified:false,settlementAuthorized:false})===a.bankReferenceSummary
 const docs=await Promise.all(REQUIRED_KYC.map(async kind=>{const rs=await tx.buyerSellerApplicationDocuments.findMany({where:{applicationId:id,documentType:kind},orderBy:[{filedAt:'desc'},{id:'desc'}],select:pick,take:2});const ambiguous=rs.length>1&&+rs[0].filedAt===+rs[1].filedAt;return {kind,ambiguous,doc:ambiguous?null:rs[0]??null}}))
 const blockers:string[]=[];if(a.state!=='awaiting_marketplace_review')blockers.push('application_not_open');if(owner?.userType!=='buyer'||existing)blockers.push('not_eligible_buyer');if(owner?.accountStatus!=='active'||!owner.isPhoneVerified||owner.phone!==a.contactPhone)blockers.push('contact_changed');if(!policiesCurrent)blockers.push('policies_changed');if(!bankCurrent)blockers.push('bank_reference_changed')
 for(const r of docs){if(!r.doc||r.ambiguous||r.doc.decision!=='accepted')blockers.push('current_'+r.kind+'_not_accepted')}
 const revision=H([1,a.id,a.ownerId,a.reviewRevision,a.state,owner,existing,bankCurrent,policiesCurrent,docs.map(x=>[x.kind,x.ambiguous,x.doc])])
 return {a,docs,blockers,revision}
}
export async function operatorWindow(q:URLSearchParams){
 const id=q.get('id'),state=q.get('state')??'awaiting_marketplace_review',limit=Number(q.get('limit')??20),after=q.get('after')
 if([...q.keys()].some(k=>!['id','state','limit','after'].includes(k)||q.getAll(k).length!==1)||!['awaiting_marketplace_review','approved','rejected'].includes(state)||!Number.isSafeInteger(limit)||limit<1||limit>50||id!==null&&(!id||id.length>190||q.size!==1))throw err(400,'INVALID_APPLICATION_REVIEW_QUERY')
 return db.$transaction(async tx=>{if(id){const {a,docs,blockers,revision}=await facts(tx,id);return {application:{id:a.id,ownerId:a.ownerId,companyName:a.companyName,ownerName:a.ownerName,contactPhone:a.contactPhone,businessType:a.businessType,district:a.district,area:a.area,state:a.state,filedAt:a.filedAt,bankReference:a.bankReferenceSummary?JSON.parse(a.bankReferenceSummary):null,bankVerified:false},required:docs.map(x=>({documentType:x.kind,ambiguous:x.ambiguous,document:x.doc?{id:x.doc.id,decision:x.doc.decision,byteLength:x.doc.byteLength,filedAt:x.doc.filedAt,reason:x.doc.reason,privateFileRoute:'/api/buyer/seller-application/documents/'+x.doc.id+'/file'}:null})),reviewRevision:revision,approvalBlockers:blockers,externalIssuerChecked:false}}
 let pos:null|{id:string;date:Date}=null;if(after){try{if(!/^[\w-]{1,900}$/.test(after))throw Error();const p=JSON.parse(Buffer.from(after,'base64url').toString());if(p.length!==4||p[0]!==1||p[1]!==state||typeof p[2]!=='string'||!p[2]||new Date(p[3]).toISOString()!==p[3])throw Error();pos={id:p[2],date:new Date(p[3])}}catch{throw err(400,'INVALID_REVIEW_POSITION')}}
 const rs=await tx.buyerSellerApplications.findMany({where:{state,...pos?{OR:[{filedAt:{lt:pos.date}},{filedAt:pos.date,id:{lt:pos.id}}]}:{}},select:{id:true,companyName:true,state:true,filedAt:true},orderBy:[{filedAt:'desc'},{id:'desc'}],take:limit+1}),rows=rs.slice(0,limit),end=rows.at(-1);return {rows,totalMatching:await tx.buyerSellerApplications.count({where:{state}}),next:rs.length>limit&&end?Buffer.from(JSON.stringify([1,state,end.id,end.filedAt.toISOString()])).toString('base64url'):null}
 })
}
const k=(actor:string,key:string)=>'seller-operator-receipt-'+H([1,actor,key]),act='explicit_seller_application_review'
export async function reviewOriginal(actor:string,key:string,tx:Tx=db){const a=await tx.auditLogs.findFirst({where:{id:k(actor,key),actorId:actor,action:act},select:{metadata:true}});if(!a)throw err(404,'REVIEW_ORIGINAL_NOT_FOUND');return JSON.parse(a.metadata??'null')}
const idx=z.string().min(1).max(190),schema=z.object({applicationId:idx,reviewRevision:z.string().regex(/^[a-f0-9]{64}$/),operation:z.enum(['accept_document','reject_document','approve_application','reject_application']),documentId:idx.nullable(),reason:z.string().trim().min(3).max(500).nullable(),confirmReviewedPrivateEvidence:z.literal(true),confirmPublicRoleChange:z.boolean()}).strict()
export async function operatorReview(actor:string,key:string,raw:unknown){
 const s=schema.safeParse(raw);if(!s.success)throw err(422,'EXACT_OPERATOR_REVIEW_REQUIRED');const p=s.data,isDoc=p.operation.endsWith('_document'),approve=p.operation==='approve_application',reject=p.operation.startsWith('reject')
 if(isDoc!==!!p.documentId||reject!==!!p.reason||approve!==p.confirmPublicRoleChange)throw err(422,'EXACT_OPERATOR_REVIEW_REQUIRED')
 const unlock=await acquireCheckoutKey(actor,key)
 try{const result=await checkoutTransaction(true,async tx=>{
 const repeat=await tx.auditLogs.findFirst({where:{id:k(actor,key),actorId:actor,action:act}});if(repeat)throw err(409,'READ_REVIEW_ORIGINAL')
 const staff=await tx.users.findUnique({where:{id:actor},select:{userType:true,accountStatus:true}});if(staff?.userType!=='admin'||staff.accountStatus!=='active')throw err(403,'OPERATOR_REQUIRED')
 const f=await facts(tx,p.applicationId),a=f.a;if(actor===a.ownerId||a.state!=='awaiting_marketplace_review'||p.reviewRevision!==f.revision)throw err(409,'APPLICATION_REVIEW_CHANGED')
 const now=new Date();let supplierId:string|null=null
 if(isDoc){const r=f.docs.find(d=>d.doc?.id===p.documentId)?.doc;if(!r||r.decision!=='pending')throw err(409,'EXACT_CURRENT_DOCUMENT_REQUIRED');if(!await readKyc(r.privateRef))throw err(409,'CURRENT_PRIVATE_FILE_UNAVAILABLE');await tx.buyerSellerApplicationDocuments.update({where:{id:r.id},data:{decision:reject?'rejected':'accepted',reviewedBy:actor,reviewedAt:now,reason:p.reason}});await tx.buyerSellerApplications.update({where:{id:a.id},data:{reviewRevision:{increment:1}}})}
 else {if(approve){if(f.blockers.length)throw err(409,'APPROVAL_EVIDENCE_INCOMPLETE');for(const x of f.docs)if(!x.doc||!await readKyc(x.doc.privateRef))throw err(409,'CURRENT_PRIVATE_FILE_UNAVAILABLE')
  const u=await tx.users.updateMany({where:{id:a.ownerId,userType:'buyer',accountStatus:'active',phone:a.contactPhone,isPhoneVerified:true},data:{userType:'supplier'}});if(u.count!==1)throw err(409,'ACCOUNT_CHANGED')
  // Existing buyer identity/purchases are kept. Never transcribe, verify or guess bank/NID/tax numbers from a photo.
  const profile=await tx.supplierProfiles.create({data:{userId:a.ownerId,companyName:a.companyName,nidNumber:'',nidFrontImageUrl:'',nidBackImageUrl:'',tradeLicenseNumber:'',tradeLicenseImageUrl:'',tinNumber:'',bankAccountName:'',bankAccountNumber:'',bankName:'',branch:'',verificationStatus:'approved',verifiedAt:now,verifiedBy:actor}});supplierId=profile.id
  for(const x of f.docs){const d=x.doc!;await tx.sellerVerificationDocuments.create({data:{supplierId:profile.id,documentType:x.kind,fileName:'Private marketplace evidence',fileSize:String(d.byteLength),fileUrl:d.privateRef,status:'verified',uploadedAt:d.filedAt,reviewedAt:d.reviewedAt}})}
 }
 await tx.buyerSellerApplications.update({where:{id:a.id},data:{state:approve?'approved':'rejected',decisionAt:now,decisionBy:actor,decisionReason:p.reason,reviewRevision:{increment:1}}})}
 const r={applicationId:a.id,operatorId:actor,documentId:p.documentId,operation:p.operation,recordedAt:now.toISOString(),ownerId:a.ownerId,supplierProfileId:supplierId,accountPromoted:approve,issuerVerified:false,bankVerified:false,settlementAuthorized:false};await tx.auditLogs.create({data:{id:k(actor,key),actorId:actor,entityType:'seller_application',entityId:a.id,action:act,metadata:JSON.stringify(r),createdAt:now}});return r
 });if(approve)invalidateKycCaches();return result}finally{unlock()}
}
