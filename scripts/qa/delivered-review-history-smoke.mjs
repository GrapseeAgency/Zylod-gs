// Authentic previous review records retained unchanged by corrected ordinary review workflow.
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







 const a=await listing(seller,'previous delivered order review',[],{unit:'box',moq:1,stockQuantity:20})
 const b=await listing(secondSeller,'previous in-transit order review',[],{unit:'kg',moq:0.1,stockQuantity:20})
 const c=await listing(seller,'previous pending catalog review',[],{unit:'box',moq:1,stockQuantity:20})
 const origin=new URL(process.env.QA_REVIEW_PREVIOUS_BASE??'')
 assert(origin.protocol==='http:'&&['127.0.0.1','localhost'].includes(origin.hostname)&&origin.origin!==base.origin&&!origin.username&&!origin.password&&!origin.search&&!origin.hash)
 const old=session(origin.origin),actor=await db.users.findUniqueOrThrow({where:{email:'buyer-buyer-'+tag+'@example.invalid'}})
 assert.equal((await old('/api/auth/login',{email:actor.email,password:pw})).s,200)
 const checkout={shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true}
 async function place(ids,paid=false){
  const r=await buyer('/api/orders',{...checkout,items:ids.map(productId=>({productId,quantity:1}))});assert.equal(r.s,201)
  if(paid){const pay=await buyer('/api/orders/'+r.d.orderId+'/payment-submit',{method:'bank_transfer',transactionId:'QA-'+randomUUID(),amount:r.d.totalAmount});assert.equal(pay.s,201);assert.equal((await admin('/api/admin/payments/'+pay.d.paymentId+'/verify',{action:'verify'})).s,200)}
  return r.d.orderId
 }
 async function through(ss,id,states){for(const status of states)assert.equal((await ss('/api/supplier/orders/'+id,{status,...(status==='shipped'?{trackingNumber:'QA-'+randomUUID()}: {})},'PATCH')).s,200)}
 const orderId=await place([a.id,b.id],true)
 await through(seller,orderId,['confirmed','packed','shipped','delivered'])
 await through(secondSeller,orderId,['confirmed','packed','shipped'])
 await place([c.id])
 const intent={overallRating:4,productQuality:5,deliverySpeed:4,supplierCommunication:3,reviewTitle:'Previous synthetic review',reviewText:'Actual earlier requested feedback',recommend:true}
 const earlier=await old('/api/orders/'+orderId+'/feedback',intent),generic=await old('/api/reviews',{productId:c.id,rating:3,comment:'Actual earlier pending review'})
 assert.equal(earlier.s,200);assert.equal(generic.s,201);assert.equal(earlier.d.createdReviews.length,2);assert.equal(generic.d.verifiedPurchase,true)
 const snapshot=async()=>JSON.stringify({reviews:await db.reviews.findMany({where:{buyerId:actor.id,productId:{in:[a.id,b.id,c.id]}},orderBy:{id:'asc'}}),audits:await db.auditLogs.findMany({where:{actorId:actor.id,action:'order_feedback',entityId:orderId},orderBy:{id:'asc'}}),rating:await db.products.findMany({where:{id:{in:[a.id,b.id,c.id]}},orderBy:{id:'asc'},select:{id:true,ratingAvg:true,reviewCount:true}})})
 const original=await snapshot(),before=JSON.parse(original)
 assert.equal(before.reviews.length,3);assert(before.reviews.every(r=>r.verifiedPurchase))
 const current=await buyer('/api/orders/'+orderId+'/feedback',intent)
 check('genuine previous feedback audit with no persisted receipt does not become a fabricated new or replayed receipt; actual reviewed delivered product reference returned',current.s===409&&current.j.code==='ORDER_FEEDBACK_ALREADY_REVIEWED'&&current.j.data.existingReviews.length===1&&current.j.data.existingReviews[0].productId===a.id&&current.j.data.unavailableProductIds.includes(b.id)&&current.j.data.existingReviews[0].id===before.reviews.find(r=>r.productId===a.id).id&&await snapshot()===original)
 const refused=await buyer('/api/orders/'+orderId+'/feedback',{...intent,productIds:[b.id]})
 const duplicate=await buyer('/api/reviews',{productId:c.id,rating:4,comment:'Deliberately changed earlier opinion'})
 check('still-transit explicit selection refused and earlier generic duplicate names actual historical review, no retrospective rating or verified marker rewrite',refused.s===422&&duplicate.s===409&&duplicate.j.existingReviewId===generic.d.id&&await snapshot()===original)
 await through(secondSeller,orderId,['delivered'])
 const after=await buyer('/api/orders/'+orderId+'/feedback',intent)
 check('later actual delivery does not create another review of already-reviewed product or rewrite any original historical reviews/audits',after.s===409&&after.j.data.existingReviews.length===2&&after.j.data.unavailableProductIds.length===0&&await snapshot()===original)
 console.log('HISTORICAL TALLY',checks.length,'passed')
}catch(error){console.error('DELIVERED REVIEW HISTORY STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
