import { createHash } from 'node:crypto'
import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { NextResponse } from 'next/server'
import { dmcaReportInput } from '@/lib/dmca-intake'
import { EVIDENCE_ALLOWED_MIME_TYPES, EVIDENCE_MAX_BYTES, validateEvidenceFile } from '@/lib/evidence'
import { policyRevision } from '@/lib/registration-consent'

export const filingKey = (key:string) => /^[A-Za-z0-9._:-]{1,128}$/.test(key)
export const digest = (data:string|Uint8Array) => createHash('sha256').update(data).digest('hex')
export const receiptKey = (userId:string,key:string) => digest(JSON.stringify(['copyright-filing-v1',userId,key]))
const ref = z.object({ id:z.string().min(1).max(200), version:z.string().min(1).max(200), revisionId:z.string().regex(/^[a-f0-9]{64}$/), language:z.enum(['en','bn']) }).strict()
const fields = dmcaReportInput.extend({ policy:ref, declaration:ref, recoverOnly:z.boolean().optional() }).strict()
type Reviewed = z.infer<typeof ref>
export const receiptShape = z.object({
 reportId:z.string().min(1), ticketRef:z.string().min(1), status:z.literal('pending'), submittedAt:z.string().datetime(),
 policy:ref, declaration:ref, evidence:z.object({mimeType:z.enum(EVIDENCE_ALLOWED_MIME_TYPES),sizeBytes:z.number().int().positive(),url:z.string().min(1)}).nullable(),
})
const snapshotShape = z.object({id:z.string(),docType:z.enum(['dmca_policy','dmca_declaration']),version:z.string(),effectiveDate:z.string().datetime(),titleEn:z.string(),titleBn:z.string().nullable(),contentEn:z.string(),contentBn:z.string().nullable()})
export const json = (body:unknown,status=200) => NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store'}})
export class FilingError extends Error {
 constructor(readonly status:number,readonly code:string,message:string){super(message)}
}
export const failed=(err:unknown)=>err instanceof FilingError?json({error:err.message,code:err.code},err.status):json({error:'The filing service is unavailable.'},500)
const bad=(message:string)=>new FilingError(400,'invalid_filing',message)
export const notFound=()=>new FilingError(404,'filing_not_found','No receipt found.')
export const unavailable=()=>new FilingError(409,'filing_unavailable','The original receipt cannot be verified.')
export const evidenceLimits={required:false,acceptedMimeTypes:EVIDENCE_ALLOWED_MIME_TYPES,maxBytes:EVIDENCE_MAX_BYTES,maxFiles:1}
type Db=Pick<Prisma.TransactionClient,'legalDocuments'|'dmcaFilingReceipts'>

export async function currentPublications(tx:Db) {
 const rows=await tx.legalDocuments.findMany({where:{docType:{in:['dmca_policy','dmca_declaration']},isActive:true,effectiveDate:{lte:new Date()}}})
 function get(docType:'dmca_policy'|'dmca_declaration'){
  const row=rows.find(r=>r.docType===docType)
  if(!row||(!row.contentEn.trim()&&!row.contentBn?.trim()))throw new FilingError(503,'publication_unavailable','The effective policy and declaration must both be published before filing.')
  const rev=policyRevision(row)
  return {...rev,document:{...snapshotShape.parse(JSON.parse(rev.snapshot)),revisionId:rev.revisionId}}
 }
 return {policy:get('dmca_policy'),declaration:get('dmca_declaration')}
}
type Published=Awaited<ReturnType<typeof currentPublications>>['policy']
export function matchReviewed(pub:Published,reviewed:Reviewed){
 const doc=pub.document
 if(reviewed.id!==doc.id||reviewed.version!==doc.version||reviewed.revisionId!==pub.revisionId)throw new FilingError(409,'publication_changed','Review the current publications before filing.')
 if(!(reviewed.language==='bn'?doc.contentBn:doc.contentEn)?.trim())throw bad('The selected document language is not published.')
}
// Historical documents come only from checksummed immutable publications.
export function historicalDoc(snapshot:string,reviewed:Reviewed,docType:string){
 if(digest(snapshot)!==reviewed.revisionId)throw unavailable()
 const doc=snapshotShape.safeParse(JSON.parse(snapshot))
 if(!doc.success||doc.data.docType!==docType||doc.data.id!==reviewed.id||doc.data.version!==reviewed.version)throw unavailable()
 return {...doc.data,revisionId:reviewed.revisionId}
}
export async function recover(tx:Db,id:string,userId:string,fingerprint?:string){
 const row=await tx.dmcaFilingReceipts.findUnique({where:{id},select:{userId:true,reportId:true,fingerprint:true,receiptJson:true}})
 if(!row)return null
 if(row.userId!==userId)throw unavailable()
 if(fingerprint!==undefined&&fingerprint!==row.fingerprint)throw new FilingError(409,'filing_changed','That key already records a different filing.')
 const receipt=receiptShape.safeParse(JSON.parse(row.receiptJson))
 if(!receipt.success||receipt.data.reportId!==row.reportId)throw unavailable()
 return receipt.data
}
export async function readFiling(request:Request){
 const ct=request.headers.get('Content-Type')||''
 if(!/^multipart\/form-data\s*;/i.test(ct))throw bad('Use the filing form with optional private evidence.')
 const max=EVIDENCE_MAX_BYTES+128*1024,large=()=>new FilingError(413,'filing_too_large','Filing exceeds the upload limit.')
 if(Number(request.headers.get('content-length'))>max)throw large()
 const reader=request.body?.getReader()
 if(!reader)throw bad('Missing filing form.')
 const bytes:Uint8Array[]=[];let size=0
 try{
  for(;;){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>max){await reader.cancel();throw large()}bytes.push(part.value)}
 }finally{reader.releaseLock()}
 const form=await new Response(Buffer.concat(bytes),{headers:{'Content-Type':ct}}).formData().catch(()=>null)
 if(!form||form.getAll('filing').length!==1||form.getAll('evidence').length>1||[...form.keys()].some(k=>!['filing','evidence'].includes(k)))throw bad('Expected one filing and at most one evidence image.')
 const raw=form.get('filing')
 if(typeof raw!=='string'||raw.length>64000)throw bad('Invalid filing fields.')
 let source:unknown
 try{source=JSON.parse(raw)}catch{throw bad('Invalid filing fields.')}
 const parsed=fields.safeParse(source)
 if(!parsed.success)throw bad('Check the contact, work, signed declaration and reviewed publication fields.')
 const {policy,declaration,recoverOnly,...report}=parsed.data
 const input={...report,complainantPhone:report.complainantPhone||null,originalWorkUrl:report.originalWorkUrl||null}
 const attachment=form.get('evidence')
 let evidence:{data:Uint8Array<ArrayBuffer>;mimeType:typeof EVIDENCE_ALLOWED_MIME_TYPES[number];sizeBytes:number;hash:string}|null=null
 if(attachment!==null){
  if(typeof attachment==='string')throw bad('Select an actual private evidence file.')
  if(attachment.size>EVIDENCE_MAX_BYTES)throw large()
  const data=new Uint8Array(await attachment.arrayBuffer()),check=validateEvidenceFile({declaredMimeType:attachment.type,sizeBytes:data.byteLength,headBytes:data.subarray(0,16)})
  if(!check.ok)throw bad('Select a supported nonempty PNG, JPEG or WebP image within the limit.')
  evidence={data,mimeType:check.mimeType,sizeBytes:data.length,hash:digest(data)}
 }
 return {input,policy,declaration,recoverOnly:recoverOnly===true,evidence,fingerprint:digest(JSON.stringify([1,input,policy,declaration,evidence&&[evidence.mimeType,evidence.hash]]))}
}
