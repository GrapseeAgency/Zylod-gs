import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { PRODUCT_UNITS, roundQty } from '@/lib/product-contract'
import { createHash, randomUUID } from 'node:crypto'
import type { sellerBulkUploads } from '@prisma/client'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { resolveSupplierProfile, SUPPLIER_PROFILE_REQUIRED } from '@/lib/supplier-scope'
import { rootedPublicCategoryTree } from '@/lib/public-category-directory'
import { importEvidence, InvalidImportArchive, supplierImportPage } from '@/lib/supplier-import-archive'
import { acquireSellerUpload } from '@/lib/seller-upload-intent'

/**
 * GET  /api/supplier/bulk-upload — REAL sellerBulkUploads rows for the signed-in
 *                              supplier (honest empty when none).
 * POST /api/supplier/bulk-upload — REAL minimal CSV processor.
 *
 * CSV contract: header line `name,categoryId,unit,moq,basePrice,stockQuantity`
 * or those columns plus bundleSize (units per purchasable pack), max 100 rows.
 * Every row is strictly validated (Zod + real categoryId existence check);
 * valid rows become products with isApproved=false (moderation queue) for MY
 * supplierProfile inside one transaction. A sellerBulkUploads row records the
 * REAL total/success/failure counts and per-row errors. An optional explicit
 * Idempotency-Key recovers that receipt for the same file and rejects changed
 * files under the same intent. Unkeyed clients retain the legacy contract.
 */

const MAX_ROWS = 100
const EXPECTED_HEADER = ['name', 'categoryid', 'unit', 'moq', 'baseprice', 'stockquantity']
const PACK_HEADER = [...EXPECTED_HEADER, 'bundlesize']
const UNITS = PRODUCT_UNITS
const digits=(v:string)=>v.trim().replace(/[০-৯]/g,c=>String('০১২৩৪৫৬৭৮৯'.indexOf(c)))
const decimalCell=z.string().transform(digits).pipe(z.string().regex(/^\d+(?:\.\d{1,2})?$/, 'Enter a number with up to two decimal places')).transform(Number).pipe(z.number().finite().max(1000000000))

const csvRowSchema = z.object({
  name: z.string().trim().min(1, 'name is required').max(200),
  categoryId: z.string().trim().min(1, 'categoryId is required'),
  unit: z.enum(UNITS),
  moq: decimalCell.refine(x=>x>0,'moq must be greater than 0'),
  basePrice: decimalCell.refine(x=>x>0,'basePrice must be greater than 0'),
  stockQuantity: decimalCell,
  bundleSize: z.string().transform(digits).pipe(z.string().regex(/^(?:\d+(?:\.\d{1,3})?)?$/, 'Pack size must contain at most three decimal places'))
    .transform(s=>s===''?null:Number(s)).refine(n=>n===null||n>1&&n<=100000,'Pack size must be greater than one and no more than 100000'),

})

interface RowError {
  row: number
  error: string
}

function slugify(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 60) || 'product'
}

function parseCsv(text:string):{header:string[];rows:string[][]}|null {
  // Parse CSV quoting, including escaped quotes and commas. Reject malformed
  // files rather than silently shifting quantities/prices to another column.
  text=text.replace(/^\uFEFF/,'')
  const rows:string[][]=[]
  let row:string[]=[],cell='',quoted=false,closed=false
  const finish=()=>{row.push(cell.trim());cell='';closed=false}
  const endRow=()=>{finish();if(row.some(v=>v!==''))rows.push(row);row=[]}
  for(let i=0;i<text.length;i++){
    const c=text[i]
    if(quoted){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++}else{quoted=false;closed=true}}else cell+=c;continue}
    if(c===','){finish();continue}
    if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;endRow();continue}
    if(closed){if(c===' '||c==='\t')continue;return null}
    if(c==='"'){if(cell.trim()!=='')return null;cell='';quoted=true;continue}
    cell+=c
  }
  if(quoted)return null
  if(cell||row.length)endRow()
  if(!rows.length)return null
  return {header:rows[0].map(c=>c.toLowerCase()),rows:rows.slice(1)}
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireUserType(request, ['supplier', 'admin'])
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
    }

    const rl = checkRateLimit(request, 'supplier-bulk-upload-get', 60, 60_000)
    if (!rl.ok) return rateLimitResponse(rl)

    const profile = await resolveSupplierProfile(auth.user)
    if (!profile) {
      return NextResponse.json(SUPPLIER_PROFILE_REQUIRED, { status: 403 })
    }

    const result = await db.$transaction(tx => supplierImportPage(tx,profile.id,request.nextUrl.searchParams))
    return NextResponse.json(result, {headers:{'Cache-Control':'private, no-store'}})
  } catch (error) {
    if (error instanceof InvalidImportArchive) return NextResponse.json({error:error.message},{status:400})
    console.error('Supplier bulk-upload GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

type Recovery={supplierId:string;key:string;hash:string}
function receipt(row:sellerBulkUploads,replayed:boolean){
  const proof=importEvidence(row)
  if(proof.outcome==='processing'||proof.outcome==='unconfirmed')return NextResponse.json({error:'This upload outcome is not confirmed. Review upload history and retry the same intent.'},{status:409})
  const data={uploadId:row.id,totalRows:row.totalRows,createdCount:row.successCount,successCount:row.successCount,failureCount:row.failureCount,errors:proof.errors,detailComplete:proof.detailComplete,replayed}
  if(row.status==='failed')return NextResponse.json({error:'All rows failed validation — no products were created',data},{status:422})
  return NextResponse.json({success:true,data},{status:replayed?200:201})
}
function changedIntent(){
  return NextResponse.json({error:'This upload intent belongs to a different file. Review the recorded upload before starting a new import.',code:'UPLOAD_INTENT_CONFLICT'},{status:409})
}
async function recover(attempt:Recovery){
  const row=await db.sellerBulkUploads.findUnique({where:{supplierId_requestKey:{supplierId:attempt.supplierId,requestKey:attempt.key}}})
  return row?(row.requestHash===attempt.hash?receipt(row,true):changedIntent()):null
}

export async function POST(request: NextRequest) {
  let attempt:Recovery|null=null
  let release=()=>{}
  try {
    const auth = await requireUserType(request, ['supplier', 'admin'])
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
    }
    const actorId=auth.user.id,key=request.headers.get('Idempotency-Key')
    if(key!==null&&!/^[A-Za-z0-9_-]{16,100}$/.test(key))return NextResponse.json({error:'Invalid upload intent key'},{status:400})
    // Recovery gets a bounded separate read budget. New writes, including
    // legacy unkeyed clients, retain the existing five-new-uploads limit.
    const rl = checkRateLimit(request,key?'supplier-bulk-upload-recovery':'supplier-bulk-upload-post',key?60:5,60_000)
    if (!rl.ok) return rateLimitResponse(rl)
    const profile = await resolveSupplierProfile(auth.user)
    if (!profile) return NextResponse.json(SUPPLIER_PROFILE_REQUIRED, { status: 403 })

    let csvText: string | null = null
    let fileName = 'upload.csv'
    const contentType = request.headers.get('content-type') || ''
    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData().catch(() => null)
      const file = formData?.get('file')
      if (file instanceof File && file.size > 0) {
        if(file.size>1024*1024)return NextResponse.json({error:'CSV exceeds 1MB'},{status:413})
        csvText = await file.text()
        fileName = file.name || fileName
      }
    } else {
      const body = await request.json().catch(() => null)
      if (body && typeof body.csv === 'string' && body.csv.trim().length > 0) {
        csvText = body.csv
        if (typeof body.fileName === 'string' && body.fileName.trim()) fileName = body.fileName
      }
    }
    if (csvText == null) return NextResponse.json({error:'Provide a CSV file (multipart field "file") or JSON { csv }'},{status:400})
    if(Buffer.byteLength(csvText)>1024*1024)return NextResponse.json({error:'CSV exceeds 1MB'},{status:413})
    if(key){
      attempt={supplierId:profile.id,key,hash:createHash('sha256').update(JSON.stringify({fileName,csvText})).digest('hex')}
      release=await acquireSellerUpload(profile.id,key)
      const previous=await recover(attempt)
      if(previous)return previous
      const newUploadLimit=checkRateLimit(request,'supplier-bulk-upload-post',5,60_000)
      if(!newUploadLimit.ok)return rateLimitResponse(newUploadLimit)
    }
    const parsed = parseCsv(csvText)
    if (!parsed) return NextResponse.json({error:'CSV is empty or contains malformed quotation'},{status:400})
    const header=[EXPECTED_HEADER,PACK_HEADER].find(h=>parsed.header.length===h.length&&h.every((col,idx)=>parsed.header[idx]===col))
    if(!header)return NextResponse.json({error:'CSV header must be name,categoryId,unit,moq,basePrice,stockQuantity with optional final column bundleSize'},{status:400})
    if(parsed.rows.length===0)return NextResponse.json({error:'CSV contains no data rows'},{status:400})
    if(parsed.rows.length>MAX_ROWS)return NextResponse.json({error:`Too many rows — the limit is ${MAX_ROWS} rows per request`,receivedRows:parsed.rows.length},{status:400})

    const validRows:Array<{data:z.infer<typeof csvRowSchema>;rowIndex:number}>=[]
    const initialErrors:RowError[]=[]
    parsed.rows.forEach((cells,idx)=>{
      const rowNumber=idx+2
      if(cells.length!==header.length){initialErrors.push({row:rowNumber,error:`Expected ${header.length} columns, found ${cells.length}`});return}
      const result=csvRowSchema.safeParse({name:cells[0],categoryId:cells[1],unit:cells[2],moq:cells[3],basePrice:cells[4],stockQuantity:cells[5],bundleSize:cells[6]??''})
      if(!result.success){initialErrors.push({row:rowNumber,error:result.error.issues[0]?.message||'Invalid row'});return}
      if(result.data.unit==='bundle'&&result.data.bundleSize!==null){initialErrors.push({row:rowNumber,error:'Choose the actual base unit, not bundle, for a measured pack.'});return}
      validRows.push({data:result.data,rowIndex:rowNumber})
    })
    const current=attempt
    const result=await db.$transaction(async tx=>{
      // The DB unique supplier/key protects the same intent across processes.
      if(current){
        const prior=await tx.sellerBulkUploads.findUnique({where:{supplierId_requestKey:{supplierId:profile.id,requestKey:current.key}}})
        if(prior)return {row:prior,replayed:true}
      }
      const categories=validRows.length?await tx.categories.findMany({where:{isActive:true},select:{id:true,parentId:true,slug:true}}):[]
      const categorySet=rootedPublicCategoryTree(categories).reachable,errors=[...initialErrors]
      const finalRows=validRows.filter(r=>{
        if(!categorySet.has(r.data.categoryId)){errors.push({row:r.rowIndex,error:`categoryId "${r.data.categoryId}" is not in the active category directory`});return false}
        return true
      })
      const totalRows=parsed.rows.length,successCount=finalRows.length,failureCount=errors.length
      if(successCount){
        const slugStamp=randomUUID()
        const created=await tx.products.createMany({data:finalRows.map(row=>({
          supplierId:profile.id,categoryId:row.data.categoryId,name:row.data.name,
          slug:`${slugify(row.data.name)}-${slugStamp}-${row.rowIndex}`,description:'',
          unit:row.data.unit,bundleSize:row.data.bundleSize,moq:row.data.moq,basePrice:row.data.basePrice,currency:'BDT',stockQuantity:roundQty(row.data.stockQuantity),isActive:true,isApproved:false,
        }))})
        if(created.count!==successCount)throw Error('Upload did not create the validated row count')
      }
      const row=await tx.sellerBulkUploads.create({data:{
        supplierId:profile.id,fileName,status:successCount?'completed':'failed',totalRows,successCount,failureCount,
        errors:errors.length?JSON.stringify(errors):null,...(current?{requestKey:current.key,requestHash:current.hash}:{})
      }})
      await tx.auditLogs.create({data:{actorId,action:'seller_bulk_upload_processed',entityType:'sellerBulkUploads',entityId:row.id,metadata:JSON.stringify({supplierId:profile.id,fileName,totalRows,successCount,failureCount})}})
      return {row,replayed:false}
    },{maxWait:8_000,timeout:30_000})
    if(current&&result.row.requestHash!==current.hash)return changedIntent()
    return receipt(result.row,result.replayed)
  } catch (error) {
    if(attempt){
      // Do not blindly repeat a possibly committed upload. A stored receipt
      // is the only recovery proof; the client can retry the same key.
      try{const previous=await recover(attempt);if(previous)return previous}catch{}
      console.warn('Seller bulk upload outcome not confirmed; retry explicit intent')
      return NextResponse.json({error:'Upload outcome is not confirmed. Retry the same file and upload intent; review upload history before starting a new import.',code:'UPLOAD_OUTCOME_UNKNOWN'},{status:503})
    }
    console.error('Supplier bulk-upload POST error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  } finally {release()}
}
