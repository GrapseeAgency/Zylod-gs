import sharp from 'sharp'
import {Prisma,type taxCertificateFilings} from '@prisma/client'
import {z} from 'zod'
import {db} from './db'
import {TaxProblem,type Actor,taxBasis} from './tax-reference-register'
import {checkPrivateKycStorage,saveFiledTaxKyc,revokeApproval,invalidateKycCaches} from './kyc-private'
type Tx=Prisma.TransactionClient
const max=5*1024*1024,types=['image/jpeg','image/png','image/webp'],shape=z.object({ownerId:z.string().min(1).max(180),supplierProfileId:z.string().min(1).max(180),expected:z.object({revision:z.number().int().min(0),masked:z.string().max(30).nullable(),verificationStatus:z.string().min(1).max(100),reviewSnapshot:z.string().regex(/^[0-9a-f]{64}$/)}).strict(),documentType:z.literal('tin_certificate'),acceptPrivateMarketplaceReview:z.literal(true),preservePreviousEvidence:z.literal(true)}).strict()
const select={id:true,tinNumber:true,taxReferenceRevision:true,verificationStatus:true} as const
const cf={privateMarketplaceEvidence:true,previousEvidencePreserved:true,issuerVerified:false,automaticApproval:false,documentDownloadAvailable:false}
const receipt=(r:taxCertificateFilings)=>({id:r.id,ownerId:r.userId,supplierProfileId:r.supplierProfileId,documentId:r.documentId,documentType:'tin_certificate',statusAtFiling:'pending',source:'owner_private_tax_certificate_filing',previousLatestCount:r.previousLatestCount,referenceRevision:r.previousReferenceRevision,verificationBefore:r.verificationBefore,verificationAfter:r.verificationAfter,mimeType:r.mimeType,byteLength:r.byteLength,filedAt:r.filedAt.toISOString(),effects:cf})
const where=(userId:string,requestKey:string)=>({userId_requestKey:{userId,requestKey}})
export async function certificateView(a:Actor){
 const storage=await checkPrivateKycStorage(),register=await db.$transaction(async tx=>{
  const p=a.role==='supplier'?await tx.supplierProfiles.findUnique({where:{userId:a.id},select}):null
  return {supplierProfileId:p?.id??null,expected:p?await taxBasis(tx,a,p):null}
 })
 return {ownerId:a.id,...register,available:!!register.supplierProfileId&&storage==='accessible',source:'tax_certificate_submission',acceptedMimeTypes:types,maxBytes:max,effects:cf}}
export async function originalCertificate(a:Actor,k:string){const r=await db.taxCertificateFilings.findUnique({where:where(a.id,k)});if(!r)throw new TaxProblem(404,'TAX_CERTIFICATE_ORIGINAL_NOT_FOUND');return receipt(r)}
async function read(r:Request){
 const type=r.headers.get('content-type')??'',len=r.headers.get('content-length');if(!/^multipart\/form-data\s*;/i.test(type))throw new TaxProblem(415,'TAX_CERTIFICATE_MULTIPART_REQUIRED')
 if(len!==null&&(!/^\d+$/.test(len)||Number(len)>max+64*1024))throw new TaxProblem(413,'TAX_CERTIFICATE_TOO_LARGE')
 const reader=r.body?.getReader();if(!reader)throw new TaxProblem(422,'TAX_CERTIFICATE_REVIEW_REQUIRED');const chunks:Buffer[]=[];let n=0
 try{for(;;){const p=await reader.read();if(p.done)break;n+=p.value.length;if(n>max+64*1024){await reader.cancel();throw new TaxProblem(413,'TAX_CERTIFICATE_TOO_LARGE')}chunks.push(Buffer.from(p.value))}}finally{reader.releaseLock()}
 const data=await new Response(new Uint8Array(Buffer.concat(chunks,n)),{headers:{'Content-Type':type}}).formData().catch(()=>null)
 if(!data||data.getAll('review').length!==1||data.getAll('file').length!==1||[...data.keys()].length!==2)throw new TaxProblem(422,'TAX_CERTIFICATE_REVIEW_REQUIRED')
 const raw=data.get('review'),f=data.get('file');if(typeof raw!=='string'||raw.length>4000||!f||typeof f==='string')throw new TaxProblem(422,'TAX_CERTIFICATE_REVIEW_REQUIRED')
 let j:unknown;try{j=JSON.parse(raw)}catch{throw new TaxProblem(422,'TAX_CERTIFICATE_REVIEW_REQUIRED')};const c=shape.safeParse(j);if(!c.success)throw new TaxProblem(422,'TAX_CERTIFICATE_REVIEW_REQUIRED');if(!f.size||f.size>max)throw new TaxProblem(413,'TAX_CERTIFICATE_TOO_LARGE');if(!types.includes(f.type))throw new TaxProblem(415,'TAX_CERTIFICATE_IMAGE_REQUIRED')
 const bytes=Buffer.from(await f.arrayBuffer())
 try{const img=sharp(bytes,{limitInputPixels:24_000_000,failOn:'error'}),m=await img.metadata();if(!m.width||!m.height||m.width*m.height>24_000_000||(m.pages??1)!==1||f.type!=='image/'+m.format)throw Error();await img.stats()}catch{throw new TaxProblem(422,'TAX_CERTIFICATE_IMAGE_UNREADABLE')}
 return {c:c.data,bytes,mime:f.type}
}
export async function fileCertificate(a:Actor,k:string,r:Request){if(a.role!=='supplier')throw new TaxProblem(403,'TAX_SUPPLIER_REQUIRED')
 // Resolve committed keys before receiving or decoding replacement bytes.
 if(await db.taxCertificateFilings.findUnique({where:where(a.id,k),select:{id:true}}))throw new TaxProblem(409,'TAX_CERTIFICATE_READ_ORIGINAL');if(await checkPrivateKycStorage()!=='accessible')throw new TaxProblem(503,'TAX_CERTIFICATE_STORAGE_UNAVAILABLE')
 const {c,mime,bytes}=await read(r);if(a.id!==c.ownerId)throw new TaxProblem(409,'ACCOUNT_CHANGED')
 try{const result=await db.$transaction(async tx=>{
   // Acquire the database writer before touching the private file. This also serializes
   // separate server processes and the legacy first-file compatibility path.
   // A no-op SQL assignment does not invent a record or advance a revision.
   await tx.$executeRaw`UPDATE supplierProfiles SET taxReferenceRevision=taxReferenceRevision WHERE id=${c.supplierProfileId} AND userId=${a.id}`
   if(await tx.taxCertificateFilings.findUnique({where:where(a.id,k),select:{id:true}}))throw new TaxProblem(409,'TAX_CERTIFICATE_READ_ORIGINAL')
   const p=await tx.supplierProfiles.findUnique({where:{userId:a.id},select});if(!p||p.id!==c.supplierProfileId)throw new TaxProblem(409,'TAX_PROFILE_CHANGED');const b=await taxBasis(tx,a,p),e=c.expected
   if(b.masked!==e.masked||b.revision!==e.revision||b.verificationStatus!==e.verificationStatus||b.reviewSnapshot!==e.reviewSnapshot)throw new TaxProblem(409,'REVIEWED_TAX_CONTEXT_CHANGED')
   const filter={supplierId:p.id,documentType:'tin_certificate'},latest=await tx.sellerVerificationDocuments.findFirst({where:filter,orderBy:{uploadedAt:'desc'},select:{uploadedAt:true}}),at=new Date()
   if(latest&&latest.uploadedAt.getTime()>=at.getTime())throw new TaxProblem(409,'TAX_CERTIFICATE_CLOCK_REVIEW');const previous=latest?await tx.sellerVerificationDocuments.count({where:{...filter,uploadedAt:latest.uploadedAt}}):0
   const ref=await saveFiledTaxKyc(a.id,k,bytes,mime);await revokeApproval(tx,p.id)
   const doc=await tx.sellerVerificationDocuments.create({data:{...filter,uploadedAt:at,status:'pending',fileName:'Tax certificate',fileSize:String(bytes.length),fileUrl:ref},select:{id:true}})
   const after=await tx.supplierProfiles.findUniqueOrThrow({where:{id:p.id},select:{verificationStatus:true}})
   const f=await tx.taxCertificateFilings.create({data:{userId:a.id,supplierProfileId:p.id,requestKey:k,documentId:doc.id,previousLatestCount:previous,previousReferenceRevision:b.revision,verificationBefore:p.verificationStatus,verificationAfter:after.verificationStatus,mimeType:mime,byteLength:bytes.length,filedAt:at}})
   await tx.auditLogs.create({data:{actorId:a.id,action:'verification_document_uploaded',entityType:'sellerVerificationDocuments',entityId:doc.id,metadata:JSON.stringify({supplierId:p.id,documentType:'tin_certificate',sizeBytes:bytes.length,previousEvidencePreserved:true})}})
   return f
  },{maxWait:10000,timeout:30000});invalidateKycCaches();return receipt(result)
 }catch(e){if(e instanceof Error&&e.message==='TAX_ORIGINAL_FILE_DIFFERS')throw new TaxProblem(409,'TAX_CERTIFICATE_FILE_ALREADY_STAGED');if(e instanceof TaxProblem)throw e
   if(await db.taxCertificateFilings.findUnique({where:where(a.id,k),select:{id:true}}))throw new TaxProblem(409,'TAX_CERTIFICATE_READ_ORIGINAL');throw e}
}
