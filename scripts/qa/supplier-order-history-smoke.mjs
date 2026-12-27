// Ordinary seller fulfillment queue history and exact mixed original purchase terms; disposable loopback.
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







 const a=await listing(seller,'actual original 25-piece bundle',[],{unit:'pcs',bundleSize:25,moq:1,stockQuantity:20})
 const b=await listing(seller,'actual original 50-piece bundle',[],{unit:'pcs',bundleSize:50,moq:1,stockQuantity:20})
 const c=await listing(seller,'actual original measured copper',[],{unit:'kg',moq:0.1,stockQuantity:10})
 const d=await listing(seller,'actual original measured brass',[],{unit:'kg',moq:0.1,stockQuantity:10})
 const filler=await listing(seller,'synthetic archive carton',[],{unit:'box',moq:1,stockQuantity:10})
 const purchase=await buyer('/api/orders',{items:[{productId:a.id,quantity:2},{productId:b.id,quantity:3},{productId:c.id,quantity:0.1},{productId:d.id,quantity:0.2}],shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true})
 assert.equal(purchase.s,201,JSON.stringify(purchase.j))
 const orderId=purchase.d.orderId,original=await db.orders.findUniqueOrThrow({where:{id:orderId}})
 const shipment=await db.subOrders.findFirstOrThrow({where:{orderId,supplierId:a.supplierId}})
 const payment=await buyer('/api/orders/'+orderId+'/payment-submit',{method:'bank_transfer',transactionId:'QA-'+randomUUID(),amount:purchase.d.totalAmount});assert.equal(payment.s,201)
 assert.equal((await admin('/api/admin/payments/'+payment.d.paymentId+'/verify',{action:'verify'})).s,200)
 const before=await seller('/api/supplier/orders?status=pending'),real=before.j.orders.find(o=>o.orderId===orderId)
 assert.equal(before.s,200);assert(real);assert.equal(real.items.length,4)
 assert.equal(real.status,'pending');assert.equal(real.paymentStatus,'paid')
 const stableDate=new Date(shipment.createdAt.getTime()+1),latestDate=new Date(shipment.createdAt.getTime()+2),prefix='z-'+tag
 // Distinct historical cardinality records explicitly seeded locally;
 // never external orders, provider bookings, deposits or stock movements.
 async function historicalRows(start,count,createdAt){
  const orders=[],shipments=[],items=[]
  for(let n=start;n<start+count;n++){
   const ref=prefix+'-'+String(n).padStart(4,'0')
   orders.push({id:ref+'-order',buyerId:original.buyerId,orderNumber:'QA-ARCHIVE-'+ref,totalAmount:100,createdAt,placedAt:createdAt})
   shipments.push({id:ref+'-shipment',orderId:ref+'-order',supplierId:a.supplierId,subtotal:100,status:'pending',createdAt,updatedAt:createdAt})
   items.push({id:ref+'-item',subOrderId:ref+'-shipment',productId:filler.id,quantity:1,unitPrice:100,totalPrice:100})
  }
  await db.$transaction(async tx=>{await tx.orders.createMany({data:orders});await tx.subOrders.createMany({data:shipments});await tx.orderItems.createMany({data:items})})
 }
 await historicalRows(0,105,stableDate)
 const detail=await seller('/api/supplier/orders/'+orderId),queue=await seller('/api/supplier/orders?status=pending'),lookup=await seller('/api/supplier/orders?status=pending&q='+encodeURIComponent(original.orderNumber))
 assert.equal(detail.s,200);assert.equal(detail.d.subOrders[0].status,'pending')
 assert.equal(queue.s,200);assert.equal(lookup.s,200)
 if(process.env.QA_EXPECT_OLD_SUPPLIER_ORDER_CAP==='1'){
  check('actual older paid fulfillment shipment remains in detail but unseen by oldest queue after 105 newer same-status records; q ignored and no continuation',queue.j.orders.length===100&&!queue.j.orders.some(o=>o.orderId===orderId)&&!lookup.j.orders.some(o=>o.orderId===orderId)&&!lookup.j.pagination)
  check('legacy summary merges two nonidentical bundle sizes and measured kg into a misleading numerical quantity, despite exact original line terms',real.moqPackCount===5.3&&real.items.some(i=>i.purchaseBasis?.bundleSize===25)&&real.items.some(i=>i.purchaseBasis?.bundleSize===50)&&real.items.some(i=>i.purchaseBasis?.baseUnit==='kg')&&!real.purchaseQuantitySummary)
  console.log('BASELINE TALLY',checks.length,'passed')
 }else{
  const path='/api/supplier/orders',ids=r=>r.j.orders.map(row=>row.id),page=r=>r.j.pagination
  const good=(r,total,limit,count)=>r.s===200&&r.j.orders.length===count&&page(r).total===total&&page(r).limit===limit&&page(r).totalPages===Math.ceil(total/limit)
  check('existing default100 and real status filter remain; added total and cursor cover all 106 own pending shipments',good(queue,106,100,100)&&page(queue).hasMore&&typeof page(queue).nextCursor==='string')
  const byId=await seller(path+'?q='+encodeURIComponent(orderId)),byShipment=await seller(path+'?q='+encodeURIComponent(shipment.id)),byOrder=await seller(path+'?orderId='+encodeURIComponent(orderId)),byNumber=await seller(path+'?q='+encodeURIComponent(original.orderNumber.toLowerCase()))
  const byBuyerName=await seller(path+'?q='+encodeURIComponent(real.buyerName)),byCompany=await seller(path+'?q='+encodeURIComponent(real.buyerCompanyName))
  check('exact actual parent order/shipment IDs and references, and existing visible name/company search, locate older paid pending shipment beyond original 100',[lookup,byId,byShipment,byOrder,byNumber].every(r=>good(r,1,100,1)&&r.j.orders[0].id===shipment.id&&r.j.orders[0].orderId===orderId&&r.j.orders[0].paymentStatus==='paid')&&good(byBuyerName,106,100,100)&&good(byCompany,106,100,100))
  const row=lookup.j.orders[0],summary=row.purchaseQuantitySummary
  const group=(unit,bundleSize)=>summary.groups.find(g=>g.unit===unit&&g.bundleSize===bundleSize)
  check('truthful exact quantity summary groups only equal original unit and pack basis: two 25-piece packs, three 50-piece packs, 0.3kg from two measured lines',summary.lineCount===4&&summary.unaggregatedLineCount===0&&summary.groups.length===3&&group('bundle',25).quantity==='2'&&group('bundle',25).lineCount===1&&group('bundle',50).quantity==='3'&&group('kg',null).quantity==='0.3'&&group('kg',null).lineCount===2&&row.moqPackCount===5.3&&row.items.length===4)
  const noBasis=queue.j.orders[0].purchaseQuantitySummary
  check('older rows without immutable purchasing basis keep their actual individual quantity and explicit unaggregated count, no guessed current unit',noBasis.lineCount===1&&noBasis.unaggregatedLineCount===1&&noBasis.groups.length===0&&queue.j.orders[0].items[0].quantity===1&&queue.j.orders[0].items[0].purchaseBasis===null)
  const next=await seller(path+'?status=pending&cursor='+encodeURIComponent(page(queue).nextCursor))
  check('default continuation reaches actual historic shipment once, preserves original selected lines',good(next,106,100,6)&&ids(next).includes(shipment.id)&&ids(next).every(id=>!ids(queue).includes(id))&&!page(next).hasMore)
  const small=await seller(path+'?status=pending&limit=10'),numbered=await seller(path+'?status=pending&limit=10&page=2')
  const more=()=>seller(path+'?status=pending&limit=10&cursor='+encodeURIComponent(page(small).nextCursor))
  const c2=await more()
  check('same-time shipments have stable numbered and cursor order without repetition',good(c2,106,10,10)&&JSON.stringify(ids(c2))===JSON.stringify(ids(numbered))&&ids(c2).every(id=>!ids(small).includes(id)))
  await historicalRows(105,1,latestDate)
  const continued=await more(),fresh=await seller(path+'?status=pending&limit=10')
  check('new shipment ahead of anchor does not displace older continuation',good(continued,107,10,10)&&JSON.stringify(ids(continued))===JSON.stringify(ids(c2))&&fresh.j.orders[0].id===prefix+'-0105-shipment')
  const empty=await seller(path+'?q=no-existing-synthetic-order-reference')
  check('legitimate unmatched exact search is a truthful empty list and null continuation',good(empty,0,100,0)&&!page(empty).hasMore&&page(empty).nextCursor===null)
  const snapshot=async()=>JSON.stringify({stock:await db.products.findMany({where:{id:{in:[a.id,b.id,c.id,d.id]}},orderBy:{id:'asc'},select:{id:true,stockQuantity:true,soldCount:true,inventoryRevision:true}}),order:await db.orders.findUniqueOrThrow({where:{id:orderId},select:{paymentStatus:true,totalAmount:true,financialSnapshot:true}}),payments:await db.payments.findMany({where:{orderId}}),refunds:await db.refunds.count()})
  const prior=await snapshot();await seller(path+'?q='+encodeURIComponent(shipment.id));assert.equal(await snapshot(),prior)
  const confirmed=await seller('/api/supplier/orders/'+orderId,{status:'confirmed'},'PATCH');assert.equal(confirmed.s,200,JSON.stringify(confirmed.j))
  const now=await seller(path+'?status=confirmed&q='+encodeURIComponent(shipment.id)),noLonger=await seller(path+'?status=pending&q='+encodeURIComponent(shipment.id))
  check('actual original fulfillment action still uses the parent order and its real shipment status; queue follows it without changing stock or financial terms',good(now,1,100,1)&&now.j.orders[0].status==='confirmed'&&good(noLonger,0,100,0)&&await snapshot()===prior)
  const tracking='QA-'+randomUUID()
  assert.equal((await seller('/api/supplier/orders/'+orderId,{status:'packed'},'PATCH')).s,200)
  assert.equal((await seller('/api/supplier/orders/'+orderId,{status:'shipped',trackingNumber:tracking},'PATCH')).s,200)
  const foundTracking=await seller(path+'?status=shipped&q='+encodeURIComponent(tracking.toLowerCase()))
  const adminExisting=await admin(path+'?supplierId='+encodeURIComponent(a.supplierId)+'&q='+encodeURIComponent(original.orderNumber))
  check('actual recorded shipment tracking and existing admin supplier lens still resolve same original shipment',good(foundTracking,1,100,1)&&foundTracking.j.orders[0].id===shipment.id&&foundTracking.j.orders[0].status==='shipped'&&good(adminExisting,1,100,1)&&adminExisting.j.orders[0].id===shipment.id&&await snapshot()===prior)
  console.log('TALLY',checks.length,'passed')
 }
}catch(error){console.error('SUPPLIER ORDER HISTORY STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
