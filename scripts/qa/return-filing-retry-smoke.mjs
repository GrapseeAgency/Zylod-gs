// Ordinary partial-return filing retry on actual local delivered order, no real payment or refund.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
const base=new URL(process.env.QA_BASE??'http://127.0.0.1:3147')
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||base.protocol!=='http:'||!['127.0.0.1','localhost'].includes(base.hostname)||base.pathname!=='/'||base.username||base.password||base.search||base.hash||!process.env.ADMIN_BOOTSTRAP_SECRET)throw Error('Fresh disposable fixture, explicit administrator provisioning and loopback API required')
const { PrismaClient }=await import('@prisma/client')
const { realpathSync }=await import('node:fs')
const file=(process.env.DATABASE_URL??'').slice(5)
const root=process.env.GITHUB_ACTIONS==='true' && process.env.RUNNER_TEMP?realpathSync(process.env.RUNNER_TEMP):'/tmp'
if(!file.startsWith(root+'/') || process.env.DATABASE_URL!=='file:'+realpathSync(file))throw Error('An isolated disposable SQLite database is required')
const db=new PrismaClient()
const pw='Local!Qa9-'+randomUUID(),tag=randomUUID(),checks=[]
function check(name,cond,detail=''){checks.push({name,ok:!!cond});console.log(`${cond?'PASS':'FAIL'} ${name} ${typeof detail==='string'?detail:JSON.stringify(detail)}`);assert(cond,name)}
function session(origin=base.origin){let token='';return async(path,body,method=body===undefined?'GET':'POST',extra={})=>{const r=await fetch(origin+path,{method,headers:{...extra,...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:typeof body==='string'?body:JSON.stringify(body),signal:AbortSignal.timeout(95000)});const j=await r.json().catch(()=>({}));if(typeof j.token==='string')token=j.token;return {s:r.status,j,d:j.data??j}}}
const admin=session(),seller=session(),secondSeller=session(),buyer=session(),guest=session()
async function register(role,ss,suffix){const email=role+'-'+suffix+'-'+tag+'@example.invalid';const r=await ss('/api/auth/register',{email,password:pw,authProvider:'email',userType:role,fullName:'Disposable '+suffix,businessName:'Disposable QA',...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})});assert.equal(r.s,201,JSON.stringify(r.j));assert.equal((await ss('/api/auth/login',{email,password:pw})).s,200)}
const getProduct=async id=>(await guest(`/api/products/${id}`)).d
try{
 for(const [r,ss,label] of [['admin',admin,'admin'],['supplier',seller,'seller'],['supplier',secondSeller,'other'],['buyer',buyer,'buyer']])await register(r,ss,label)
 const category=await admin('/api/admin/categories',{name:'RFQ SKU fixture '+tag,isActive:true});assert.equal(category.s,201)
 const address=await buyer('/api/addresses',{label:'Local warehouse',addressLine1:'Disposable QA only',city:'Dhaka',district:'Dhaka',postalCode:'1200',country:'Bangladesh'});assert.equal(address.s,201)
 async function listing(ss,label,variants,extra={}){const r=await ss('/api/supplier/products',{name:'QA '+label+' '+tag,description:'Local synthetic catalog SKU',sku:'QA-'+label+'-'+tag,categoryId:category.d.id,unit:'box',moq:5,basePrice:100,stockQuantity:variants.length?variants.reduce((n,v)=>n+v.stockQuantity,0):20,priceTiers:[],images:[],videos:[],variants,...extra});assert.equal(r.s,201,JSON.stringify(r.j));const ap=await admin('/api/admin/products',{productId:r.d.id,action:'approve',reason:'Local QA'},'PATCH');assert.equal(ap.s,200,JSON.stringify(ap.j));return getProduct(r.d.id)}






 const p=await listing(seller,'return retry weight',[],{unit:'kg',moq:1,stockQuantity:20})
 const order=await buyer('/api/orders/create-direct',{productId:p.id,quantity:5,shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true});assert.equal(order.s,201)
 const payment=await buyer('/api/orders/'+order.d.orderId+'/payment-submit',{method:'bank_transfer',transactionId:'QA-'+randomUUID(),amount:order.d.totalAmount});assert.equal(payment.s,201)
 assert.equal((await admin('/api/admin/payments/'+payment.d.paymentId+'/verify',{action:'verify'})).s,200)
 for(const status of ['confirmed','packed','shipped','delivered']) assert.equal((await seller('/api/supplier/orders/'+order.d.orderId,{status,...(status==='shipped'?{trackingNumber:'QA-'+randomUUID()}: {})},'PATCH')).s,200)
 const item=await db.orderItems.findFirstOrThrow({where:{subOrder:{orderId:order.d.orderId}}})
 const key=randomUUID(),intent={items:[{itemId:item.id,quantity:1,reason:'Synthetic partial return noticed on delivery',comments:'One original kg requested for review.'}],shippingMethod:'dropoff'}
 const file=(payload=intent,k=key,ss=buyer)=>ss('/api/orders/'+order.d.orderId+'/return',payload,'POST',k?{'Idempotency-Key':k}:{})
 if(process.env.QA_RETURN_WINDOW_ONLY==='1'){
  const first=await file();assert.equal(first.s,200,JSON.stringify(first.j))
  const otherIntent=await file(intent,randomUUID())
  check('a different explicit claim while an existing review is pending still observes the original one-active-return rule',otherIntent.s===409&&/already/i.test(otherIntent.j.error??'')&&await db.returnRequests.count({where:{orderId:order.d.orderId}})===1)
  assert.equal((await admin('/api/admin/returns/'+first.d.id,{action:'reject',note:'Synthetic completed review for window fixture'},'PATCH')).s,200)
  const shipment=await db.subOrders.findFirstOrThrow({where:{orderId:order.d.orderId}})
  const delivered=await db.orderTracking.findFirstOrThrow({where:{subOrderId:shipment.id,status:'delivered'},orderBy:{trackedAt:'desc'}})
  await db.orderTracking.update({where:{id:delivered.id},data:{trackedAt:new Date(Date.now()-366*86400000)}})
  const blocked=await file(intent,randomUUID()),replay=await file()
  check('a new intent beyond the existing actual tracked-delivery window is refused, whereas replay of the exact original filing is not a new return',blocked.s===409&&/window expired/i.test(blocked.j.error??'')&&replay.s===200&&replay.j.replayed&&replay.d.id===first.d.id&&replay.d.status==='rejected'&&await db.returnRequests.count({where:{orderId:order.d.orderId}})===1)
  await db.orderTracking.update({where:{id:delivered.id},data:{trackedAt:delivered.trackedAt}})
  check('window verification leaves the real disposable delivered order eligible for a separately intentional future claim without creating one',await db.returnRequests.count({where:{orderId:order.d.orderId,status:{in:['pending','approved']}}})===0&&await db.refunds.count()===0)
  console.log('TALLY',checks.length,'passed existing one-active/window policy; delivered order',order.d.orderId)
 }else{
 const secondary=new URL(process.env.QA_RETURN_SECONDARY_BASE??'')
 assert(secondary.protocol==='http:'&&['127.0.0.1','localhost'].includes(secondary.hostname)&&secondary.pathname==='/'&&!secondary.username&&!secondary.password&&!secondary.search&&!secondary.hash&&secondary.origin!==base.origin,'two actual loopback app processes are required')
 const peer=session(secondary.origin);assert.equal((await peer('/api/auth/login',{email:'buyer-buyer-'+tag+'@example.invalid',password:pw})).s,200)
 const state=async()=>JSON.stringify({stock:await db.products.findUniqueOrThrow({where:{id:p.id},select:{stockQuantity:true,soldCount:true,inventoryRevision:true}}),
  order:await db.orders.findUniqueOrThrow({where:{id:order.d.orderId},select:{totalAmount:true,paymentStatus:true,financialSnapshot:true}}),
  payments:await db.payments.findMany({where:{orderId:order.d.orderId},orderBy:{id:'asc'},select:{id:true,amount:true,status:true}}),refunds:await db.refunds.count()})
 const original=await state()
 const both=await Promise.all([file(),file(intent,key,peer)])
 assert(both.every(r=>r.s===200),JSON.stringify(both))
 const first=both.find(r=>!r.j.replayed),replayed=both.find(r=>r.j.replayed)
 check('parallel exact explicit retry creates one actual pending claim, its original receipt and one audit; matching response replays same id/items',
  Boolean(first&&replayed)&&first.d.id===replayed.d.id&&JSON.stringify(replayed.j.filingReceipt)===JSON.stringify(first.d)&&await db.returnRequests.count({where:{orderId:order.d.orderId}})===1&&await db.auditLogs.count({where:{entityId:first.d.id,action:'order_return_request'}})===1)
 const immediate=await file(intent,key,peer)
 check('immediate same-intent retry returns original filing instead of an already-open conflict',immediate.s===200&&immediate.j.replayed&&immediate.d.id===first.d.id&&immediate.d.status==='pending')
 const changed=await file({...intent,items:[{...intent.items[0],quantity:2}]})
 check('same key with a different explicit original order quantity cannot silently create or reuse a different claim',changed.s===409&&await db.returnRequests.count({where:{orderId:order.d.orderId}})===1)
 const reject=id=>admin('/api/admin/returns/'+id,{action:'reject',note:'Disposable review decision; no actual refund or transfer'},'PATCH')
 assert.equal((await reject(first.d.id)).s,200)
 const delayed=await file()
 check('delayed matching retry after actual admin rejection returns the same claim with truthful rejected status, exact original pending acknowledgement, no new return',delayed.s===200&&delayed.j.replayed&&delayed.d.id===first.d.id&&delayed.d.status==='rejected'&&delayed.j.filingReceipt.status==='pending'&&JSON.stringify(delayed.j.filingReceipt)===JSON.stringify(first.d)&&await db.returnRequests.count({where:{orderId:order.d.orderId}})===1)
 const before=await state()
 const excess=await file({...intent,items:[{...intent.items[0],quantity:1.230000001}]},randomUUID())
 const raw=JSON.stringify({...intent,items:[{...intent.items[0],quantity:'TOKEN'}]}).replace('"TOKEN"','1.23000000000000001')
 const hidden=await file(raw,randomUUID(),peer)
 check('new explicitly unsupported return quantities do not silently round, even when the original JSON token loses excess digits in Number()',excess.s===400&&hidden.s===400&&await db.returnRequests.count({where:{orderId:order.d.orderId}})===1&&await state()===before)
 const separate=await file(intent,null)
 check('after a terminal rejection, deliberate unkeyed same-text partial claim remains a separate valid filing (no content-based dedup policy)',separate.s===200&&!separate.j.replayed&&separate.d.id!==first.d.id&&await db.returnRequests.count({where:{orderId:order.d.orderId}})===2)
 assert.equal((await reject(separate.d.id)).s,200)
 const newKey=randomUUID(),newIntent=await file(intent,newKey,peer)
 assert.equal(newIntent.s,200,JSON.stringify(newIntent.j));assert.notEqual(newIntent.d.id,first.d.id)
 const review=await admin('/api/admin/returns/'+newIntent.d.id,{action:'approve',refundAmount:80,note:'Synthetic changed approval amount; no transfer done'},'PATCH');assert.equal(review.s,200,JSON.stringify(review.j))
 const omit={...intent,items:[{itemId:item.id,reason:intent.items[0].reason,comments:intent.items[0].comments}]}
 const current=await file(omit,newKey,peer)
 check('deliberately new key creates separate claim; valid old omitted quantity has same one-unit intent and replay reports actual latest approved amount with immutable original estimate',current.s===200&&current.j.replayed&&current.d.id===newIntent.d.id&&current.d.status==='approved'&&current.d.estimatedRefund===80&&current.j.filingReceipt.estimatedRefund===100&&current.j.filingReceipt.status==='pending'&&await db.returnRequests.count({where:{orderId:order.d.orderId}})===3)
 check('filing/replay neither creates a refund nor mutates delivered order price, payment or actual stock',await state()===original&&await db.refunds.count()===0)
 console.log('TALLY',checks.length,'passed with two independent application processes')

 }
}catch(error){console.error('RETURN FILING RETRY STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
