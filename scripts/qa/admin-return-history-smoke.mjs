// Ordinary admin review archive and original pending return: actual local review, synthetic history cardinality.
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







 const p=await listing(seller,'actual admin review bundle',[],{unit:'pcs',bundleSize:25,moq:1,stockQuantity:20})
 const filler=await listing(seller,'synthetic admin archive cartons',[],{unit:'box',moq:1,stockQuantity:10})
 const order=await buyer('/api/orders/create-direct',{productId:p.id,quantity:2,shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true});assert.equal(order.s,201)
 const orderId=order.d.orderId,original=await db.orders.findUniqueOrThrow({where:{id:orderId}})
 const payment=await buyer('/api/orders/'+orderId+'/payment-submit',{method:'bank_transfer',transactionId:'QA-'+randomUUID(),amount:order.d.totalAmount});assert.equal(payment.s,201)
 assert.equal((await admin('/api/admin/payments/'+payment.d.paymentId+'/verify',{action:'verify'})).s,200)
 for(const status of ['confirmed','packed','shipped','delivered'])assert.equal((await seller('/api/supplier/orders/'+orderId,{status,...(status==='shipped'?{trackingNumber:'QA-'+randomUUID()}: {})},'PATCH')).s,200)
 const item=await db.orderItems.findFirstOrThrow({where:{subOrder:{orderId}}})
 const filed=await buyer('/api/orders/'+orderId+'/return',{items:[{itemId:item.id,quantity:1,reason:'Synthetic actual older pending zinc review'}],shippingMethod:'dropoff'});assert.equal(filed.s,200)
 const old=await db.returnRequests.findUniqueOrThrow({where:{id:filed.d.id}})
 const initially=await admin('/api/admin/returns?status=pending&take=100')
 assert.equal(initially.s,200);assert.equal(initially.d.returns[0].id,old.id)
 const stableDate=new Date(old.createdAt.getTime()+1),latestDate=new Date(old.createdAt.getTime()+2),prefix='z-'+tag
 // Independent historical cardinality fixtures, no external purchase,
 // payment, provider or actual deposit simulated for these records.
 async function historicalRows(start,count,createdAt,status='pending'){
  const orders=[],shipments=[],items=[],requests=[],returned=[]
  for(let n=start;n<start+count;n++){
   const ref=prefix+'-'+String(n).padStart(4,'0')
   orders.push({id:ref+'-order',buyerId:original.buyerId,orderNumber:'QA-ARCHIVE-'+ref,totalAmount:100,createdAt,placedAt:createdAt})
   shipments.push({id:ref+'-shipment',orderId:ref+'-order',supplierId:p.supplierId,subtotal:100,status:'delivered',createdAt,updatedAt:createdAt})
   items.push({id:ref+'-item',subOrderId:ref+'-shipment',productId:filler.id,quantity:1,unitPrice:100,totalPrice:100})
   requests.push({id:ref+'-return',buyerId:original.buyerId,orderId:ref+'-order',returnNumber:'QA-RETURN-'+ref,status,shippingMethod:'dropoff',estimatedRefund:100,createdAt,updatedAt:createdAt})
   returned.push({id:ref+'-returned',returnRequestId:ref+'-return',orderItemId:ref+'-item',quantity:1,reason:'Synthetic archived carton '+n})
  }
  await db.$transaction(async tx=>{
   await tx.orders.createMany({data:orders});await tx.subOrders.createMany({data:shipments});await tx.orderItems.createMany({data:items});await tx.returnRequests.createMany({data:requests});await tx.returnRequestItems.createMany({data:returned})
  })
 }
 await historicalRows(0,210,stableDate)
 await historicalRows(210,3,stableDate,'rejected')
 const queue=await admin('/api/admin/returns?status=pending')
 const max=await admin('/api/admin/returns?status=pending&take=200')
 const exact=await admin('/api/admin/returns?status=pending&q='+encodeURIComponent(old.returnNumber))
 const buyerCurrent=await buyer('/api/returns/'+old.id)
 assert.equal(buyerCurrent.s,200);assert.equal(buyerCurrent.d.status,'pending')
 assert.equal(queue.s,200);assert.equal(max.s,200);assert.equal(exact.s,200)
 if(process.env.QA_EXPECT_OLD_ADMIN_RETURN_CAP==='1'){
  check('prior actual admin queue reports 211 open reviews but default and maximum existing take omit actual older pending entry',queue.d.counts.pending===211&&queue.d.counts.total===214&&queue.d.returns.length===100&&max.d.returns.length===200&&!max.d.returns.some(r=>r.id===old.id))
  check('prior reference search is ignored and no cursor/page can reach the old actual request',!exact.d.returns.some(r=>r.id===old.id)&&exact.d.returns.length===100&&!exact.j.pagination)
  console.log('BASELINE TALLY',checks.length,'passed')
 }else{
  const path='/api/admin/returns',ids=r=>r.d.returns.map(row=>row.id),page=r=>r.j.pagination
  const good=(r,total,limit,count)=>r.s===200&&r.d.returns.length===count&&page(r).total===total&&page(r).limit===limit&&page(r).totalPages===Math.ceil(total/limit)
  const stats=(r,pending=211)=>r.d.counts.pending===pending&&r.d.counts.rejected===3&&r.d.counts.total===pending+3
  check('existing default100/max200 retained while global status counts and matching page totals are real',good(queue,211,100,100)&&good(max,211,200,200)&&stats(queue)&&stats(max)&&page(max).hasMore&&typeof page(max).nextCursor==='string')
  const remaining=await admin(path+'?status=pending&take=200&cursor='+encodeURIComponent(page(max).nextCursor))
  check('actual earlier pending review is reachable by continuation without duplicate or fabricated rows',good(remaining,211,200,11)&&ids(remaining).includes(old.id)&&ids(remaining).every(id=>!ids(max).includes(id))&&!page(remaining).hasMore&&page(remaining).nextCursor===null)
  const byOrder=await admin(path+'?q='+encodeURIComponent(original.orderNumber.toLowerCase())),byReason=await admin(path+'?q=older%20pending%20ZINC'),byOrderId=await admin(path+'?orderId='+encodeURIComponent(orderId))
  check('exact actual return/order reference, original reason and orderId lookup find older review with persisted original bundle basis, and counts remain whole queue',[exact,byOrder,byReason,byOrderId].every(r=>good(r,1,100,1)&&stats(r)&&r.d.returns[0].id===old.id&&r.d.returns[0].items[0].purchaseBasis.bundleSize===25&&r.d.returns[0].refunds.length===0))
  const start=await admin(path+'?status=pending&take=10'),numbered=await admin(path+'?status=pending&take=10&page=2')
  const more=()=>admin(path+'?status=pending&take=10&cursor='+encodeURIComponent(page(start).nextCursor))
  const firstMore=await more()
  check('stable equal timestamp newest-first pages agree with cursor selection',good(start,211,10,10)&&good(firstMore,211,10,10)&&JSON.stringify(ids(firstMore))===JSON.stringify(ids(numbered))&&ids(firstMore).every(id=>!ids(start).includes(id)))
  await historicalRows(213,1,latestDate)
  const secondMore=await more(),fresh=await admin(path+'?status=pending&take=10')
  check('later pending archival insert ahead of anchor leaves prior continuation exact',good(secondMore,212,10,10)&&stats(secondMore,212)&&JSON.stringify(ids(secondMore))===JSON.stringify(ids(firstMore))&&fresh.d.returns[0].id===prefix+'-0213-return')
  const empty=await admin(path+'?q=no-existing-ordinary-return-reference'),rejected=await admin(path+'?status=rejected&take=10')
  check('empty search and actual rejected tab preserve whole queue counts, honest zero and matching statuses',good(empty,0,100,0)&&stats(empty,212)&&page(empty).nextCursor===null&&good(rejected,3,10,3)&&stats(rejected,212)&&rejected.d.returns.every(r=>r.status==='rejected')&&Array.isArray(rejected.d.dataNotes))
  const readSnapshot=async()=>JSON.stringify({order:await db.orders.findUniqueOrThrow({where:{id:orderId},select:{paymentStatus:true,totalAmount:true,financialSnapshot:true}}),stock:await db.products.findUniqueOrThrow({where:{id:p.id},select:{stockQuantity:true,soldCount:true,inventoryRevision:true}}),payments:await db.payments.findMany({where:{orderId}}),refundCount:await db.refunds.count(),receipts:await db.returnReceipts.count()})
  const before=await readSnapshot();await admin(path+'?q='+encodeURIComponent(old.returnNumber))
  assert.equal(await readSnapshot(),before)
  const decided=await admin('/api/admin/returns/'+old.id,{action:'approve',refundAmount:100,note:'Synthetic actual original pending return reviewed'},'PATCH')
  assert.equal(decided.s,200,JSON.stringify(decided.j))
  const approved=await admin(path+'?status=approved&q='+encodeURIComponent(old.returnNumber)),left=await admin(path+'?status=pending&q='+encodeURIComponent(old.returnNumber))
  check('ordinary actual review can now use recovered original request; resulting approval moves tabs and preserves payment, refund ledger, receipt and stock facts',good(approved,1,100,1)&&approved.d.returns[0].status==='approved'&&approved.d.returns[0].estimatedRefund===100&&approved.d.counts.approved===1&&approved.d.counts.pending===211&&approved.d.counts.total===215&&good(left,0,100,0)&&await readSnapshot()===before&&await db.refunds.count()===0)
  console.log('TALLY',checks.length,'passed')
 }
}catch(error){console.error('ADMIN RETURN ARCHIVE STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
