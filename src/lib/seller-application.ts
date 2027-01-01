import {Prisma} from '@prisma/client'
import {createHash} from 'node:crypto'
import sharp from 'sharp'
import {z} from 'zod'
import {db} from './db'
import {policyRevision} from './registration-consent'
import {checkPrivateKycStorage,readKyc,REQUIRED_KYC,saveKyc,removeKyc} from './kyc-private'
import {bankReference} from './saved-bank-reference'
import {acquireCheckoutKey,checkoutTransaction} from './checkout-write'
export class ApplicationIssue extends Error{constructor(readonly status:number,readonly code:string){super(code)}}
type Tx=Prisma.TransactionClient
const issue=(s:number,c:string)=>new ApplicationIssue(s,c),H=(x:unknown)=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const allowed=['manufacturer','wholesaler','distributor','other'] as const,policyKinds=['terms_of_service','privacy_policy','wholesale_terms'] as const,mimes=['image/jpeg','image/png','image/webp'] as const
const field=(n:number)=>z.string().trim().min(1).max(n).refine(v=>!/[\x00-\x1f\x7f]/.test(v))
const checksum=z.string().regex(/^[a-f0-9]{64}$/),intent=z.object({ownerId:field(190),companyName:field(160),ownerName:field(120),businessType:z.enum(allowed),district:field(100),area:field(200),bankReferenceId:field(190).nullable(),uiLanguage:z.enum(['bn-BD','en']),documentType:z.enum(REQUIRED_KYC),documentMime:z.enum(mimes),documentBytes:z.number().int().min(1).max(5*1024*1024),documentDigest:checksum}).strict()
export type Intent=z.infer<typeof intent>
const docSelect={id:true,documentType:true,byteLength:true,mimeType:true,filedAt:true,decision:true,reviewedAt:true,reason:true} as const
const regSelect={id:true,ownerId:true,companyName:true,ownerName:true,businessType:true,district:true,area:true,bankReferenceId:true,bankReferenceSummary:true,contactPhone:true,state:true,filedAt:true,termsRevision:true,privacyRevision:true,wholesaleRevision:true,uiLanguage:true,reviewRevision:true,decisionAt:true,decisionReason:true} as const
function appView(r:Prisma.buyerSellerApplicationsGetPayload<{select:typeof regSelect}>){return {...r,bankReferenceSummary:r.bankReferenceSummary?JSON.parse(r.bankReferenceSummary):null,roleGranted:r.state==='approved',bankVerified:false}}
const fileRoute=(id:string)=>'/api/buyer/seller-application/documents/'+encodeURIComponent(id)+'/file'
async function own(tx:Tx,owner:string){const a=await tx.users.findUnique({where:{id:owner},select:{id:true,userType:true,accountStatus:true,phone:true,isPhoneVerified:true}});if(!a||a.accountStatus!=='active')throw issue(403,'ACTIVE_ACCOUNT_REQUIRED');if(a.userType!=='buyer'&&a.userType!=='supplier')throw issue(403,'APPLICANT_ACCOUNT_REQUIRED');return a}
async function policies(tx:Tx){const rows=await tx.legalDocuments.findMany({where:{isActive:true,effectiveDate:{lte:new Date()},docType:{in:[...policyKinds]}}});return policyKinds.map(k=>{const p=rows.find(r=>r.docType===k);if(!p||!p.contentEn.trim()&&!p.contentBn?.trim())return {kind:k,available:false as const};const rev=policyRevision(p);return {kind:k,available:true as const,id:p.id,version:p.version,titleEn:p.titleEn,titleBn:p.titleBn,contentEn:p.contentEn,contentBn:p.contentBn,revisionId:rev.revisionId,snapshot:rev.snapshot}})}
export async function readApplication(owner:string,params:URLSearchParams=new URLSearchParams()){
 const limit=Number(params.get('limit')??20),item=params.get('documentId'),raw=params.get('after')
 if([...params.keys()].some(k=>!['limit','documentId','after'].includes(k)||params.getAll(k).length!==1)||!Number.isSafeInteger(limit)||limit<1||limit>50||item!==null&&(!item||item.length>190||params.size!==1))throw issue(400,'INVALID_DOCUMENT_QUERY')
 let pos:null|{id:string;at:Date}=null;if(raw!==null){try{if(!/^[a-zA-Z0-9_-]{1,900}$/.test(raw))throw Error();const f=JSON.parse(Buffer.from(raw,'base64url').toString());if(f.length!==4||f[0]!==1||f[1]!==owner||typeof f[2]!=='string'||!f[2]||new Date(f[3]).toISOString()!==f[3])throw Error();pos={id:f[2],at:new Date(f[3])}}catch{throw issue(400,'INVALID_APPLICATION_DOCUMENT_POSITION')}}
 const store=await checkPrivateKycStorage();return db.$transaction(async tx=>{const a=await own(tx,owner),app=await tx.buyerSellerApplications.findUnique({where:{ownerId:owner},select:regSelect});if(a.userType==='supplier'&&!app)throw issue(409,'ALREADY_SUPPLIER')
 const docs=app?await tx.buyerSellerApplicationDocuments.findMany({where:{applicationId:app.id,...item?{id:item}:{},...pos?{OR:[{filedAt:{lt:pos.at}},{filedAt:pos.at,id:{lt:pos.id}}]}:{}},select:docSelect,orderBy:[{filedAt:'desc'},{id:'desc'}],take:item?1:limit+1}):[],ps=await policies(tx)
 if(item&&!docs.length)throw issue(404,'PRIVATE_DOCUMENT_NOT_FOUND');const cut=docs.slice(0,limit),end=cut.at(-1)
 return {ownerId:owner,accountRole:a.userType,verifiedPhone:a.isPhoneVerified&&a.phone?a.phone:null,requiredEvidence:[...REQUIRED_KYC],businessTypes:allowed,privateStorageAvailable:store==='accessible',maximumBytesPerImage:5*1024*1024,acceptedMimeTypes:mimes,marketplaceApprovalRequired:true,bankVerificationAvailable:false,policies:ps.map(v=>v.available?{kind:v.kind,available:true,id:v.id,version:v.version,titleEn:v.titleEn,titleBn:v.titleBn,contentEn:v.contentEn,contentBn:v.contentBn,revisionId:v.revisionId}:v),application:app?appView(app):null,documents:cut.map(d=>({...d,privateFileRoute:fileRoute(d.id)})),moreDocumentHistory:docs.length>limit,next:docs.length>limit&&end?Buffer.from(JSON.stringify([1,owner,end.id,end.filedAt.toISOString()])).toString('base64url'):null}
 })
}
async function snapshot(tx:Tx,owner:string,value:unknown){
 const probe=intent.safeParse(value);if(!probe.success)throw issue(422,'CHECK_APPLICATION_FIELDS');const draft=probe.data;if(draft.ownerId!==owner)throw issue(409,'APPLICANT_CHANGED')
 const a=await own(tx,owner);if(a.userType!=='buyer')throw issue(409,'ALREADY_SUPPLIER');if(!a.phone||!a.isPhoneVerified)throw issue(409,'VERIFIED_MOBILE_REQUIRED')
 if(await tx.supplierProfiles.findUnique({where:{userId:owner},select:{id:true}}))throw issue(409,'EXISTING_SUPPLIER_PROFILE_REQUIRES_REVIEW')
 const app=await tx.buyerSellerApplications.findUnique({where:{ownerId:owner},select:regSelect});if(app?.state==='approved'||app?.state==='rejected')throw issue(409,'APPLICATION_CLOSED')
 if(!app&&draft.documentType!=='trade_license')throw issue(422,'TRADE_LICENSE_REQUIRED_FIRST')
 const bank=draft.bankReferenceId?await tx.paymentMethods.findFirst({where:{userId:owner,type:'bank',id:draft.bankReferenceId}}):null;if(draft.bankReferenceId&&!bank)throw issue(409,'BANK_REFERENCE_CHANGED')
 const bankView=bank?bankReference(bank):null,safeBank=bankView?{id:bankView.id,bankName:bankView.bankName,last4:bankView.last4,verified:false,settlementAuthorized:false}:null
 const ps=await policies(tx);if(ps.some(p=>!p.available))throw issue(503,'SELLER_POLICIES_UNAVAILABLE')
 const docs=app?await tx.buyerSellerApplicationDocuments.findMany({where:{applicationId:app.id,documentType:draft.documentType},orderBy:[{filedAt:'desc'},{id:'desc'}],take:2,select:docSelect}):[]
 const materialChange=Boolean(app&&(app.companyName!==draft.companyName||app.ownerName!==draft.ownerName||app.contactPhone!==a.phone||app.businessType!==draft.businessType||app.district!==draft.district||app.area!==draft.area||app.bankReferenceId!==draft.bankReferenceId||app.bankReferenceSummary!==(safeBank?JSON.stringify(safeBank):null)))
 const reviewKey=H([1,draft,a.phone,app?.id,app?.reviewRevision,app?.state,docs,bank&&[bank.id,bank.accountNumber,bank.label,bank.holderName],ps.map(p=>p.available?p.revisionId:null)])
 return {draft,app,ps,reviewKey,safeBank,materialChange,priorSlot:docs[0]?.filedAt??null,phone:a.phone,review:{ownerId:owner,action:app?'amend_application':'open_application',applicationId:app?.id??null,reviewKey,intent:draft,verifiedContact:a.phone,bankReference:safeBank,policyRevisions:ps.map(p=>p.available?{kind:p.kind,id:p.id,version:p.version,revisionId:p.revisionId}:null),afterApproval:{accountRole:'supplier',publicCompanyName:draft.companyName,publicIdentityDocuments:false,publicBankDetails:false},previousEvidenceRetained:true,priorAcceptedDocumentsWillReopen:materialChange,willGrantRole:false,publiclyListed:false,settlementAuthorized:false}}
}
export async function previewApplication(owner:string,value:unknown){if(await checkPrivateKycStorage()!=='accessible')throw issue(503,'PRIVATE_REVIEW_STORAGE_UNAVAILABLE');return db.$transaction(async tx=>(await snapshot(tx,owner,value)).review)}
const verified=z.object({intent,reviewKey:checksum,acceptPrivateMarketplaceReview:z.literal(true),acceptPublishedPolicies:z.literal(true),acceptSupplierRoleAndPublicCompanyAfterApproval:z.literal(true)}).strict()
const rid=(owner:string,key:string)=>'seller-application-filing-'+H([1,owner,key]),action='private_seller_application_filed'
export async function originalApplication(owner:string,key:string,tx:Tx=db){const r=await tx.auditLogs.findFirst({where:{id:rid(owner,key),actorId:owner,action},select:{metadata:true}});if(!r)throw issue(404,'APPLICATION_ORIGINAL_NOT_FOUND');const j=JSON.parse(r.metadata??'null');if(!j||j.ownerId!==owner)throw issue(503,'APPLICATION_ORIGINAL_UNCONFIRMED');return j}
async function multipart(req:Request){
 const ct=req.headers.get('content-type')??'',n=req.headers.get('content-length'),max=5*1024*1024+65536;if(!/^multipart\/form-data\s*;/i.test(ct))throw issue(415,'PRIVATE_REVIEW_MULTIPART_REQUIRED');if(n!==null&&(!/^\d+$/.test(n)||Number(n)>max))throw issue(413,'PRIVATE_IMAGE_TOO_LARGE')
 const reader=req.body?.getReader();if(!reader)throw issue(422,'PRIVATE_REVIEW_REQUIRED');let total=0;const arr:Buffer[]=[];try{for(;;){const x=await reader.read();if(x.done)break;total+=x.value.length;if(total>max){await reader.cancel();throw issue(413,'PRIVATE_IMAGE_TOO_LARGE')}arr.push(Buffer.from(x.value))}}finally{reader.releaseLock()}
 const form=await new Response(new Uint8Array(Buffer.concat(arr,total)),{headers:{'Content-Type':ct}}).formData().catch(()=>null);if(!form||[...form.keys()].sort().join(',')!=='file,review')throw issue(422,'PRIVATE_REVIEW_REQUIRED');const raw=form.get('review'),file=form.get('file');if(typeof raw!=='string'||raw.length>5500||!file||typeof file==='string')throw issue(422,'PRIVATE_REVIEW_REQUIRED')
 let j;try{j=verified.parse(JSON.parse(raw))}catch{throw issue(422,'PRIVATE_REVIEW_REQUIRED')}
 const b=Buffer.from(await file.arrayBuffer());if(b.length!==j.intent.documentBytes||file.type!==j.intent.documentMime||createHash('sha256').update(b).digest('hex')!==j.intent.documentDigest)throw issue(409,'REVIEWED_PRIVATE_FILE_CHANGED')
 try{const im=sharp(b,{limitInputPixels:24000000,failOn:'error'}),m=await im.metadata();if(!m.width||!m.height||(m.pages??1)!==1||file.type!=='image/'+m.format)throw Error();await im.stats()}catch{throw issue(422,'PRIVATE_IMAGE_UNREADABLE')}
 return {review:j,bytes:b}
}
export async function fileApplication(owner:string,key:string,req:Request){
 if(await db.auditLogs.findFirst({where:{id:rid(owner,key),actorId:owner,action}}))throw issue(409,'READ_APPLICATION_ORIGINAL')
 if(await checkPrivateKycStorage()!=='accessible')throw issue(503,'PRIVATE_REVIEW_STORAGE_UNAVAILABLE')
 const {review,bytes}=await multipart(req),unlock=await acquireCheckoutKey(owner,key)
 let ref:string|null=null
 try{const checked=await db.$transaction(tx=>snapshot(tx,owner,review.intent));if(checked.reviewKey!==review.reviewKey)throw issue(409,'APPLICATION_REVIEW_CHANGED')
  ref=await saveKyc(bytes,review.intent.documentMime)
  const stored=ref
  return await checkoutTransaction(true,async tx=>{
  if(await tx.auditLogs.findFirst({where:{id:rid(owner,key),actorId:owner,action}}))throw issue(409,'READ_APPLICATION_ORIGINAL')
  const sc=await snapshot(tx,owner,review.intent);if(sc.reviewKey!==review.reviewKey)throw issue(409,'APPLICATION_REVIEW_CHANGED');const d=sc.draft,now=new Date();if(sc.priorSlot&&+now<=+sc.priorSlot)throw issue(409,'DOCUMENT_TIMELINE_REQUIRES_REVIEW')
  if(sc.app&&sc.materialChange)await tx.buyerSellerApplicationDocuments.updateMany({where:{applicationId:sc.app.id,decision:'accepted'},data:{decision:'pending',reviewedBy:null,reviewedAt:null,reason:null}})
  for(const p of sc.ps){if(!p.available)throw issue(503,'SELLER_POLICIES_UNAVAILABLE');await tx.acknowledgedPolicyRevisions.upsert({where:{revisionId:p.revisionId},create:{revisionId:p.revisionId,snapshot:p.snapshot},update:{}})}
  const revisions=sc.ps.map(p=>p.available?p.revisionId:'');const fields={companyName:d.companyName,ownerName:d.ownerName,contactPhone:sc.phone,businessType:d.businessType,district:d.district,area:d.area,bankReferenceId:d.bankReferenceId,bankReferenceSummary:sc.safeBank?JSON.stringify(sc.safeBank):null,uiLanguage:d.uiLanguage,termsRevision:revisions[0],privacyRevision:revisions[1],wholesaleRevision:revisions[2],state:'awaiting_marketplace_review'}
  const app=sc.app?await tx.buyerSellerApplications.update({where:{id:sc.app.id},data:{...fields,reviewRevision:{increment:1}}}):await tx.buyerSellerApplications.create({data:{ownerId:owner,...fields,filedAt:now}})
  const row=await tx.buyerSellerApplicationDocuments.create({data:{applicationId:app.id,documentType:d.documentType,byteLength:d.documentBytes,mimeType:d.documentMime,privateRef:stored,filedAt:now}})
  const out={ownerId:owner,applicationId:app.id,documentId:row.id,documentType:d.documentType,byteLength:row.byteLength,action:sc.review.action,stateAtFiling:app.state,reopenedPriorAcceptedEvidence:sc.materialChange,consentedToSupplierRoleAndPublicCompanyAfterApproval:true,policyRevisions:sc.review.policyRevisions,filedAt:now.toISOString(),roleGranted:false,bankVerified:false,settlementAuthorized:false,publiclyListed:false,previousEvidenceRetained:true}
  await tx.auditLogs.create({data:{id:rid(owner,key),actorId:owner,action,entityType:'seller_application',entityId:app.id,metadata:JSON.stringify(out),createdAt:now}});return out
 })
 }catch(e){if(ref){const saved=await db.buyerSellerApplicationDocuments.findFirst({where:{privateRef:ref},select:{id:true}}).catch(()=>({id:'unresolved'}));if(!saved)await removeKyc(ref)}throw e}finally{unlock()}
}
export async function privateApplicationFile(actor:{id:string;userType:string},id:string){const d=await db.buyerSellerApplicationDocuments.findFirst({where:{id,...(actor.userType==='admin'?{}:{application:{ownerId:actor.id}})},select:{privateRef:true}});if(!d)throw issue(404,'PRIVATE_DOCUMENT_NOT_FOUND');const obj=await readKyc(d.privateRef);if(!obj)throw issue(404,'PRIVATE_DOCUMENT_UNAVAILABLE');return obj}
