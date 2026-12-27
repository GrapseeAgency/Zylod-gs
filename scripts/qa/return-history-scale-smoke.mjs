// Ordinary historical return paging and physical receipt after newer procurement activity. Disposable loopback only.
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







 const p=await listing(seller,'older actual purchase',[],{unit:'pcs',bundleSize:25,moq:1,stockQuantity:20})
 const filler=await listing(seller,'synthetic archive purchase',[],{unit:'box',moq:1,stockQuantity:10})
 const order=await buyer('/api/orders/create-direct',{productId:p.id,quantity:2,shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true})
 assert.equal(order.s,201,JSON.stringify(order.j))
 const orderId=order.d.orderId,original=await db.orders.findUniqueOrThrow({where:{id:orderId}})
 const payment=await buyer('/api/orders/'+orderId+'/payment-submit',{method:'bank_transfer',transactionId:'QA-'+randomUUID(),amount:order.d.totalAmount});assert.equal(payment.s,201)
 assert.equal((await admin('/api/admin/payments/'+payment.d.paymentId+'/verify',{action:'verify'})).s,200)
 for(const status of ['confirmed','packed','shipped','delivered'])assert.equal((await seller('/api/supplier/orders/'+orderId,{status,...(status==='shipped'?{trackingNumber:'QA-'+randomUUID()}: {})},'PATCH')).s,200)
 const item=await db.orderItems.findFirstOrThrow({where:{subOrder:{orderId}}})
 const filed=await buyer('/api/orders/'+orderId+'/return',{items:[{itemId:item.id,quantity:1,reason:'Synthetic older unique brass return'}],shippingMethod:'dropoff'});assert.equal(filed.s,200)
 const approved=await admin('/api/admin/returns/'+filed.d.id,{action:'approve',refundAmount:100,note:'Synthetic actual approved ordinary return'},'PATCH');assert.equal(approved.s,200,JSON.stringify(approved.j))
 const old=await db.returnRequests.findUniqueOrThrow({where:{id:filed.d.id}}),line=await db.returnRequestItems.findFirstOrThrow({where:{returnRequestId:old.id}})
 const beforeFill=await seller('/api/seller/returns?status=approved');assert.equal(beforeFill.s,200)
 assert.equal(beforeFill.d.find(r=>r.id===old.id).items[0].purchaseBasis.bundleSize,25)

 // Explicitly seeded, separate historical cardinality records. No provider
 // call, stock allocation, capture or payment is simulated for these rows.
 // The older actual purchase/return above and its snapshots remain intact.
 const stableDate=new Date(old.createdAt.getTime()+1),latestDate=new Date(old.createdAt.getTime()+2)
 const prefix='z-'+tag
 async function historicalRows(start,count,createdAt){
  const orders=[],shipments=[],items=[],requests=[],returned=[]
  for(let n=start;n<start+count;n++){
   const ref=prefix+'-'+String(n).padStart(4,'0')
   orders.push({id:ref+'-order',buyerId:original.buyerId,orderNumber:'QA-ARCHIVE-'+ref,totalAmount:1800,createdAt,placedAt:createdAt})
   shipments.push({id:ref+'-shipment',orderId:ref+'-order',supplierId:p.supplierId,subtotal:1800,status:'delivered',createdAt,updatedAt:createdAt})
   for(let i=0;i<18;i++)items.push({id:ref+'-item-'+i,subOrderId:ref+'-shipment',productId:filler.id,quantity:1,unitPrice:100,totalPrice:100})
   requests.push({id:ref+'-return',buyerId:original.buyerId,orderId:ref+'-order',returnNumber:'QA-RETURN-'+ref,status:'rejected',shippingMethod:'dropoff',estimatedRefund:100,createdAt,updatedAt:createdAt})
   returned.push({id:ref+'-returned',returnRequestId:ref+'-return',orderItemId:ref+'-item-0',quantity:1,reason:'Synthetic archived carton '+n})
  }
  await db.$transaction(async tx=>{
   await tx.orders.createMany({data:orders});await tx.subOrders.createMany({data:shipments});await tx.orderItems.createMany({data:items});await tx.returnRequests.createMany({data:requests});await tx.returnRequestItems.createMany({data:returned})
  })
 }
 await historicalRows(0,60,stableDate)
 const ownCount=await db.orderItems.count({where:{subOrder:{supplierId:p.supplierId}}})
 assert.equal(ownCount,1081)
 const detail=await seller('/api/returns/'+old.id),startSeller=await seller('/api/seller/returns'),startBuyer=await buyer('/api/returns')
 assert.equal(detail.s,200);assert.equal(detail.d.status,'approved')
 assert.equal(startSeller.s,200);assert.equal(startBuyer.s,200)
 const stock=await db.products.findUniqueOrThrow({where:{id:p.id}})
 const receiptBody={note:'Synthetic inspected historical goods physically arrived',restockItems:[{returnItemId:line.id,quantity:1}]}
 const postReceipt=()=>seller('/api/seller/returns/'+old.id+'/confirm-receipt',receiptBody)
 const lookupSeller=await seller('/api/seller/returns?status=approved&q='+encodeURIComponent(old.returnNumber))
 if(process.env.QA_EXPECT_OLD_RETURN_CAP==='1'){
  const receipt=await postReceipt()
  check('prior actual own approved return remained present in detail but disappeared from normal queue and approved reference lookup after 1,080 newer lines',!startSeller.d.some(r=>r.id===old.id)&&lookupSeller.d.length===0)
  check('prior ordinary owner receipt of genuine older return was blocked despite existing approved line and physical declaration',receipt.s===404&&await db.returnReceipts.count({where:{returnRequestId:old.id}})===0,receipt.s)
  check('prior buyer history returned 50 rows with no continuation to older actual return',startBuyer.d.length===50&&!startBuyer.d.some(r=>r.id===old.id)&&!startBuyer.j.pagination)
  console.log('BASELINE TALLY',checks.length,'passed')
 }else{
  const ids=r=>r.d.map(x=>x.id),pagination=r=>r.j.pagination
  const goodPage=(r,total,limit,count)=>r.s===200&&r.d.length===count&&pagination(r).total===total&&pagination(r).limit===limit&&pagination(r).totalPages===Math.ceil(total/limit)
  check('both existing history endpoints retain default 50 but count all 61 real stored request records',goodPage(startSeller,61,50,50)&&goodPage(startBuyer,61,50,50)&&pagination(startSeller).hasMore&&pagination(startBuyer).hasMore&&startSeller.j.meta.scope==='page'&&startSeller.j.meta.count===50&&startSeller.j.meta.sellerShareTotal===5000)
  check('owner approved-reference lookup exposes genuine old original bundle despite 1,080 newer unrelated own lines',goodPage(lookupSeller,1,50,1)&&lookupSeller.d[0].id===old.id&&lookupSeller.d[0].myReceipt===null&&lookupSeller.d[0].items[0].purchaseBasis.bundleSize===25)
  for(const [label,ss,path] of [['buyer',buyer,'/api/returns'],['seller',seller,'/api/seller/returns']]){
   const ref=await ss(path+'?q='+encodeURIComponent(old.returnNumber.toLowerCase())),
    orderRef=await ss(path+'?q='+encodeURIComponent(original.orderNumber)),
    orderKey=await ss(path+'?orderId='+encodeURIComponent(orderId)),
    reason=await ss(path+'?q=older%20unique%20BRASS&status=approved'),
    remaining=await ss(path+'?status=rejected&limit=10')
   check(label+' searches actual old return/order reference, original reason and legacy orderId without truncating histories', [ref,orderRef,orderKey,reason].every(r=>goodPage(r,1,50,1)&&r.d[0].id===old.id)&&goodPage(remaining,60,10,10))
  }
  const buyerFirst=await buyer('/api/returns?limit=10'),sellerFirst=await seller('/api/seller/returns?limit=10')
  const buyerSecond=await buyer('/api/returns?limit=10&page=2'),sellerSecond=await seller('/api/seller/returns?limit=10&page=2')
  const cursorPage=(ss,path,r)=>ss(path+'?limit=10&cursor='+encodeURIComponent(pagination(r).nextCursor))
  const b2=await cursorPage(buyer,'/api/returns',buyerFirst),s2=await cursorPage(seller,'/api/seller/returns',sellerFirst)
  check('stable equal-timestamp id order agrees across numbered/cursor buyer and seller pages',goodPage(b2,61,10,10)&&goodPage(s2,61,10,10)&&JSON.stringify(ids(b2))===JSON.stringify(ids(buyerSecond))&&JSON.stringify(ids(s2))===JSON.stringify(ids(sellerSecond))&&JSON.stringify(ids(b2))===JSON.stringify(ids(s2))&&ids(buyerFirst).every(id=>!ids(b2).includes(id)))
  await historicalRows(60,1,latestDate)
  const b2New=await cursorPage(buyer,'/api/returns',buyerFirst),s2New=await cursorPage(seller,'/api/seller/returns',sellerFirst)
  const fresh=await buyer('/api/returns?limit=10')
  check('new equal-scope insertion ahead of anchor never repeats or skips older matches during continuation',goodPage(b2New,62,10,10)&&goodPage(s2New,62,10,10)&&JSON.stringify(ids(b2New))===JSON.stringify(ids(b2))&&JSON.stringify(ids(s2New))===JSON.stringify(ids(s2))&&fresh.d[0].id===prefix+'-0060-return')
  let cursor=buyerFirst,seen=new Set(ids(buyerFirst))
  while(pagination(cursor).hasMore){cursor=await cursorPage(buyer,'/api/returns',cursor);assert.equal(cursor.s,200);for(const id of ids(cursor)){assert(!seen.has(id));seen.add(id)}}
  check('buyer can continue through all older requests exactly once and reach the actual old approved return',seen.size===61&&seen.has(old.id)&&pagination(cursor).nextCursor===null)
  const empty=await seller('/api/seller/returns?q=no-matching-ordinary-reference')
  check('empty legitimate search returns zero page with truthful count and subtotal',goodPage(empty,0,50,0)&&!pagination(empty).hasMore&&pagination(empty).nextCursor===null&&empty.j.meta.sellerShareTotal===0&&empty.j.meta.scope==='page')
  const still=await db.products.findUniqueOrThrow({where:{id:p.id}})
  check('reads and synthetic archive seeding do not alter old actual inventory, returns, or monetary approval',still.stockQuantity===stock.stockQuantity&&still.soldCount===stock.soldCount&&still.inventoryRevision===stock.inventoryRevision&&(await db.returnRequests.findUniqueOrThrow({where:{id:old.id}})).status==='approved'&&await db.returnReceipts.count()===0&&await db.refunds.count()===0)
  const receipt=await postReceipt(),after=await db.products.findUniqueOrThrow({where:{id:p.id}})
  assert.equal(receipt.s,200,JSON.stringify(receipt.j))
  const postRead=await seller('/api/seller/returns?q='+encodeURIComponent(old.returnNumber)),postBuyer=await buyer('/api/returns?q='+encodeURIComponent(old.returnNumber))
  const row=postRead.d[0],buyerRow=postBuyer.d[0]
  check('actual legitimate historical receipt now restores exactly one original 25-piece bundle, one recorded measurement, no invented money or duplicate stock',receipt.d.itemsRestored===1&&receipt.d.fullyReceived===true&&after.stockQuantity===stock.stockQuantity+1&&after.soldCount===stock.soldCount-1&&after.inventoryRevision===stock.inventoryRevision+1&&row.myReceipt.measurementEvidence==='recorded'&&row.myReceipt.lineMeasurements[0].resellableQuantity===1&&row.myReceipt.lineMeasurements[0].purchaseBasis.bundleSize===25&&buyerRow.receipts[0].lineMeasurements[0].receivedQuantity===1&&await db.refunds.count()===0)
  const twice=await postReceipt(),afterRetry=await db.products.findUniqueOrThrow({where:{id:p.id}})
  check('existing duplicate receipt lifecycle and partial shipment status unchanged',twice.s===409&&afterRetry.stockQuantity===after.stockQuantity&&afterRetry.soldCount===after.soldCount&&afterRetry.inventoryRevision===after.inventoryRevision&&await db.returnReceipts.count({where:{returnRequestId:old.id}})===1&&(await db.subOrders.findUniqueOrThrow({where:{id:item.subOrderId}})).status==='delivered')
  console.log('TALLY',checks.length,'passed')
 }
}catch(error){console.error('RETURN HISTORY SCALE STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
