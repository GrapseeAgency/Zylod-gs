import {Prisma,type taxReferenceFilings} from '@prisma/client'
import {createHash} from 'node:crypto'
import {z} from 'zod'
import {db} from './db'
import {checkoutTransaction,isCheckoutBusy} from './checkout-write'
import {updateSupplierIdentity} from './profile-identity'
import {invalidateKycCaches} from './kyc-private'
type Tx=Prisma.TransactionClient
export type Actor={id:string;role:'buyer'|'supplier'}
export class TaxProblem extends Error{constructor(readonly status:number,readonly code:string){super(code)}}
export const effects={ownerReportedOnly:true,issuerVerified:false,vatBinSupported:false,filingVerified:false,exemptionVerified:false,documentDownloadAvailable:false} as const
const mask=(raw:string|null)=>{const a=Array.from((raw??'').trim());if(!a.length)return null;if(a.length<=4)return '••••';const s=a.slice(-4).join('');return /^[a-zA-Z0-9০-৯]{4}$/u.test(s)?'••••'+s:'••••'}
const normal=(s:string)=>s.trim().replace(/[০-৯]/g,c=>String(c.charCodeAt(0)-0x9e6))
const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex')
const select={id:true,documentType:true,status:true,uploadedAt:true,reviewedAt:true} as const
type Doc=Prisma.sellerVerificationDocumentsGetPayload<{select:typeof select}>
const dto=(d:Doc,latest:Date|null)=>({id:d.id,type:'tin_certificate' as const,status:d.status,uploadedAt:d.uploadedAt.toISOString(),reviewedAt:d.reviewedAt?.toISOString()??null,isLatest:!!latest&&latest.getTime()===d.uploadedAt.getTime()})
const shape=z.object({ownerId:z.string().min(1).max(180),supplierProfileId:z.string().min(1).max(180),expected:z.object({revision:z.number().int().min(0).max(2147483646),masked:z.string().max(30).nullable(),verificationStatus:z.string().min(1).max(100),reviewSnapshot:z.string().regex(/^[a-f0-9]{64}$/)}).strict(),taxId:z.string().max(32),acceptVerificationReview:z.literal(true)}).strict()
type Cmd=z.infer<typeof shape>
export const parse=(b:unknown)=>{const r=shape.safeParse(b);if(!r.success)throw new TaxProblem(422,'TAX_REVIEW_REQUIRED');const taxId=normal(r.data.taxId);if(!/^[0-9]{12}$/.test(taxId))throw new TaxProblem(422,'TAX_FORMAT_12_DIGITS');return {...r.data,taxId}}
async function profile(tx:Tx,actor:Actor){if(actor.role!=='supplier')return null;return tx.supplierProfiles.findUnique({where:{userId:actor.id},select:{id:true,tinNumber:true,taxReferenceRevision:true,verificationStatus:true}})}
type P=NonNullable<Awaited<ReturnType<typeof profile>>>
async function head(tx:Tx,pid:string){return (await tx.sellerVerificationDocuments.findFirst({where:{supplierId:pid,documentType:'tin_certificate'},orderBy:{uploadedAt:'desc'},select:{uploadedAt:true}}))?.uploadedAt??null}
export async function taxBasis(tx:Tx,actor:Actor,p:P){const latest=await head(tx,p.id),ties=latest?await tx.sellerVerificationDocuments.findMany({where:{supplierId:p.id,documentType:'tin_certificate',uploadedAt:latest},orderBy:{id:'asc'},select:{id:true,status:true,reviewedAt:true}}):[]
 // The token binds exactly the latest marketplace documents whose review could be invalidated.
 // It encodes no number, number digest, filename, notes, or private object location.
 return {revision:p.taxReferenceRevision,masked:mask(p.tinNumber),verificationStatus:p.verificationStatus,reviewSnapshot:hash([actor.id,p.id,p.taxReferenceRevision,p.verificationStatus,latest?.toISOString()??null,ties.map(d=>[d.id,d.status,d.reviewedAt?.toISOString()??null])])}}
export async function docs(tx:Tx,actor:Actor,q:URLSearchParams){
 for(const k of q.keys())if(!['cursor','limit'].includes(k)||q.getAll(k).length!==1)throw new TaxProblem(400,'TAX_DOCUMENT_CURSOR_INVALID')
 const size=q.get('limit')??'20',cursor=q.get('cursor');if(!/^(?:[1-9]|[1-4][0-9]|50)$/.test(size))throw new TaxProblem(400,'TAX_DOCUMENT_CURSOR_INVALID')
 const p=actor.role==='supplier'?await tx.supplierProfiles.findUnique({where:{userId:actor.id},select:{id:true}}):null
 if(!p){if(cursor)throw new TaxProblem(400,'TAX_DOCUMENT_CURSOR_INVALID');return {ownerId:actor.id,role:actor.role,supplierProfileId:null,documents:[],documentCount:0,nextCursor:null,effects}}
 const scope=hash(['tin_document_register',actor.id,p.id]);let anchor:{uploadedAt:Date;id:string}|null=null
 if(cursor){try{if(cursor.length>800||!/^[a-zA-Z0-9_-]+$/.test(cursor))throw Error();const [scopeKey,at,id]=JSON.parse(Buffer.from(cursor,'base64url').toString());const date=new Date(at);if(scopeKey!==scope||typeof id!=='string'||!id||id.length>180||date.toISOString()!==at)throw Error();anchor={uploadedAt:date,id}}catch{throw new TaxProblem(400,'TAX_DOCUMENT_CURSOR_INVALID')}}
 const where={supplierId:p.id,documentType:'tin_certificate'},latest=await head(tx,p.id),limit=Number(size),rows=await tx.sellerVerificationDocuments.findMany({where:{...where,...anchor&&{OR:[{uploadedAt:{lt:anchor.uploadedAt}},{uploadedAt:anchor.uploadedAt,id:{lt:anchor.id}}]}},orderBy:[{uploadedAt:'desc'},{id:'desc'}],take:limit+1,select}),items=rows.slice(0,limit),last=items.at(-1)
 return {ownerId:actor.id,role:actor.role,supplierProfileId:p.id,documents:items.map(d=>dto(d,latest)),documentCount:await tx.sellerVerificationDocuments.count({where}),nextCursor:rows.length>limit&&last?Buffer.from(JSON.stringify([scope,last.uploadedAt.toISOString(),last.id])).toString('base64url'):null,effects}
}
export async function detail(tx:Tx,actor:Actor,id:string){const p=actor.role==='supplier'?await tx.supplierProfiles.findUnique({where:{userId:actor.id},select:{id:true}}):null;const d=p?await tx.sellerVerificationDocuments.findFirst({where:{id,supplierId:p.id,documentType:'tin_certificate'},select}):null;if(!p||!d)throw new TaxProblem(404,'TAX_DOCUMENT_NOT_FOUND');return {ownerId:actor.id,supplierProfileId:p.id,document:dto(d,await head(tx,p.id)),effects}}
export async function view(tx:Tx,actor:Actor){const p=await profile(tx,actor),b=p?await taxBasis(tx,actor,p):null;return {...await docs(tx,actor,new URLSearchParams()),maskedTaxId:b?.masked??null,recorded:b?.masked!=null,canAmend:!!p,format:p?'bd_tin_12_digits':null,basis:b,taxId:null,vatNumber:null,vatNumberSupported:false,taxJurisdiction:null,issuerVerified:false,effects}}
const receipt=(r:taxReferenceFilings)=>({id:r.id,ownerId:r.userId,supplierProfileId:r.supplierProfileId,source:'owner_reported_tax_reference_change',previous:{revision:r.previousRevision,masked:r.previousMasked},result:{revision:r.revision,masked:r.masked},verificationBefore:r.verificationBefore,verificationAfter:r.verificationAfter,documentsRequiringReview:r.documentsRequiringReview,filedAt:r.filedAt.toISOString(),effects})
const match=(userId:string,requestKey:string)=>({userId_requestKey:{userId,requestKey}})
export async function original(tx:Tx,actor:Actor,key:string){const r=await tx.taxReferenceFilings.findUnique({where:match(actor.id,key)});if(!r)throw new TaxProblem(404,'TAX_ORIGINAL_NOT_FOUND');return receipt(r)}
export async function exists(actor:Actor,k:string){return !!await db.taxReferenceFilings.findUnique({where:match(actor.id,k),select:{id:true}})}
export async function amend(actor:Actor,key:string,c:Cmd){if(actor.role!=='supplier')throw new TaxProblem(403,'TAX_SUPPLIER_REQUIRED');if(actor.id!==c.ownerId)throw new TaxProblem(409,'ACCOUNT_CHANGED')
 try{const result=await checkoutTransaction(true,async tx=>{if(await tx.taxReferenceFilings.findUnique({where:match(actor.id,key),select:{id:true}}))throw new TaxProblem(409,'TAX_READ_ORIGINAL')
  const p=await profile(tx,actor);if(!p||p.id!==c.supplierProfileId)throw new TaxProblem(409,'TAX_PROFILE_CHANGED');const b=await taxBasis(tx,actor,p),e=c.expected
  if(b.revision!==e.revision||b.masked!==e.masked||b.verificationStatus!==e.verificationStatus||b.reviewSnapshot!==e.reviewSnapshot)throw new TaxProblem(409,'REVIEWED_TAX_CONTEXT_CHANGED')
  if(normal(p.tinNumber)===c.taxId)throw new TaxProblem(422,'TAX_VALUE_UNCHANGED')
  const u=await updateSupplierIdentity(tx,actor.id,{tinNumber:c.taxId});if(!u.changed||u.profile.taxReferenceRevision!==b.revision+1)throw new TaxProblem(409,'REVIEWED_TAX_CONTEXT_CHANGED')
  return tx.taxReferenceFilings.create({data:{userId:actor.id,supplierProfileId:p.id,requestKey:key,previousRevision:b.revision,revision:u.profile.taxReferenceRevision,previousMasked:b.masked,masked:mask(c.taxId)!,verificationBefore:p.verificationStatus,verificationAfter:u.profile.verificationStatus,documentsRequiringReview:u.documentsRequiringReview}})
 });invalidateKycCaches();return receipt(result)}catch(e){if(!(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002')&&!isCheckoutBusy(e))throw e;if(await exists(actor,key))throw new TaxProblem(409,'TAX_READ_ORIGINAL');throw e}
}
