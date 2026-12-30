// Existing buyer returns and explicitly synthetic transfer records. Never use this script against real data, funds, or external providers.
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
const admin=session(),seller=session(),buyer=session(),guest=session()
async function register(role,ss,suffix){const email=role+'-'+suffix+'-'+tag+'@example.invalid';const r=await ss('/api/auth/register',{email,password:pw,authProvider:'email',userType:role,fullName:'Disposable '+suffix,businessName:'Disposable QA',...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})});assert.equal(r.s,201,JSON.stringify(r.j));assert.equal((await ss('/api/auth/login',{email,password:pw})).s,200)}
const getProduct=async id=>(await guest(`/api/products/${id}`)).d
try{
 for(const [r,ss,label] of [['admin',admin,'admin'],['supplier',seller,'seller'],['buyer',buyer,'buyer']])await register(r,ss,label)
 const category=await admin('/api/admin/categories',{name:'RFQ SKU fixture '+tag,isActive:true});assert.equal(category.s,201)
 const address=await buyer('/api/addresses',{label:'Local warehouse',addressLine1:'Disposable QA only',city:'Dhaka',district:'Dhaka',postalCode:'1200',country:'Bangladesh'});assert.equal(address.s,201)
 async function listing(ss,label,variants,extra={}){const r=await ss('/api/supplier/products',{name:'QA '+label+' '+tag,description:'Local synthetic catalog SKU',sku:'QA-'+label+'-'+tag,categoryId:category.d.id,unit:'box',moq:5,basePrice:100,stockQuantity:variants.length?variants.reduce((n,v)=>n+v.stockQuantity,0):20,priceTiers:[],images:[],videos:[],variants,...extra});assert.equal(r.s,201,JSON.stringify(r.j));const ap=await admin('/api/admin/products',{productId:r.d.id,action:'approve',reason:'Local QA'},'PATCH');assert.equal(ap.s,200,JSON.stringify(ap.j));return getProduct(r.d.id)}


 const p=await listing(seller,'notice goods',[],{unit:'kg',moq:1})
 async function makeReturn(){
 const placed=await buyer('/api/orders',{shippingAddressId:address.d.id,paymentMethod:"bank_transfer",acceptSeparateShipping:true,items:[{productId:p.id,quantity:2}]},'POST',{'Idempotency-Key':randomUUID()})
 assert.equal(placed.s,201,JSON.stringify(placed.j))
 const orderId=placed.d.orderId,order=await db.orders.findUniqueOrThrow({where:{id:orderId}}),buyerId=order.buyerId
 const sub=await db.subOrders.findFirstOrThrow({where:{orderId}}),line=await db.orderItems.findFirstOrThrow({where:{subOrderId:sub.id}})
 await db.orders.update({where:{id:orderId},data:{paymentStatus:'paid'}})
 await db.subOrders.update({where:{id:sub.id},data:{status:'delivered'}})
 await db.payments.create({data:{orderId,method:'cash',amount:order.totalAmount,status:'success',transactionId:'NONTRANSFER-QA-'+randomUUID()}})
 await db.escrowAccounts.create({data:{orderId,buyerId,supplierId:sub.supplierId,amount:order.totalAmount,status:'held'}})
 const filed=await buyer('/api/orders/'+orderId+'/return',{items:[{itemId:line.id,quantity:1,reason:'Synthetic fixture return'}],shippingMethod:'dropoff'})
 assert([200,201].includes(filed.s),JSON.stringify(filed.j));const returnId=filed.d.id
  return {orderId,buyerId,sub,returnId}
 }
 const {orderId,buyerId,sub,returnId}=await makeReturn()
 const rev=await admin('/api/admin/returns/'+returnId,{action:'approve',note:'Local fixture only'},'PATCH');assert.equal(rev.s,200,JSON.stringify(rev.j))
 const list=async()=>{const l=await buyer('/api/notifications?types=payment&limit=100');assert.equal(l.s,200);return l.d}
 const notices=async()=>{return (await list()).filter(n=>n.title==='External refund recorded'||n.title==='Return reviewed and approved')}
 const review=(await notices()).find(n=>n.title==='Return reviewed and approved');assert(review)
 const amount=7.25,refund=async()=>{const r=await admin('/api/admin/returns/'+returnId+'/refund',{amount,method:'cash',reference:'SYNTHETIC-ONLY-'+randomUUID(),transferEvidence:{amount,settledAt:new Date().toISOString(),statementLocator:'SYNTHETIC-NO-TRANSFER-'+randomUUID(),beneficiaryConfirmed:true,completedExternally:true},allocations:[{supplierId:sub.supplierId,source:'held_seller_proceeds',amount}],fundingSourceConfirmed:true});assert([200,201].includes(r.s),JSON.stringify(r.j));return r.j.refund.id}
 const first=await refund(),second=await refund(),all=await notices()
 const detail=async id=>{const r=await buyer('/api/notifications/'+id);assert.equal(r.s,200);return r.d}
 if(process.env.QA_REFUND_NOTICE_BASELINE==='1'){
  check('old review and two actual mock refund events all put the return ID in the ordinary order slot, no exact refund target',all.length===3&&all.every(n=>n.relatedId===returnId&&!n.refundTarget)&&!(await detail(review.id)).refundTarget)
 }else{
  const expected={kind:'return',orderId,returnId,evidence:'recorded'}
  check('review points at the correct return, never claims approval as payment',review.relatedId===orderId&&JSON.stringify(review.refundTarget)===JSON.stringify(expected)&&!review.refundTarget.refundId,review.refundTarget)
  const pay=all.filter(n=>n.title==='External refund recorded');check('two same-amount partial records for one return retain two distinct exact refund IDs',pay.length===2&&pay.every(n=>n.relatedId===orderId&&n.refundTarget?.kind==='refund'&&n.refundTarget?.returnId===returnId&&n.refundTarget?.orderId===orderId&&n.refundTarget?.evidence==='recorded')&&new Set(pay.map(n=>n.refundTarget.refundId)).size===2&&[first,second].every(id=>pay.some(n=>n.refundTarget.refundId===id)))
  let agrees=true;for(const n of all){const full=await detail(n.id);agrees &&= JSON.stringify(full.refundTarget)===JSON.stringify(n.refundTarget)}check('authenticated list and detail agree on all three original targets',agrees)
  const archive=await buyer('/api/returns/'+returnId);check('typed destination resolves actual return with both matching processed rows, no inferred bank arrival',archive.s===200&&archive.d.orderId===orderId&&[first,second].every(id=>archive.d.refunds.some(f=>f.id===id&&f.status==='processed'&&f.amount===7.25)))
  const old=await db.notifications.create({data:{userId:buyerId,type:'payment',title:'Synthetic legacy copy',body:'Description is not a destination.',relatedEntityId:returnId}})
  const ordinary=await db.notifications.create({data:{userId:buyerId,type:'payment',title:'External refund recorded',body:'Copy is not evidence.',relatedEntityId:orderId}})
  check('ordinary payment and bare legacy return notices are not claimed as recorded refund receipts',(await detail(old.id)).refundTarget===null&&(await detail(ordinary.id)).refundTarget===null)
  const unavailable=await db.notifications.create({data:{userId:buyerId,type:'payment',title:'Synthetic unavailable record',body:'No receipt to invent',relatedEntityId:orderId,relatedReturnId:returnId,relatedRefundId:'missing-synthetic-'+tag}})
  check('an explicitly referenced missing receipt is notice-only, not a substitute successful transfer',(await detail(unavailable.id)).refundTarget?.kind==='notice_only')
  const {returnId:rejectId,orderId:rejectOrderId}=await makeReturn()
  assert.equal((await admin('/api/admin/returns/'+rejectId,{action:'reject',note:'Fixture decision only'},'PATCH')).s,200)
  const denied=(await list()).find(n=>n.title==='Return rejected');check('rejection points to its own return and no refundId',denied?.refundTarget?.kind==='return'&&denied.refundTarget.returnId===rejectId&&denied.refundTarget.orderId===rejectOrderId&&!denied.refundTarget.refundId)
 }
 console.log(checks.length+' recorded return/refund notice checks passed; no live transfer or provider.')
}catch(e){console.error(e);process.exitCode=1}finally{await db.$disconnect()}
