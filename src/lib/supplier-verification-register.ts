import sharp from 'sharp'
import {createHash} from 'node:crypto'
import {Prisma} from '@prisma/client'
import {db} from './db'
import {checkPrivateKycStorage,REQUIRED_KYC,reviewDocumentUrl,saveFiledSellerKyc,revokeApproval,invalidateKycCaches} from './kyc-private'
import {latestDocument} from './profile-verification-evidence'
import {acquireCheckoutKey,checkoutTransaction} from './checkout-write'
type Tx=Prisma.TransactionClient
export class EvidenceIssue extends Error{constructor(readonly status:number,readonly code:string){super(code)}}
const E=(s:number,c:string)=>new EvidenceIssue(s,c),H=(x:unknown)=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
const kinds=[...REQUIRED_KYC,'nid_back','utility_bill'],valid=(s:unknown):s is string=>typeof s==='string'&&!!s&&s.length<=190
const doc={id:true,documentType:true,status:true,uploadedAt:true,reviewedAt:true,rejectionReason:true,fileSize:true,fileUrl:true} as const
type Doc=Prisma.sellerVerificationDocumentsGetPayload<{select:typeof doc}>
const proj=(r:Doc)=>({id:r.id,documentType:r.documentType,status:r.status,uploadedAt:r.uploadedAt,reviewedAt:r.reviewedAt,rejectionReason:r.rejectionReason,byteLength:r.fileSize&&/^\d{1,12}$/.test(r.fileSize)?Number(r.fileSize):null,privateFileRoute:reviewDocumentUrl(r.id,r.fileUrl),marketplaceEvidence:true,issuerVerified:false})
const profile={id:true,companyName:true,verificationStatus:true,verifiedAt:true} as const
async function own(tx:Tx,owner:string){const p=await tx.supplierProfiles.findUnique({where:{userId:owner},select:profile});if(!p)throw E(403,'SUPPLIER_PROFILE_REQUIRED');return p}
async function basis(tx:Tx,owner:string,p:Prisma.supplierProfilesGetPayload<{select:typeof profile}>,kind:string){
 const rows=await tx.sellerVerificationDocuments.findMany({where:{supplierId:p.id,documentType:kind},select:doc,orderBy:[{uploadedAt:'desc'},{id:'desc'}],take:2})
 const result=latestDocument(rows,kind),r=result.row,record=rows.find(d=>d.id===r?.id),reviewKey=H([1,owner,p.id,p.verificationStatus,p.verifiedAt,kind,rows.map(d=>[d.id,d.status,d.uploadedAt,d.reviewedAt,d.fileUrl])])
 return {ownerId:owner,supplierProfileId:p.id,documentType:kind,currentEvidence:result.kind,latest:record?proj(record):null,reviewKey,previousStatus:p.verificationStatus,willReopenMarketplaceReview:p.verificationStatus==='approved',previousEvidenceRetained:true,issuerVerified:false}
}
function parseCursor(raw:string|null,o:string,t:string){if(raw===null)return null;try{if(!/^[\w-]{1,1200}$/.test(raw))throw Error();const a=JSON.parse(Buffer.from(raw,'base64url').toString('utf8'));if(!Array.isArray(a)||a.length!==5||a[0]!==1||a[1]!==o||a[2]!==t||!valid(a[3])||new Date(a[4]).toISOString()!==a[4])throw Error();return {id:a[3],at:new Date(a[4])}}catch{throw E(400,'INVALID_EVIDENCE_POSITION')}}
const max=5*1024*1024,mimes=['image/jpeg','image/png','image/webp']
export async function verificationRegister(owner:string,q:URLSearchParams){
 const type=q.get('type'),id=q.get('id'),limit=Number(q.get('limit')??20)
 if([...q.keys()].some(k=>!['type','id','limit','after'].includes(k)||q.getAll(k).length!==1)||type!==null&&!kinds.includes(type)||id!==null&&(!valid(id)||q.has('limit')||q.has('after'))||!Number.isSafeInteger(limit)||limit<1||limit>50)throw E(400,'INVALID_EVIDENCE_QUERY')
 const pos=parseCursor(q.get('after'),owner,type??'all'),storage=await checkPrivateKycStorage()
 return db.$transaction(async tx=>{const p=await own(tx,owner),select=type?[type]:[...REQUIRED_KYC],reviews=await Promise.all(select.map(t=>basis(tx,owner,p,t)))
  const filter={supplierId:p.id,...(type?{documentType:type}:{})},[total,found]=await Promise.all([tx.sellerVerificationDocuments.count({where:filter}),tx.sellerVerificationDocuments.findMany({where:{...filter,...(id?{id}:{}),...(pos?{OR:[{uploadedAt:{lt:pos.at}},{uploadedAt:pos.at,id:{lt:pos.id}}]}:{})},select:doc,orderBy:[{uploadedAt:'desc'},{id:'desc'}],take:id?1:limit+1})])
  if(id&&!found.length)throw E(404,'VERIFICATION_DOCUMENT_NOT_FOUND');const page=found.slice(0,limit),end=page.at(-1)
  return {ownerId:owner,supplierProfileId:p.id,companyName:p.companyName,verificationStatus:p.verificationStatus,approvedAt:p.verificationStatus==='approved'?p.verifiedAt:null,issuedBadge:p.verificationStatus==='approved'?'marketplace_approved':null,issuerVerified:false,badgeTier:null,expiry:null,requiredTypes:[...REQUIRED_KYC],optionalTypes:kinds.filter(t=>!(REQUIRED_KYC as readonly string[]).includes(t)),maximumBytes:max,acceptedMimeTypes:mimes,privateStorageAvailable:storage==='accessible',reviews,totalMatching:total,rows:page.map(proj),next:found.length>limit&&end?Buffer.from(JSON.stringify([1,owner,type??'all',end.id,end.uploadedAt.toISOString()])).toString('base64url'):null}
 })
}
const action='reviewed_supplier_document_filed',entityType='supplier_document_filing',receiptId=(owner:string,key:string)=>'seller-doc-filing-'+H([1,owner,key])
export async function originalDocument(owner:string,key:string,tx:Tx=db){
 const a=await tx.auditLogs.findFirst({where:{id:receiptId(owner,key),actorId:owner,action,entityType},select:{metadata:true}});if(!a)throw E(404,'SUPPLIER_DOCUMENT_ORIGINAL_NOT_FOUND');const r=JSON.parse(a.metadata??'null');if(!r||r.ownerId!==owner)throw E(503,'SUPPLIER_DOCUMENT_ORIGINAL_UNCONFIRMED');return r
}
async function body(req:Request){
 const ct=req.headers.get('Content-Type')??'',len=req.headers.get('Content-Length');if(!/^multipart\/form-data\s*;/i.test(ct))throw E(415,'PRIVATE_DOCUMENT_MULTIPART_REQUIRED')
 if(len!==null&&(!/^\d+$/.test(len)||Number(len)>max+65536))throw E(413,'PRIVATE_DOCUMENT_TOO_LARGE')
 const reader=req.body?.getReader();if(!reader)throw E(422,'PRIVATE_DOCUMENT_REVIEW_REQUIRED');const parts:Buffer[]=[];let n=0
 try{for(;;){const chunk=await reader.read();if(chunk.done)break;n+=chunk.value.length;if(n>max+65536){await reader.cancel();throw E(413,'PRIVATE_DOCUMENT_TOO_LARGE')}parts.push(Buffer.from(chunk.value))}}finally{reader.releaseLock()}
 const form=await new Response(new Uint8Array(Buffer.concat(parts,n)),{headers:{'Content-Type':ct}}).formData().catch(()=>null)
 if(!form||[...form.keys()].sort().join(',')!=='file,review')throw E(422,'PRIVATE_DOCUMENT_REVIEW_REQUIRED');const raw=form.get('review'),f=form.get('file');if(typeof raw!=='string'||raw.length>1800||!f||typeof f==='string'||!f.size)throw E(422,'PRIVATE_DOCUMENT_REVIEW_REQUIRED')
 const r=JSON.parse(raw) as Record<string,unknown>
 if(!r||Object.keys(r).sort().join(',')!=='acceptPrivateMarketplaceReview,documentType,ownerId,preservePreviousEvidence,reviewKey,supplierProfileId'||!valid(r.ownerId)||!valid(r.supplierProfileId)||typeof r.documentType!=='string'||!kinds.includes(r.documentType)||r.acceptPrivateMarketplaceReview!==true||r.preservePreviousEvidence!==true||typeof r.reviewKey!=='string'||!(/^[a-f0-9]{64}$/).test(r.reviewKey))throw E(422,'PRIVATE_DOCUMENT_REVIEW_REQUIRED')
 if(f.size>max)throw E(413,'PRIVATE_DOCUMENT_TOO_LARGE');if(!mimes.includes(f.type))throw E(415,'PRIVATE_DOCUMENT_IMAGE_REQUIRED');const input=Buffer.from(await f.arrayBuffer());try{const img=sharp(input,{limitInputPixels:24000000,failOn:'error'}),m=await img.metadata();if(!m.width||!m.height||m.width*m.height>24000000||(m.pages??1)!==1||f.type!=='image/'+m.format)throw Error();await img.stats()}catch{throw E(422,'PRIVATE_DOCUMENT_IMAGE_UNREADABLE')}
 return {owner:r.ownerId,profileId:r.supplierProfileId,type:r.documentType,reviewKey:r.reviewKey,bytes:input,mime:f.type}
}
export async function fileDocument(owner:string,key:string,req:Request){
 // A committed key is reconciled with a read, never by decoding another file.
 if(await db.auditLogs.findFirst({where:{id:receiptId(owner,key),actorId:owner,action},select:{id:true}}))throw E(409,'READ_ORIGINAL_SUPPLIER_DOCUMENT')
 if(await checkPrivateKycStorage()!=='accessible')throw E(503,'PRIVATE_REVIEW_STORAGE_UNAVAILABLE')
 let b:Awaited<ReturnType<typeof body>>;try{b=await body(req)}catch(e){if(e instanceof EvidenceIssue)throw e;throw E(422,'PRIVATE_DOCUMENT_REVIEW_REQUIRED')}
 if(b.owner!==owner)throw E(409,'ACCOUNT_CHANGED')
 const unlock=await acquireCheckoutKey(owner,key)
 try{const out=await checkoutTransaction(true,async tx=>{
  if(await tx.auditLogs.findFirst({where:{id:receiptId(owner,key),actorId:owner,action},select:{id:true}}))throw E(409,'READ_ORIGINAL_SUPPLIER_DOCUMENT')
  const p=await own(tx,owner);if(p.id!==b.profileId)throw E(409,'SUPPLIER_PROFILE_CHANGED');const v=await basis(tx,owner,p,b.type);if(v.reviewKey!==b.reviewKey)throw E(409,'SUPPLIER_EVIDENCE_REVIEW_CHANGED')
  const latest=await tx.sellerVerificationDocuments.findFirst({where:{supplierId:p.id,documentType:b.type},select:{uploadedAt:true},orderBy:{uploadedAt:'desc'}}),now=new Date();if(latest&&latest.uploadedAt>=now)throw E(409,'RECORDED_DOCUMENT_TIME_REQUIRES_REVIEW')
  const ref=await saveFiledSellerKyc(owner,key,b.bytes,b.mime);await revokeApproval(tx,p.id);const d=await tx.sellerVerificationDocuments.create({data:{supplierId:p.id,status:'pending',documentType:b.type,fileName:'Private marketplace evidence',fileSize:String(b.bytes.length),fileUrl:ref,uploadedAt:now}})
  const after=await tx.supplierProfiles.findUniqueOrThrow({where:{id:p.id},select:{verificationStatus:true}}),r={ownerId:owner,supplierProfileId:p.id,documentId:d.id,documentType:b.type,statusAtFiling:'pending',verificationBefore:p.verificationStatus,verificationAfter:after.verificationStatus,byteLength:b.bytes.length,mimeType:b.mime,filedAt:now.toISOString(),previousEvidenceRetained:true,issuerVerified:false,publiclyPublished:false}
  await tx.auditLogs.create({data:{id:receiptId(owner,key),actorId:owner,action,entityType,entityId:d.id,metadata:JSON.stringify(r),createdAt:now}});return r
 });invalidateKycCaches();return out
 }catch(e){if(e instanceof EvidenceIssue)throw e;if((e as Error).message==='TAX_ORIGINAL_FILE_DIFFERS')throw E(409,'ORIGINAL_DOCUMENT_BYTES_DIFFER');if(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002')throw E(409,'READ_ORIGINAL_SUPPLIER_DOCUMENT');throw e}finally{unlock()}
}
