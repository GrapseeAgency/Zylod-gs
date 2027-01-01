import {createHash} from 'node:crypto'
import sharp from 'sharp'
import {Prisma} from '@prisma/client'
import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from './auth'
import {db} from './db'
import {checkoutTransaction,isCheckoutBusy} from './checkout-write'
import {checkRateLimit,rateLimitResponse} from './rate-limit'

const audience='buyer_and_marketplace_payment_reviewers',maxFile=2*1024*1024
class Problem extends Error{constructor(readonly status:number,readonly code:string){super(code)}}
const json=(b:unknown,s=200)=>NextResponse.json(b,{status:s,headers:{'Cache-Control':'private, no-store'}})
const safe=(e:unknown)=>e instanceof Problem?json({error:e.code,code:e.code},e.status):isCheckoutBusy(e)?json({error:'PROOF_OUTCOME_UNCONFIRMED'},503):json({error:'PROOF_UNAVAILABLE'},500)
const metadata={id:true,buyerId:true,attemptId:true,orderId:true,referenceAtFiling:true,methodAtFiling:true,amountAtFiling:true,note:true,width:true,height:true,size:true,createdAt:true} satisfies Prisma.paymentAttemptProofsSelect
type Proof=Prisma.paymentAttemptProofsGetPayload<{select:typeof metadata}>
type Tx=Prisma.TransactionClient
const digest=(b:Uint8Array|string)=>createHash('sha256').update(b).digest('hex')
const present=(s:string|null)=>typeof s==='string'&&s.length>0&&s.length<=190
function key(req:NextRequest,required:boolean){
 const k=req.headers.get('Idempotency-Key')
 if(k===null&&!required)return null
 if(!k||!/^[A-Za-z0-9_-]{16,100}$/.test(k))throw new Problem(428,'ORIGINAL_PROOF_KEY_REQUIRED')
 return k
}
async function actor(req:NextRequest,admin:boolean){
 const a=await authenticateRequest(req)
 if(!a.authenticated||!a.user)throw new Problem(401,'SIGN_IN_REQUIRED')
 if(admin&&a.user.userType!=='admin')throw new Problem(403,'PAYMENT_REVIEWER_REQUIRED')
 return a.user.id
}
async function current(tx:Tx,owner:string,id:string,order:string,admin:boolean){
 const p=await tx.payments.findFirst({where:{id,orderId:order,...(!admin?{order:{buyerId:owner}}:{})},select:{id:true,orderId:true,method:true,status:true,amount:true,transactionId:true,gatewayResponse:true,order:{select:{buyerId:true,orderNumber:true}}}})
 if(!p)throw new Problem(404,'PAYMENT_ATTEMPT_NOT_FOUND')
 let submittedAt:string|null=null
 try{const s=JSON.parse(p.gatewayResponse??'null')?.submittedAt;if(typeof s==='string'&&new Date(s).toISOString()===s)submittedAt=s}catch{/* Historical non-report record. */}
 const accepts=p.status==='pending'&&!!p.transactionId?.trim()&&!!submittedAt&&['mobile_banking','bank_transfer','cod'].includes(p.method)&&p.amount>0&&Number.isSafeInteger(Math.round(p.amount*100))&&Math.abs(p.amount-Math.round(p.amount*100)/100)<=1e-8
 return {p,accepts}
}
function receipt(r:Proof,admin=false){
 const path=admin?'/api/admin/payments/'+encodeURIComponent(r.attemptId)+'/buyer-proof/image':'/api/payments/attempts/'+encodeURIComponent(r.attemptId)+'/proof/image'
 return {id:r.id,attemptId:r.attemptId,orderId:r.orderId,reference:r.referenceAtFiling,method:r.methodAtFiling,amount:r.amountAtFiling,currency:'BDT',note:r.note||null,
  image:r.size?{contentType:'image/jpeg',size:r.size,width:r.width,height:r.height,path:path+'?'+new URLSearchParams({orderId:r.orderId})}:null,
  filedAt:r.createdAt.toISOString(),audience,source:'buyer_supplied_evidence',paymentStatusChanged:false,chargeInitiated:false,settlementConfirmed:false}
}
function orderScope(req:NextRequest){const q=req.nextUrl.searchParams,o=q.get('orderId');if(!present(o)||q.getAll('orderId').length!==1||[...q.keys()].some(k=>k!=='orderId'))throw new Problem(400,'EXACT_ORDER_REQUIRED');return o!}
function same(obj:unknown,keys:string[]):obj is Record<string,unknown>{return !!obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).sort().join('|')===[...keys].sort().join('|')}
async function form(req:Request){
 const type=req.headers.get('content-type')??'',limit=maxFile+32768
 if(!/^multipart\/form-data\s*;/i.test(type))throw new Problem(415,'PROOF_FORM_REQUIRED')
 if(Number(req.headers.get('content-length'))>limit)throw new Problem(413,'PROOF_IMAGE_TOO_LARGE')
 const reader=req.body?.getReader();if(!reader)throw new Problem(422,'PROOF_FORM_REQUIRED')
 const parts:Uint8Array[]=[];let bytes=0
 try{for(;;){const part=await reader.read();if(part.done)break;bytes+=part.value.length;if(bytes>limit){await reader.cancel();throw new Problem(413,'PROOF_IMAGE_TOO_LARGE')}parts.push(part.value)}}finally{reader.releaseLock()}
 const f=await new Response(Buffer.concat(parts),{headers:{'Content-Type':type}}).formData().catch(()=>null)
 if(!f||f.getAll('expected').length!==1||f.getAll('audienceConfirmed').length!==1||f.getAll('note').length>1||f.getAll('file').length>1||[...f.keys()].some(k=>!['expected','audienceConfirmed','note','file'].includes(k)))throw new Problem(422,'INVALID_PROOF_FORM')
 if(f.get('audienceConfirmed')!==audience)throw new Problem(422,'REVIEW_PRIVATE_AUDIENCE')
 let e:unknown;try{e=JSON.parse(String(f.get('expected')))}catch{throw new Problem(422,'INVALID_REVIEW')}
 const fields=['ownerId','orderId','attemptId','status','reference','method','amount','currency']
 if(!same(e,fields)||!present(typeof e.ownerId==='string'?e.ownerId:null)||!present(typeof e.orderId==='string'?e.orderId:null)||!present(typeof e.attemptId==='string'?e.attemptId:null)||typeof e.reference!=='string'||!e.reference.trim()||e.reference.length>256||typeof e.method!=='string'||e.method.length>80||e.status!=='pending'||e.currency!=='BDT'||typeof e.amount!=='number'||!Number.isFinite(e.amount))throw new Problem(422,'INVALID_REVIEW')
 const rawNote=f.get('note')??'',file=f.get('file')
 if(typeof rawNote!=='string'||rawNote.length>600||(!rawNote.trim()&&!file))throw new Problem(422,'NOTE_OR_PRIVATE_IMAGE_REQUIRED')
 const note=rawNote.trim(),review={ownerId:e.ownerId as string,orderId:e.orderId as string,attemptId:e.attemptId as string,status:'pending',reference:e.reference,method:e.method,amount:e.amount,currency:'BDT'}
 let jpeg:Buffer|null=null,width:number|null=null,height:number|null=null,imageHash:string|null=null
 if(file!==null){
  if(typeof file==='string'||!file.size||file.size>maxFile)throw new Problem(422,'INVALID_PROOF_IMAGE')
  const raw=Buffer.from(await file.arrayBuffer());imageHash=digest(raw)
  try{const input=sharp(raw,{limitInputPixels:16_000_000,failOn:'error'}),m=await input.metadata()
   if(!['png','jpeg'].includes(m.format??'')||(m.pages??1)!==1||!m.width||!m.height)throw Error()
   const result=await input.rotate().resize({width:1600,height:1600,fit:'inside',withoutEnlargement:true}).flatten({background:'#ffffff'}).jpeg({quality:82}).toBuffer({resolveWithObject:true})
   if(result.data.length>maxFile)throw Error();jpeg=result.data;width=result.info.width;height=result.info.height
  }catch{throw new Problem(422,'INVALID_PROOF_IMAGE')}
 }
 return {review,note,jpeg,width,height,marker:digest(JSON.stringify({review,note,imageHash,audience}))}
}

export async function getProof(req:NextRequest,id:string,admin=false,image=false){try{
 const owner=await actor(req,admin),order=orderScope(req),k=key(req,false)
 if((admin||image)&&k)throw new Problem(400,'UNEXPECTED_PROOF_KEY')
 if(!present(id))throw new Problem(400,'EXACT_ATTEMPT_REQUIRED')
 const read=await db.$transaction(async tx=>{
  const {p,accepts}=await current(tx,owner,id,order,admin)
  const where={buyerId:p.order.buyerId,attemptId:id,orderId:order,...(k?{requestKey:k}:{})}
  if(image){const r=await tx.paymentAttemptProofs.findFirst({where,select:{image:true}});if(!r?.image)throw new Problem(404,'PROOF_IMAGE_NOT_FOUND');return {image:r.image} as const}
  const r=await tx.paymentAttemptProofs.findFirst({where,select:metadata})
  if(k&&!r)throw new Problem(404,'PROOF_RECEIPT_NOT_FOUND')
  return {data:k?receipt(r!,admin):{ownerId:p.order.buyerId,attemptId:id,orderId:order,orderNumber:p.order.orderNumber,status:p.status,reference:p.transactionId,method:p.method,amount:p.amount,currency:'BDT',canFile:!admin&&accepts&&!r,audience,proof:r?receipt(r,admin):null}} as const
 })
 if('image' in read&&read.image)return new NextResponse(new Uint8Array(read.image),{headers:{'Content-Type':'image/jpeg','Content-Disposition':'inline; filename="payment-proof.jpg"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}})
 return json({success:true,data:'data' in read?read.data:null})
}catch(e){return safe(e)}}
export async function fileProof(req:NextRequest,id:string){try{
 const owner=await actor(req,false),order=orderScope(req),k=key(req,true)!,rl=checkRateLimit(req,'private-payment-proof',20,60_000)
 if(!rl.ok)return rateLimitResponse(rl)
 if(!present(id))throw new Problem(400,'EXACT_ATTEMPT_REQUIRED')
 // Confirm scope before reading image bytes; outcome and state are checked again in the committing transaction.
 await db.$transaction(async tx=>{const v=await current(tx,owner,id,order,false);if(!v.accepts){const old=await tx.paymentAttemptProofs.count({where:{buyerId:owner,attemptId:id,orderId:order,requestKey:k}});if(!old)throw new Problem(409,'ATTEMPT_NOT_ACCEPTING_PROOF')}})
 const f=await form(req)
 if(f.review.ownerId!==owner||f.review.orderId!==order||f.review.attemptId!==id)throw new Problem(409,'REVIEWED_ATTEMPT_CHANGED')
 async function earlier(tx:Tx){const r=await tx.paymentAttemptProofs.findUnique({where:{buyerId_requestKey:{buyerId:owner,requestKey:k}},select:{...metadata,originalIntent:true}});if(!r)return null;if(r.attemptId!==id||r.orderId!==order||r.originalIntent!==f.marker)throw new Problem(409,'PROOF_INTENT_CHANGED');return {data:receipt(r),created:false}}
 try{
  const result=await checkoutTransaction(true,async tx=>{
   const {p,accepts}=await current(tx,owner,id,order,false),prior=await earlier(tx);if(prior)return prior
   if(!accepts||p.transactionId!==f.review.reference||p.amount!==f.review.amount||p.method!==f.review.method)throw new Problem(409,'REVIEWED_ATTEMPT_CHANGED')
   const priorForAttempt=await tx.paymentAttemptProofs.findUnique({where:{attemptId:id},select:{id:true}});if(priorForAttempt)throw new Problem(409,'PROOF_ALREADY_RECORDED')
   const row=await tx.paymentAttemptProofs.create({data:{buyerId:owner,attemptId:id,orderId:order,requestKey:k,originalIntent:f.marker,referenceAtFiling:f.review.reference,methodAtFiling:f.review.method,amountAtFiling:f.review.amount,note:f.note,image:f.jpeg?new Uint8Array(f.jpeg):null,width:f.width,height:f.height,size:f.jpeg?.length??null},select:metadata})
   return {data:receipt(row),created:true}
  });return json({success:true,...result},result.created?201:200)
 }catch(e){if(e instanceof Prisma.PrismaClientKnownRequestError&&e.code==='P2002'){const original=await db.$transaction(tx=>earlier(tx));if(original)return json({success:true,...original});throw new Problem(409,'PROOF_ALREADY_RECORDED')}throw e}
}catch(e){return safe(e)}}
