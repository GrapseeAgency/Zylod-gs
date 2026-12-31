import {SignJWT,jwtVerify} from 'jose'
import {createHash} from 'node:crypto'
import sharp from 'sharp'
import type {Prisma} from '@prisma/client'
import {validateEvidenceFile,EVIDENCE_MAX_BYTES} from '@/lib/evidence'

export type PhotoParty={id:string;role:'buyer'|'driver'}
type Tx=Pick<Prisma.TransactionClient,'driverShipmentPhotos'|'deliveryAssignments'|'subOrders'|'auditLogs'>
export class PhotoProblem extends Error{constructor(readonly status:number,readonly code:string){super(code)}}
const maxFiles=5,seconds=120,looseId=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=160
const metadata={id:true,orderId:true,subOrderId:true,assignmentId:true,ordinal:true,note:true,byteLength:true,width:true,height:true,filedAt:true} as const
type Meta=Prisma.driverShipmentPhotosGetPayload<{select:typeof metadata}>
function config(){const secret=process.env.ZYLOD_DRIVER_PHOTO_SECRET
 return process.env.ZYLOD_DRIVER_PHOTOS_ENABLED==='1'&&secret&&Buffer.byteLength(secret)>=32?new TextEncoder().encode(secret):null}
function original(r:Meta){return {id:r.id,orderId:r.orderId,subOrderId:r.subOrderId,assignmentId:r.assignmentId,ordinal:r.ordinal,note:r.note,
 uploadedAt:r.filedAt.toISOString(),mimeType:'image/jpeg',byteLength:r.byteLength,width:r.width,height:r.height,source:'assigned_driver_photo',signatureRecorded:false,buyerReceipt:false,carrierVerified:false}}
export function photoKey(k:string|null,required:boolean){if(k===null&&!required)return null;if(!k||!/^[\w-]{16,100}$/.test(k))throw new PhotoProblem(400,'INVALID_PHOTO_KEY');return k}
async function scope(tx:Tx,p:PhotoParty,order:string,sub:string){
 if(!looseId(sub))throw new PhotoProblem(400,'SHIPMENT_REQUIRED')
 const s=await tx.subOrders.findFirst({where:{id:sub,orderId:order,...(p.role==='buyer'?{order:{buyerId:p.id}}:{deliveryAssignments:{some:{driverId:p.id}}})},
 select:{id:true,orderId:true,status:true,order:{select:{buyerId:true}}}})
 if(!s)throw new PhotoProblem(404,'SHIPMENT_NOT_FOUND');return s
}
type S=Awaited<ReturnType<typeof scope>>
async function currentAssignment(tx:Tx,s:S){
 if(!['shipped','delivered'].includes(s.status))return null
 const active=await tx.deliveryAssignments.findMany({where:{subOrderId:s.id,status:'active'},select:{id:true,driverId:true},take:2})
 if(active.length)return active.length===1?active[0]:null
 if(s.status!=='delivered')return null
 // When delivery closes dispatch, only an unambiguous latest completed assignment is eligible. A
 // superseded cancellation is not evidence that its driver completed this delivery.
 const rows=await tx.deliveryAssignments.findMany({where:{subOrderId:s.id},orderBy:[{assignedAt:'desc'},{id:'desc'}],take:2,select:{id:true,driverId:true,status:true,assignedAt:true}})
 return rows[0]?.status==='completed'&&(!rows[1]||rows[1].assignedAt.getTime()!==rows[0].assignedAt.getTime())?rows[0]:null
}
async function access(tx:Tx,p:PhotoParty,s:S,photoId?:string){
 if(p.role==='buyer')return {orderId:s.orderId,subOrderId:s.id,buyerId:s.order.buyerId,...(photoId?{id:photoId}:{})}
 const a=await currentAssignment(tx,s)
 if(!a||a.driverId!==p.id)throw new PhotoProblem(403,'CURRENT_DRIVER_REQUIRED')
 return {orderId:s.orderId,subOrderId:s.id,buyerId:s.order.buyerId,assignmentId:a.id,driverId:p.id,...(photoId?{id:photoId}:{})}
}
async function grant(p:PhotoParty,r:Meta,secret:Uint8Array){
 const issued=Math.floor(Date.now()/1000),exp=issued+seconds
 const ticket=await new SignJWT({order:r.orderId,shipment:r.subOrderId,asset:r.id,role:p.role}).setProtectedHeader({alg:'HS256',typ:'JWT'}).setIssuer('zylod:driver-photo').setAudience('zylod:private-shipment-photo').setSubject(p.id).setIssuedAt(issued).setExpirationTime(exp).sign(secret)
 return {path:'/api/delivery/orders/'+encodeURIComponent(r.orderId)+'/proof/'+encodeURIComponent(r.id)+'/content?subOrderId='+encodeURIComponent(r.subOrderId)+'&grant='+encodeURIComponent(ticket),
  expiresAt:new Date(exp*1000).toISOString(),requiresSession:true}
}
export async function photoBook(tx:Tx,p:PhotoParty,order:string,sub:string,key:string|null){
 const s=await scope(tx,p,order,sub),secret=config()
 if(key){
  // Original filing acknowledgement only, not an image grant. A reassigned driver can reconcile their own lost ACK.
  if(p.role!=='driver')throw new PhotoProblem(403,'DRIVER_FILING_ONLY')
  const r=await tx.driverShipmentPhotos.findFirst({where:{orderId:order,subOrderId:sub,driverId:p.id,buyerId:s.order.buyerId,requestKey:key},select:metadata})
  if(!r)throw new PhotoProblem(404,'DRIVER_PHOTO_FILING_NOT_FOUND');return original(r)
 }
 const where=await access(tx,p,s),rows=await tx.driverShipmentPhotos.findMany({where,orderBy:{ordinal:'asc'},select:metadata}),a=p.role==='driver'?await currentAssignment(tx,s):null
 const count=p.role==='driver'?await tx.driverShipmentPhotos.count({where:{subOrderId:sub}}):rows.length
 const reason=!secret?'operator_not_configured':p.role!=='driver'?'driver_only':!a||a.driverId!==p.id?'inactive_assignment':count>=maxFiles?'filing_limit_reached':'eligible'
 return {orderId:order,subOrderId:sub,viewerRole:p.role,assignmentId:a?.id??null,capabilities:{canUpload:reason==='eligible',reason,signatureCaptureAvailable:false},
  assets:await Promise.all(rows.map(async x=>({...original(x),access:secret?await grant(p,x,secret):null})))}
}
export async function photoContent(tx:Tx,p:PhotoParty,order:string,sub:string,asset:string,token:string|null){
 const secret=config();if(!secret)throw new PhotoProblem(503,'DRIVER_PHOTOS_NOT_CONFIGURED')
 if(!looseId(asset)||!token||token.length>2200)throw new PhotoProblem(403,'PHOTO_ACCESS_EXPIRED_OR_INVALID')
 try{
  const {payload}=await jwtVerify(token,secret,{issuer:'zylod:driver-photo',audience:'zylod:private-shipment-photo',algorithms:['HS256']})
  if(payload.sub!==p.id||payload.role!==p.role||payload.order!==order||payload.shipment!==sub||payload.asset!==asset||typeof payload.exp!=='number')throw Error()
 }catch{throw new PhotoProblem(403,'PHOTO_ACCESS_EXPIRED_OR_INVALID')}
 const s=await scope(tx,p,order,sub),where=await access(tx,p,s,asset)
 const r=await tx.driverShipmentPhotos.findFirst({where,select:{byteLength:true,jpeg:true}})
 if(!r||r.byteLength!==r.jpeg.length)throw new PhotoProblem(404,'DRIVER_PHOTO_NOT_AVAILABLE')
 return r.jpeg
}
export async function canPreparePhoto(tx:Tx,p:PhotoParty,order:string,sub:string,key:string){
 if(p.role!=='driver')throw new PhotoProblem(403,'DRIVER_FILING_ONLY')
 if(!config())throw new PhotoProblem(503,'DRIVER_PHOTOS_NOT_CONFIGURED')
 const s=await scope(tx,p,order,sub)
 const old=await tx.driverShipmentPhotos.findFirst({where:{driverId:p.id,requestKey:key,orderId:order,subOrderId:sub,buyerId:s.order.buyerId},select:{id:true}})
 if(!old){const a=await currentAssignment(tx,s);if(!a||a.driverId!==p.id)throw new PhotoProblem(403,'CURRENT_DRIVER_REQUIRED')}
}
export async function photoForm(req:Request){
 if(!/^multipart\/form-data\s*;/i.test(req.headers.get('content-type')??''))throw new PhotoProblem(415,'IMAGE_FORM_REQUIRED')
 const max=EVIDENCE_MAX_BYTES+32*1024
 if(Number(req.headers.get('content-length'))>max)throw new PhotoProblem(413,'PHOTO_TOO_LARGE')
 const reader=req.body?.getReader();if(!reader)throw new PhotoProblem(422,'PHOTO_REQUIRED')
 const chunks:Uint8Array[]=[];let size=0
 try{for(;;){const part=await reader.read();if(part.done)break;size+=part.value.byteLength;if(size>max){await reader.cancel();throw new PhotoProblem(413,'PHOTO_TOO_LARGE')}chunks.push(part.value)}}finally{reader.releaseLock()}
 const form=await new Response(Buffer.concat(chunks),{headers:{'Content-Type':req.headers.get('content-type')!}}).formData().catch(()=>null)
 if(!form||form.getAll('file').length!==1||form.getAll('expectedAssignmentId').length!==1||form.getAll('note').length>1||[...form.keys()].some(x=>!['file','expectedAssignmentId','note'].includes(x)))throw new PhotoProblem(422,'INVALID_PHOTO_FORM')
 const file=form.get('file'),n=form.get('note')??'',assignment=form.get('expectedAssignmentId')
 if(!(file instanceof File)||typeof n!=='string'||n.trim().length>200||!looseId(assignment))throw new PhotoProblem(422,'INVALID_PHOTO_FORM')
 const bytes=Buffer.from(await file.arrayBuffer()),checked=validateEvidenceFile({declaredMimeType:file.type,sizeBytes:bytes.length,headBytes:bytes})
 if(!checked.ok)throw new PhotoProblem(checked.kind==='too_large'?413:422,'INVALID_IMAGE')
 const marker=createHash('sha256').update(JSON.stringify([assignment,n.trim(),checked.mimeType])).update(bytes).digest('hex')
 try{
  const img=sharp(bytes,{limitInputPixels:16_000_000,failOn:'error'}),m=await img.metadata()
  if((m.pages??1)>1||!m.width||!m.height)throw Error()
  const out=await img.rotate().resize({width:1800,height:1800,fit:'inside',withoutEnlargement:true}).toColourspace('srgb').jpeg({quality:82}).toBuffer({resolveWithObject:true})
  if(out.data.length>EVIDENCE_MAX_BYTES)throw Error()
  return {assignment,note:n.trim(),marker,jpeg:out.data,width:out.info.width,height:out.info.height}
 }catch{throw new PhotoProblem(422,'IMAGE_COULD_NOT_BE_READ')}
}
type FileInput=Awaited<ReturnType<typeof photoForm>>
export async function oldPhoto(tx:Tx,p:PhotoParty,order:string,sub:string,key:string,f:FileInput){
 const s=await scope(tx,p,order,sub)
 const old=await tx.driverShipmentPhotos.findUnique({where:{driverId_requestKey:{driverId:p.id,requestKey:key}},select:{...metadata,inputMarker:true,buyerId:true}})
 if(!old)return null
 if(old.orderId!==order||old.subOrderId!==sub||old.buyerId!==s.order.buyerId||old.inputMarker!==f.marker||old.assignmentId!==f.assignment)throw new PhotoProblem(409,'DRIVER_PHOTO_INTENT_CHANGED')
 return {created:false,data:original(old)}
}
export async function filePhoto(tx:Tx,p:PhotoParty,order:string,sub:string,key:string,f:FileInput){
 if(!config()||p.role!=='driver')throw new PhotoProblem(403,'DRIVER_PHOTOS_UNAVAILABLE')
 const prev=await oldPhoto(tx,p,order,sub,key,f);if(prev)return prev
 const s=await scope(tx,p,order,sub),a=await currentAssignment(tx,s);if(!a||a.driverId!==p.id||a.id!==f.assignment)throw new PhotoProblem(409,'DELIVERY_ASSIGNMENT_CHANGED')
 const last=await tx.driverShipmentPhotos.findFirst({where:{subOrderId:sub},orderBy:{ordinal:'desc'},select:{ordinal:true}})
 const ordinal=(last?.ordinal??0)+1;if(ordinal>maxFiles)throw new PhotoProblem(409,'PHOTO_FILING_LIMIT_REACHED')
 const row=await tx.driverShipmentPhotos.create({data:{orderId:order,subOrderId:sub,driverId:p.id,buyerId:s.order.buyerId,assignmentId:a.id,requestKey:key,inputMarker:f.marker,ordinal,note:f.note,
  byteLength:f.jpeg.length,width:f.width,height:f.height,jpeg:new Uint8Array(f.jpeg)},select:metadata})
 await tx.auditLogs.create({data:{actorId:p.id,action:'assigned_driver_shipment_photo_filed',entityType:'driverShipmentPhotos',entityId:row.id,metadata:JSON.stringify({orderId:order,subOrderId:sub,assignmentId:a.id})}})
 return {created:true,data:original(row)}
}
