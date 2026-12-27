// Ordinary actual multi-supplier and returned shipment aggregate status in admin reads; disposable loopback.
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







 const a=await listing(seller,'original mixed seller alpha',[],{unit:'pcs',bundleSize:25,moq:1,stockQuantity:20})
 const b=await listing(secondSeller,'original mixed seller beta',[],{unit:'kg',moq:0.1,stockQuantity:20})
 const checkout={shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true}
 async function place(items){
  const order=await buyer('/api/orders',{...checkout,items});assert.equal(order.s,201,JSON.stringify(order.j))
  const pay=await buyer('/api/orders/'+order.d.orderId+'/payment-submit',{method:'bank_transfer',transactionId:'QA-'+randomUUID(),amount:order.d.totalAmount});assert.equal(pay.s,201)
  assert.equal((await admin('/api/admin/payments/'+pay.d.paymentId+'/verify',{action:'verify'})).s,200)
  return db.orders.findUniqueOrThrow({where:{id:order.d.orderId}})
 }
 async function through(ss,id,states){
  for(const status of states){const response=await ss('/api/supplier/orders/'+id,{status,...(status==='shipped'?{trackingNumber:'QA-'+randomUUID()}: {})},'PATCH');assert.equal(response.s,200,JSON.stringify(response.j))}
 }
 async function claim(order,productId){
  const item=await db.orderItems.findFirstOrThrow({where:{subOrder:{orderId:order.id},productId}})
  const r=await buyer('/api/orders/'+order.id+'/return',{items:[{itemId:item.id,quantity:item.quantity,reason:'Synthetic physically delivered actual return'}],shippingMethod:'dropoff'});assert.equal(r.s,200,JSON.stringify(r.j))
  return {id:r.d.id,item,line:await db.returnRequestItems.findFirstOrThrow({where:{returnRequestId:r.d.id}})}
 }
 async function receive(r,ss){
  const review=await admin('/api/admin/returns/'+r.id,{action:'approve',refundAmount:r.item.totalPrice,note:'Synthetic ordinary approved return; no transfer'},'PATCH');assert.equal(review.s,200,JSON.stringify(review.j))
  const receipt=await ss('/api/seller/returns/'+r.id+'/confirm-receipt',{note:'Synthetic goods inspected',restockItems:[{returnItemId:r.line.id,quantity:r.line.quantity}]});assert.equal(receipt.s,200,JSON.stringify(receipt.j))
  return review.d
 }
 async function reads(o,returnId){
  const [compact,list,returns,analytics]=await Promise.all([
   buyer('/api/orders/my-orders?search='+encodeURIComponent(o.orderNumber)),
   admin('/api/admin/orders?paymentStatus=all&q='+encodeURIComponent(o.orderNumber)),
   admin('/api/admin/returns?q='+encodeURIComponent(returnId)),
   admin('/api/admin/analytics')])
  for(const r of [compact,list,returns,analytics])assert.equal(r.s,200,JSON.stringify(r.j))
  const row=list.d.orders.find(x=>x.id===o.id),returnRow=returns.d.returns.find(x=>x.id===returnId),recent=analytics.d.recentOrders.find(x=>x.id===o.id)
  assert(row&&returnRow&&recent)
  return {buyer:compact.d[0],row,returnRow,recent,counts:analytics.d.counts}
 }
 const mixed=await place([{productId:a.id,quantity:1},{productId:b.id,quantity:1}])
 await through(seller,mixed.id,['confirmed','packed','shipped','delivered'])
 await through(secondSeller,mixed.id,['confirmed','packed','shipped'])
 const r=await claim(mixed,a.id),mid=await reads(mixed,r.id)
 assert.deepEqual(mid.row.subOrders.map(s=>s.status).sort(),['delivered','shipped'])
 assert.equal(mid.buyer.status,'partial')
 const approved=await receive(r,seller)
 await through(secondSeller,mixed.id,['delivered'])
 const later=await reads(mixed,r.id)
 assert.deepEqual(later.row.subOrders.map(s=>s.status).sort(),['delivered','returned'])
 assert.equal(later.buyer.status,'partial')
 const single=await place([{productId:a.id,quantity:1}])
 await through(seller,single.id,['confirmed','packed','shipped','delivered'])
 const sr=await claim(single,a.id);await receive(sr,seller)
 const returned=await reads(single,sr.id),mixedAgain=await reads(mixed,r.id)
 assert.equal(returned.buyer.status,'returned');assert.equal(returned.row.subOrders[0].status,'returned')
 if(process.env.QA_EXPECT_OLD_ADMIN_FULFILLMENT==='1'){
  check('prior admin order, return order context and analytics recent classify a genuine partly delivered order shipped although actual canonical buyer says partial',[mid.row.status,mid.returnRow.order.status,mid.recent.status].every(s=>s==='shipped')&&mid.counts.ordersByStatus.shipped===1&&!mid.row.fulfillmentStatus)
  check('prior admin falsely calls actual mixed delivered/returned and completely returned orders processing, analytics puts both into processing bucket',[later.row.status,later.returnRow.order.status,later.recent.status,returned.row.status,returned.returnRow.order.status,returned.recent.status].every(s=>s==='processing')&&returned.counts.ordersByStatus.processing===2&&!returned.counts.ordersByFulfillmentStatus)
  console.log('BASELINE TALLY',checks.length,'passed')
 }else{
  const exact=(r,status)=>r.buyer.status===status&&r.row.fulfillmentStatus===status&&r.returnRow.order.fulfillmentStatus===status&&r.recent.fulfillmentStatus===status
  check('actual partial delivered/shipped order reads the identical canonical fulfillment status across buyer, admin order, admin return and analytics, while old status stays compatible',exact(mid,'partial')&&mid.row.status==='shipped'&&mid.returnRow.order.status==='shipped'&&mid.recent.status==='shipped'&&mid.counts.ordersByFulfillmentStatus.partial===1&&mid.counts.ordersByStatus.shipped===1&&approved.order.fulfillmentStatus==='partial')
  check('actual mixed returned/delivered order remains partial rather than processing in canonical admin reads, and fully returned order reads returned',exact(later,'partial')&&exact(mixedAgain,'partial')&&exact(returned,'returned')&&later.row.status==='processing'&&returned.row.status==='processing'&&returned.returnRow.order.status==='processing')
  const counts=returned.counts.ordersByFulfillmentStatus
  check('exact analytics counts preserve every original parent order once, genuine partial and returned buckets, no manufactured finance or fulfillment states',counts.partial===1&&counts.returned===1&&Object.values(counts).reduce((a,b)=>a+b,0)===returned.counts.totalOrders&&returned.counts.totalOrders===2&&returned.counts.ordersByStatus.processing===2&&returned.counts.subOrdersByStatus.returned===2&&returned.counts.subOrdersByStatus.delivered===1)
  const state=async()=>JSON.stringify({orders:await db.orders.findMany({orderBy:{id:'asc'},select:{id:true,totalAmount:true,paymentStatus:true,financialSnapshot:true}}),shipments:await db.subOrders.findMany({orderBy:{id:'asc'},select:{id:true,status:true,updatedAt:true}}),stock:await db.products.findMany({orderBy:{id:'asc'},select:{id:true,stockQuantity:true,soldCount:true,inventoryRevision:true}}),receipts:await db.returnReceipts.count(),refunds:await db.refunds.count(),payments:await db.payments.findMany({orderBy:{id:'asc'}})})
  const before=await state();await reads(mixed,r.id);await reads(single,sr.id)
  check('canonical read parity neither writes shipment/receipt/inventory nor changes payment or refund facts',await state()===before&&await db.refunds.count()===0&&returned.row.paymentStatus==='paid'&&returned.returnRow.order.paymentStatus==='paid')
  console.log('TALLY',checks.length,'passed')
 }
}catch(error){console.error('ADMIN FULFILLMENT STATUS STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
