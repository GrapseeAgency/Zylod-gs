// Ordinary same-intent order feedback receipts and cross-route one-review transaction behavior.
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
const admin=session(),seller=session(),secondSeller=session(),buyer=session(),otherBuyer=session(),guest=session()
async function register(role,ss,suffix){const email=role+'-'+suffix+'-'+tag+'@example.invalid';const r=await ss('/api/auth/register',{email,password:pw,authProvider:'email',userType:role,fullName:'Disposable '+suffix,businessName:'Disposable QA',...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})});assert.equal(r.s,201,JSON.stringify(r.j));assert.equal((await ss('/api/auth/login',{email,password:pw})).s,200)}
const getProduct=async id=>(await guest(`/api/products/${id}`)).d
try{
 for(const [r,ss,label] of [['admin',admin,'admin'],['supplier',seller,'seller'],['supplier',secondSeller,'other'],['buyer',buyer,'buyer'],['buyer',otherBuyer,'other-buyer']])await register(r,ss,label)
 const category=await admin('/api/admin/categories',{name:'RFQ SKU fixture '+tag,isActive:true});assert.equal(category.s,201)
 const address=await buyer('/api/addresses',{label:'Local warehouse',addressLine1:'Disposable QA only',city:'Dhaka',district:'Dhaka',postalCode:'1200',country:'Bangladesh'});assert.equal(address.s,201)
 async function listing(ss,label,variants,extra={}){const r=await ss('/api/supplier/products',{name:'QA '+label+' '+tag,description:'Local synthetic catalog SKU',sku:'QA-'+label+'-'+tag,categoryId:category.d.id,unit:'box',moq:5,basePrice:100,stockQuantity:variants.length?variants.reduce((n,v)=>n+v.stockQuantity,0):20,priceTiers:[],images:[],videos:[],variants,...extra});assert.equal(r.s,201,JSON.stringify(r.j));const ap=await admin('/api/admin/products',{productId:r.d.id,action:'approve',reason:'Local QA'},'PATCH');assert.equal(ap.s,200,JSON.stringify(ap.j));return getProduct(r.d.id)}







 const a=await listing(seller,'actual batch received product 1',[],{unit:'box',moq:1,stockQuantity:20})
 const b=await listing(seller,'actual batch received product 2',[],{unit:'box',moq:1,stockQuantity:20})
 const c=await listing(seller,'actual cross-route received product',[],{unit:'box',moq:1,stockQuantity:20})
 const origin=new URL(process.env.QA_REVIEW_SECONDARY_BASE??'')
 assert(origin.protocol==='http:'&&['127.0.0.1','localhost'].includes(origin.hostname)&&origin.origin!==base.origin&&!origin.username&&!origin.password&&!origin.search&&!origin.hash)
 const peer=session(origin.origin),actor=await db.users.findUniqueOrThrow({where:{email:'buyer-buyer-'+tag+'@example.invalid'}})
 assert.equal((await peer('/api/auth/login',{email:actor.email,password:pw})).s,200)
 const checkout={shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true}
 async function received(ids){
  const r=await buyer('/api/orders',{...checkout,items:ids.map(productId=>({productId,quantity:1}))});assert.equal(r.s,201)
  const pay=await buyer('/api/orders/'+r.d.orderId+'/payment-submit',{method:'bank_transfer',transactionId:'QA-'+randomUUID(),amount:r.d.totalAmount});assert.equal(pay.s,201)
  assert.equal((await admin('/api/admin/payments/'+pay.d.paymentId+'/verify',{action:'verify'})).s,200)
  for(const status of ['confirmed','packed','shipped','delivered'])assert.equal((await seller('/api/supplier/orders/'+r.d.orderId,{status,...(status==='shipped'?{trackingNumber:'QA-'+randomUUID()}: {})},'PATCH')).s,200)
  return r.d.orderId
 }
 const intent={overallRating:5,productQuality:5,deliverySpeed:4,supplierCommunication:5,reviewText:'Actual synthetic local batch feedback'}
 const feedback=(id,ss,body=intent)=>ss('/api/orders/'+id+'/feedback',body)
 const rows=async ids=>db.reviews.findMany({where:{buyerId:actor.id,productId:{in:ids},replyToId:null},orderBy:{id:'asc'}})
 const audits=async id=>db.auditLogs.findMany({where:{actorId:actor.id,action:'order_feedback',entityType:'orders',entityId:id}})
 const id=await received([a.id,b.id])
 const pair=await Promise.all([feedback(id,buyer),feedback(id,peer)])
 const fresh=pair.find(r=>r.s===200&&!r.j.replayed),replay=pair.find(r=>r.s===200&&r.j.replayed),actual=await rows([a.id,b.id]),logs=await audits(id)
 check('two independent actual identical order feedback requests return one immutable persisted receipt and replay, one audit and one verified review per product',fresh&&replay&&JSON.stringify(fresh.d)===JSON.stringify(replay.d)&&fresh.d.id===logs[0]?.id&&logs.length===1&&actual.length===2&&actual.every(r=>r.verifiedPurchase)&&fresh.d.createdReviews.every(r=>actual.some(x=>x.id===r.id)),pair.map(r=>[r.s,r.j.replayed]))
 const changed=await feedback(id,peer,{...intent,overallRating:3,reviewText:'Different actual review intent'})
 check('changed already-reviewed batch does not falsely replay or mutate original stored review/audit',changed.s===409&&changed.j.code==='ORDER_FEEDBACK_ALREADY_REVIEWED'&&(await audits(id)).length===1&&JSON.stringify(await rows([a.id,b.id]))===JSON.stringify(actual))
 const cross=await received([c.id])
 const outcomes=await Promise.all([feedback(cross,buyer),peer('/api/reviews',{productId:c.id,rating:5,comment:'Synthetic ordinary alternate review entry'})])
 const own=await rows([c.id]),crossAudit=await audits(cross),product=await db.products.findUniqueOrThrow({where:{id:c.id}})
 check('actual order and catalog feedback entry points racing for same delivered product preserve one genuine verified review, correct aggregate and optional actual order receipt only if created',outcomes.filter(r=>[200,201].includes(r.s)).length===1&&outcomes.some(r=>r.s===409)&&own.length===1&&own[0].verifiedPurchase===true&&product.reviewCount===1&&product.ratingAvg===5&&crossAudit.length===(outcomes[0].s===200?1:0),outcomes.map(r=>r.s))
 console.log('CONCURRENCY TALLY',checks.length,'passed')
}catch(error){console.error('DELIVERED REVIEW CONCURRENCY STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
