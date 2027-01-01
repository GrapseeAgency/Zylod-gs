import {createHash,randomUUID} from 'node:crypto'
import path from 'node:path'
import sharp from 'sharp'
import {constants} from 'node:fs'
import {access,mkdir,open,realpath,stat,unlink} from 'node:fs/promises'
import {db} from './db'
import {EXT_BY_TYPE,sniffMediaType} from './product-media-signatures'
import {PRODUCT_IMAGE_MAX_MB,PRODUCT_VIDEO_MAX_MB,PRODUCT_IMAGE_TYPES,PRODUCT_VIDEO_TYPES} from './product-media-contract'

export class AssetIssue extends Error{constructor(readonly status:number,readonly code:string){super(code)}}
export const assetKey=(s:string|null):s is string=>!!s&&/^[A-Za-z0-9_-]{16,100}$/.test(s)
const hash=(s:string)=>createHash('sha256').update(s).digest('hex')
const action='public_catalog_asset_filed',entityType='catalogMediaAsset'
const originalId=(owner:string,key:string)=>'catalog-media-original-'+hash(JSON.stringify([1,owner,key]))
export const originalAssetFile=/^asset-([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})\.(png|jpg|webp|mp4|webm)$/
function overlaps(a:string,b:string){return a===b||a.startsWith(b+path.sep)||b.startsWith(a+path.sep)}
/** Never put original bytes in the static public tree. The new URL resolves
 * only after an eligible seller's durable database filing is committed. */
export async function assetVault(write=false){
 const configured=process.env.PUBLIC_CATALOG_ASSET_DIR||process.env.PRODUCT_MEDIA_UPLOAD_DIR
 const base=configured?await realpath(path.resolve(configured)).catch(()=>null):path.resolve(process.cwd(),'.private/catalog-assets')
 if(!base)throw new AssetIssue(503,'PUBLIC_ASSET_STORAGE_UNAVAILABLE')
 const publicTree=await realpath(path.join(process.cwd(),'public')).catch(()=>path.resolve('public'))
 const kycDir=process.env.KYC_PRIVATE_DIR||path.join(process.cwd(),'.private/verification')
 const kyc=await realpath(kycDir).catch(()=>path.resolve(kycDir))
 // A configured volume is not silently recreated when missing. The scoped
 // subdirectory cannot collide with earlier static names or private documents.
 if(overlaps(base,publicTree)||overlaps(base,kyc))throw new AssetIssue(503,'PUBLIC_ASSET_STORAGE_UNAVAILABLE')
 const dir=path.join(base,'reviewed-catalog-files')
 if(write){
  if(configured&&!((await stat(base)).isDirectory()))throw new AssetIssue(503,'PUBLIC_ASSET_STORAGE_UNAVAILABLE')
  await mkdir(dir,{recursive:true,mode:0o700})
 }
 const resolved=await realpath(dir).catch(()=>null)
 if(!resolved||resolved!==dir||overlaps(resolved,publicTree)||overlaps(resolved,kyc))throw new AssetIssue(503,'PUBLIC_ASSET_STORAGE_UNAVAILABLE')
 await access(resolved,constants.R_OK|constants.X_OK|(write?constants.W_OK:0))
 return resolved
}
type Original={ownerId:string,supplierProfileId:string,assetId:string,url:string,type:'image'|'video',mime:string,sizeBytes:number,inputSizeBytes:number,processing:'image_normalized_metadata_removed'|'original_video_metadata_may_remain',filedAt:string,publicWhenEligible:true,listingAttached:false,source:'reviewed_public_asset'}
function checked(row:{actorId:string|null,entityId:string|null,action:string,entityType:string,metadata:string|null},owner?:string):Original{
 const d=JSON.parse(row.metadata??'null') as Original
 if(row.action!==action||row.entityType!==entityType||!d||d.ownerId!==row.actorId||(owner&&d.ownerId!==owner)||!d.supplierProfileId||d.assetId!==row.entityId||!originalAssetFile.test(d.assetId)||d.source!=='reviewed_public_asset'||d.listingAttached!==false||d.publicWhenEligible!==true||!(d.type==='image'||d.type==='video')||d.url!=='/uploads/'+(d.type==='video'?'videos':'products')+'/'+d.assetId||!Number.isSafeInteger(d.sizeBytes)||d.sizeBytes<=0||typeof d.filedAt!=='string'||new Date(d.filedAt).toISOString()!==d.filedAt)throw new AssetIssue(503,'PUBLIC_ASSET_ORIGINAL_UNAVAILABLE')
 return d
}
const sel={actorId:true,entityId:true,action:true,entityType:true,metadata:true} as const
export async function originalAsset(owner:string,key:string){
 const found=await db.auditLogs.findUnique({where:{id:originalId(owner,key)},select:sel})
 return found?checked(found,owner):null
}
export async function publicAssetInfo(filename:string,family:'products'|'videos'){
 if(!originalAssetFile.test(filename))return null
 return db.$transaction(async tx=>{
  const row=await tx.auditLogs.findFirst({where:{entityType,action,entityId:filename},select:sel})
  if(!row)return null
  const d=checked(row)
  if((d.type==='video')!==(family==='videos'))return null
  const eligible=await tx.supplierProfiles.findFirst({where:{id:d.supplierProfileId,userId:d.ownerId,verificationStatus:'approved',user:{accountStatus:'active',userType:'supplier'}},select:{id:true}})
  return eligible?{filename,size:d.sizeBytes}:null
 })
}
export async function assetSeller(owner:string){
 const p=await db.supplierProfiles.findFirst({where:{userId:owner,verificationStatus:'approved',user:{accountStatus:'active',userType:'supplier'}},select:{id:true}})
 if(!p)throw new AssetIssue(403,'APPROVED_SUPPLIER_REQUIRED')
 return p.id
}
const cap=(PRODUCT_VIDEO_MAX_MB*1024*1024)+64*1024
async function limitedForm(r:Request){
 const length=r.headers.get('Content-Length'),ct=r.headers.get('Content-Type')??''
 if(length&&(!/^\d+$/.test(length)||Number(length)>cap))throw new AssetIssue(413,'CATALOG_ASSET_TOO_LARGE')
 if(!ct.toLowerCase().startsWith('multipart/form-data;')||!r.body)throw new AssetIssue(400,'CATALOG_FILE_REQUIRED')
 const reader=r.body.getReader(),parts:Uint8Array<ArrayBuffer>[]=[];let n=0
 try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>cap){await reader.cancel();throw new AssetIssue(413,'CATALOG_ASSET_TOO_LARGE')}parts.push(new Uint8Array(value))}}finally{reader.releaseLock()}
 const form=await new Response(new Blob(parts),{headers:{'Content-Type':ct}}).formData().catch(()=>null)
 if(!form||[...form.keys()].length!==1)throw new AssetIssue(400,'ONE_CATALOG_FILE_REQUIRED')
 const f=form.get('file')
 if(!(f instanceof File)||f.size===0)throw new AssetIssue(400,'CATALOG_FILE_REQUIRED')
 return f
}
export async function fileAsset(r:Request,owner:string,key:string){
 // Eligibility and explicit public exposure must be checked before opening the body.
 const seller=await assetSeller(owner)
 if(r.headers.get('X-Confirm-Public-Asset')!=='true')throw new AssetIssue(428,'PUBLIC_ASSET_CONSENT_REQUIRED')
 if(await originalAsset(owner,key))throw new AssetIssue(409,'READ_PUBLIC_ASSET_ORIGINAL')
 const file=await limitedForm(r),video=PRODUCT_VIDEO_TYPES.includes(file.type)
 if(!video&&!PRODUCT_IMAGE_TYPES.includes(file.type))throw new AssetIssue(415,'CATALOG_MEDIA_TYPE_UNSUPPORTED')
 if(file.size>(video?PRODUCT_VIDEO_MAX_MB:PRODUCT_IMAGE_MAX_MB)*1024*1024)throw new AssetIssue(413,'CATALOG_ASSET_TOO_LARGE')
 let bytes:Buffer=Buffer.from(await file.arrayBuffer())
 if(sniffMediaType(bytes)!==file.type)throw new AssetIssue(422,'CATALOG_MEDIA_TYPE_MISMATCH')
 if(!video){
  try{
   const img=sharp(bytes,{limitInputPixels:40_000_000,failOn:'error'}).rotate()
   const meta=await img.metadata()
   if((meta.pages??1)>1)throw new AssetIssue(422,'ANIMATED_CATALOG_IMAGE_UNSUPPORTED')
   bytes=await (file.type==='image/jpeg'?img.jpeg({quality:95}):file.type==='image/png'?img.png():img.webp({quality:95})).toBuffer()
  }catch(e){if(e instanceof AssetIssue)throw e;throw new AssetIssue(422,'CATALOG_IMAGE_UNREADABLE')}
  if(bytes.length>PRODUCT_IMAGE_MAX_MB*1024*1024)throw new AssetIssue(413,'CATALOG_ASSET_TOO_LARGE')
 }
 const filename='asset-'+randomUUID()+'.'+EXT_BY_TYPE[file.type],folder=await assetVault(true),target=path.join(folder,filename)
 const fileOut=await open(target,'wx',0o600)
 try{
  try{await fileOut.writeFile(bytes);await fileOut.sync()}finally{await fileOut.close()}
  const dirHandle=await open(folder,'r');try{await dirHandle.sync()}finally{await dirHandle.close()}
  const created=await db.$transaction(async tx=>{
   const p=await tx.supplierProfiles.findFirst({where:{id:seller,userId:owner,verificationStatus:'approved',user:{accountStatus:'active',userType:'supplier'}},select:{id:true}})
   if(!p)throw new AssetIssue(403,'APPROVED_SUPPLIER_REQUIRED')
   const filedAt=new Date(),data:Original={ownerId:owner,supplierProfileId:seller,assetId:filename,url:'/uploads/'+(video?'videos':'products')+'/'+filename,type:video?'video':'image',mime:file.type,sizeBytes:bytes.length,inputSizeBytes:file.size,processing:video?'original_video_metadata_may_remain':'image_normalized_metadata_removed',filedAt:filedAt.toISOString(),publicWhenEligible:true,listingAttached:false,source:'reviewed_public_asset'}
   await tx.auditLogs.create({data:{id:originalId(owner,key),actorId:owner,entityType,entityId:filename,action,metadata:JSON.stringify(data),createdAt:filedAt}})
   return data
  })
  return created
 }catch(e){
  // An ambiguous database acknowledgement is not permission to delete bytes
  // belonging to a committed public asset. Uncommitted bytes are not servable.
  const recorded=await originalAsset(owner,key)
  if(recorded?.assetId===filename)return recorded
  await unlink(target).catch(()=>{})
  if(recorded)throw new AssetIssue(409,'READ_PUBLIC_ASSET_ORIGINAL')
  throw e
 }
}
