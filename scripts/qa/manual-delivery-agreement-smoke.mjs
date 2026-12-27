// Real local shipment delivery-agreement regression; no payment/dispatch
// provider calls. Every account, amount, address and receipt is synthetic.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {realpathSync} from 'node:fs'
import {dirname,isAbsolute,resolve} from 'node:path'
import {PrismaClient} from '@prisma/client'
const configured=process.env.DATABASE_URL??'',base=new URL(process.env.QA_BASE??'http://127.0.0.1:3147')
if(!configured.startsWith('file:/'))throw Error('Disposable SQLite DB required')
const file=realpathSync(configured.slice(5)),root=process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP?realpathSync(process.env.RUNNER_TEMP):'/tmp'
const media=process.env.KYC_PRIVATE_DIR??''
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||configured!=='file:'+file||!file.startsWith(root+'/')||!isAbsolute(media)||
 !resolve(media).startsWith(dirname(file)+'/')||base.protocol!=='http:'||!['127.0.0.1','localhost'].includes(base.hostname)||
 base.pathname!=='/'||base.username||base.password||base.search||base.hash)throw Error('Use a disposable local DB/private media and exact loopback origin')
const db=new PrismaClient()
const tag=randomUUID().slice(0,8),password=randomUUID()+'-Aa1!'
let assertions=0
async function request(token,path,method='GET',body,headers={}){
 const res=await fetch(base.origin+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body instanceof FormData?{}:{'Content-Type':'application/json'}),...headers},body:body===undefined?undefined:body instanceof FormData?body:JSON.stringify(body)})
 const j=await res.json().catch(()=>null);return {status:res.status,j,headers:res.headers}
}
async function call(token,path,method='GET',body,expect=200,headers={}){
 const r=await request(token,path,method,body,headers);assert.equal(r.status,expect,method+' '+path+' '+JSON.stringify(r.j));assertions++;return r.j
}
const register=(role,i)=>call('', '/api/auth/register','POST',{userType:role,authProvider:'email',email:role+'-'+tag+'-'+i+'@example.invalid',password,fullName:'Local delivery fixture',businessName:'Synthetic '+i,...(role==='admin'&&process.env.ADMIN_BOOTSTRAP_SECRET?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})},201,{'X-Forwarded-For':'192.0.2.'+(i+1)})
const route=(orderId,shipmentId)=>'/api/orders/'+orderId+'/shipments/'+shipmentId+'/delivery-agreement'
const proposal=(expectedRevision,amount,extra={})=>({expectedRevision,amount,currency:'BDT',terms:'Synthetic seller-arranged delivery fee and separate terms; not an actual shipment.',...extra})
const decide=(q,action='accept')=>({action,quoteId:q.id,revision:q.revision})
async function snapshot(orderId){
 const [order,shipments,payments,escrow,wallets]=await Promise.all([
  db.orders.findUniqueOrThrow({where:{id:orderId}}),
  db.subOrders.findMany({where:{orderId},orderBy:{id:'asc'}}),
  db.payments.findMany({where:{orderId},orderBy:{id:'asc'}}),
  db.escrowAccounts.findMany({where:{orderId},orderBy:{id:'asc'}}),
  db.wallets.findMany({orderBy:{id:'asc'}}),
 ])
 return {order,shipments,payments,escrow,wallets}
}
try {
 const admin=await register('admin',0), sellerA=await register('supplier',1),sellerB=await register('supplier',2),buyer=await register('buyer',3),foreignBuyer=await register('buyer',4)
 const supplier=async(s)=>{
  const p=await db.supplierProfiles.findUniqueOrThrow({where:{userId:s.user.id}})
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2RYAAAAASUVORK5CYII=','base64')
  for(const type of ['trade_license','tin_certificate','nid_front','bank_statement']){
   const f=new FormData();f.append('type',type);f.append('file',new Blob([png],{type:'image/png'}),'local-only.png')
   const doc=(await call(s.token,'/api/supplier/verification','POST',f,201)).data
   await call(admin.token,'/api/supplier/verification/'+doc.id,'PATCH',{status:'verified'})
  }
  await call(admin.token,'/api/admin/suppliers','PATCH',{supplierId:p.id,action:'approve'})
  return p
 }
 const sa=await supplier(sellerA),sb=await supplier(sellerB)
 const cid=(await call(admin.token,'/api/admin/categories','POST',{name:'Synthetic delivery '+tag,isActive:true},201)).data.id
 async function product(s,amount){
  const p=(await call(s.token,'/api/supplier/products','POST',{name:'Local delivery '+randomUUID(),description:'Synthetic non-dispatch fixture',categoryId:cid,unit:'box',weightKg:1,moq:1,basePrice:amount,stockQuantity:100,images:[],priceTiers:[],variants:[]},201)).data
  await call(admin.token,'/api/admin/products','PATCH',{productId:p.id,action:'approve',reason:'Local QA'})
  return p.id
 }
 const pA=await product(sellerA,100),pB=await product(sellerB,200)
 const addr=(await call(buyer.token,'/api/addresses','POST',{label:'Fixture',addressLine1:'Synthetic local address',city:'Dhaka',district:'Dhaka',postalCode:'1200'},201)).data.id
 const standard=(items)=>call(buyer.token,'/api/orders','POST',{items,shippingAddressId:addr,paymentMethod:'bank_transfer',acceptSeparateShipping:true},201,{'Idempotency-Key':randomUUID()})
 const direct=(productId,extra={})=>call(buyer.token,'/api/orders/create-direct','POST',{productId,quantity:1,shippingAddressId:addr,paymentMethod:'bank_transfer',acceptSeparateShipping:true,...extra},201,{'Idempotency-Key':randomUUID()})
 const order=(await standard([{productId:pA,quantity:2},{productId:pB,quantity:1}])).data.orderId
 const shipments=await db.subOrders.findMany({where:{orderId:order}})
 assert.equal(shipments.length,2);assert(shipments.every(s=>s.shippingCost===null&&s.shippingMethodId===null))
 const a=shipments.find(s=>s.supplierId===sa.id),b=shipments.find(s=>s.supplierId===sb.id),pathA=route(order,a.id),pathB=route(order,b.id)
 const original=await snapshot(order);assert.equal(original.order.totalAmount,400);assert.equal(original.order.paymentStatus,'unpaid')
 const firstView=await call(buyer.token,pathA)
 assert.equal(firstView.data.mode,'separate_unquoted');assert.equal(firstView.data.latestQuote,null);assert.equal(firstView.data.separatePaymentRecordedByThisWorkflow,false)
 await call('',pathA,'GET',undefined,401);await call(foreignBuyer.token,pathA,'GET',undefined,404)
 await call(sellerB.token,pathA,'GET',undefined,404);await call(sellerB.token,pathA,'POST',proposal(null,10),404)
 await call(buyer.token,pathA,'POST',proposal(null,10),403);await call(admin.token,pathA,'POST',proposal(null,10),403)
 assert.equal((await call(admin.token,pathA)).data.role,'admin')
 await call(sellerA.token,pathA,'POST',proposal(null,-1),400)
 await call(sellerA.token,pathA,'POST',proposal(null,10.123),400)
 await call(sellerA.token,pathA,'POST',proposal(null,10,{currency:'USD'}),400)
 await call(sellerA.token,pathA,'POST',proposal(null,10,{expiresAt:new Date(Date.now()-60000).toISOString()}),400)
 await call(sellerA.token,pathA,'POST',proposal(null,10,{paymentStatus:'paid'}),400)
 let q1=(await call(sellerA.token,pathA,'POST',proposal(null,18.75),201)).data.quote
 assert.equal(q1.revision,1);assert.equal(q1.amount,18.75);assert.equal(q1.paymentRecordedByThisWorkflow,false)
 const q1View=(await call(buyer.token,pathA)).data
 assert.equal(q1View.latestQuote.id,q1.id);assert.equal(q1View.latestQuote.amount,18.75);assert(q1View.canDecide)
 assert.equal((await call(sellerA.token,pathA)).data.canPropose,true)
 assert.equal((await call(buyer.token,pathB)).data.latestQuote,null)
 await call(sellerA.token,pathA,'PATCH',decide(q1),403)
 await call(admin.token,pathA,'PATCH',decide(q1),403)
 await call(foreignBuyer.token,pathA,'PATCH',decide(q1),404)
 await call(sellerA.token,pathA,'POST',proposal(null,999),409)
 const q2=(await call(sellerA.token,pathA,'POST',proposal(q1.revision,20.5),201)).data.quote
 assert.equal(q2.revision,2);assert.equal(q2.amount,20.5)
 let history=(await call(buyer.token,pathA)).data.history
 assert.equal(history[1].id,q1.id);assert.equal(history[1].status,'superseded')
 await call(buyer.token,pathA,'PATCH',decide(q1),409)
 // A seller revision and buyer acceptance compete on the same immutable quote.
 const race=await Promise.all([request(sellerA.token,pathA,'POST',proposal(q2.revision,23.25)),request(buyer.token,pathA,'PATCH',decide(q2))])
 assert(race[0].status===201&&race[1].status===409||race[0].status===409&&race[1].status===200,JSON.stringify(race.map(r=>r.status)))
 let final=(await call(buyer.token,pathA)).data.latestQuote
 if(final.status==='proposed'){assert.equal(final.amount,23.25);final=(await call(buyer.token,pathA,'PATCH',decide(final))).data.quote}
 assert.equal(final.status,'accepted');assert([20.5,23.25].includes(final.amount))
 assert.equal(await db.manualDeliveryQuotes.count({where:{subOrderId:a.id,status:'accepted'}}),1)
 const immutable=await db.manualDeliveryQuotes.findUniqueOrThrow({where:{id:final.id}})
 assert.equal(immutable.closedById,buyer.user.id);assert.equal(immutable.amountMinor,Math.round(final.amount*100))
 await call(sellerA.token,pathA,'POST',proposal(final.revision,999),409)
 await call(buyer.token,pathA,'PATCH',decide(final,'decline'),409)
 await call(sellerA.token,pathA,'PATCH',decide(final,'withdraw'),409)
 const buyerNotice=await db.notifications.findFirst({where:{userId:buyer.user.id,relatedShipmentId:a.id,title:'Separate delivery quote received'}});assert(buyerNotice)
 const sellerNotice=await db.notifications.findFirst({where:{userId:sellerA.user.id,relatedShipmentId:a.id,title:'Separate delivery agreement accepted'}});assert(sellerNotice)
 assert.equal(await db.notifications.count({where:{userId:sellerB.user.id,relatedShipmentId:a.id,title:{contains:'Separate delivery'}}}),0)
 assert.equal(await db.auditLogs.count({where:{entityId:final.id,action:'manual_delivery_accepted',actorId:buyer.user.id}}),1)
 // Independent seller B: explicit decline, withdrawal, expiry and fresh zero-charge agreement.
 let qb=(await call(sellerB.token,pathB,'POST',proposal(null,5),201)).data.quote
 assert.equal((await call(buyer.token,pathB,'PATCH',{...decide(qb,'decline'),note:'Synthetic declined quote'})).data.quote.status,'declined')
 qb=(await call(sellerB.token,pathB,'POST',proposal(qb.revision,6),201)).data.quote
 assert.equal((await call(sellerB.token,pathB,'PATCH',decide(qb,'withdraw'))).data.quote.status,'withdrawn')
 qb=(await call(sellerB.token,pathB,'POST',proposal(qb.revision,7,{expiresAt:new Date(Date.now()+6000).toISOString()}),201)).data.quote
 await new Promise(r=>setTimeout(r,Math.max(0,Date.parse(qb.expiresAt)-Date.now()+200)))
 assert.equal((await call(buyer.token,pathB)).data.latestQuote.effectiveStatus,'expired')
 await call(buyer.token,pathB,'PATCH',decide(qb),409)
 qb=(await call(sellerB.token,pathB,'POST',proposal(qb.revision,0,{terms:'Supplier explicitly offers separate delivery without a delivery fee for the synthetic fixture.'}),201)).data.quote
 assert.equal(qb.amount,0);assert.equal((await call(buyer.token,pathB,'PATCH',decide(qb))).data.quote.status,'accepted')
 // Every proposal/decision/notification above leaves order, shipments,
 // pending payment amounts, escrow and supplier balances byte-equivalent.
 assert.deepEqual(await snapshot(order),original)
 console.log('PASS multi-supplier separate delivery proposals: exact immutable revisions, scoped notifications, revision race, decline/withdraw/expiry/zero, and unchanged marketplace order/payment/escrow/wallet records')
 // A genuine quoted zero-shipping option cannot be charged again.
 const zone=(await call(admin.token,'/api/admin/shipping/zones','POST',{name:'Synthetic zone '+tag,districts:['Dhaka']},201)).data.id
 const method=(await call(admin.token,'/api/admin/shipping/methods','POST',{name:'Synthetic only method '+tag},201)).data.id
 await call(admin.token,'/api/admin/shipping/rates','POST',{zoneId:zone,methodId:method,weightMin:0,weightMax:null,price:0},201)
 const quoted=(await direct(pA,{shippingMethodId:method})).data.orderId
 const quotedShip=await db.subOrders.findFirstOrThrow({where:{orderId:quoted}})
 assert.equal(quotedShip.shippingCost,0);assert.equal(quotedShip.shippingMethodId,method)
 const quotedRoute=route(quoted,quotedShip.id)
 assert.equal((await call(buyer.token,quotedRoute)).data.mode,'marketplace_quoted')
 await call(sellerA.token,quotedRoute,'POST',proposal(null,25),409)
 assert.equal(await db.manualDeliveryQuotes.count({where:{subOrderId:quotedShip.id}}),0)
 // An unquoted order cancelled before agreement cannot gain a retroactive accepted charge.
 const cancelled=(await direct(pA)).data.orderId, cs=await db.subOrders.findFirstOrThrow({where:{orderId:cancelled}})
 const cancelRoute=route(cancelled,cs.id), cq=(await call(sellerA.token,cancelRoute,'POST',proposal(null,15),201)).data.quote
 await call(buyer.token,'/api/orders/'+cancelled+'/cancel','POST',{})
 await call(buyer.token,cancelRoute,'PATCH',decide(cq),409)
 await call(sellerA.token,cancelRoute,'POST',proposal(cq.revision,18),409)
 const cancelledView=(await call(buyer.token,cancelRoute)).data
 assert.equal(cancelledView.shipmentStatus,'cancelled');assert.equal(cancelledView.canDecide,false);assert.equal(cancelledView.latestQuote.effectiveStatus,'closed_unaccepted')
 // RFQ exact one-SKU award actually converts to an unquoted unpaid order.
 const rfq=(await call(buyer.token,'/api/rfq','POST',{title:'Synthetic shipping sourcing '+tag,description:'Local one SKU request',productId:pA,quantity:2,unit:'box'},201)).data
 const q=(await call(sellerA.token,'/api/supplier/rfqs/'+rfq.id+'/quote','POST',{pricePerUnit:90,offeredProductId:pA},201)).data
 await call(buyer.token,'/api/rfq/'+rfq.id+'/quotes/'+q.id,'PATCH',{action:'accept',expectedRevision:q.revision})
 const converted=(await call(buyer.token,'/api/rfq/'+rfq.id+'/convert-order','POST',{shippingAddressId:addr,shippingAgreedSeparately:true},201)).data.orderId
 const rs=await db.subOrders.findFirstOrThrow({where:{orderId:converted}})
 assert.equal(rs.shippingCost,null);const rpath=route(converted,rs.id),before=await snapshot(converted)
 const rq=(await call(sellerA.token,rpath,'POST',proposal(null,12.25),201)).data.quote
 assert.equal((await call(buyer.token,rpath,'PATCH',decide(rq))).data.quote.amount,12.25)
 assert.deepEqual(await snapshot(converted),before);assert.equal(before.order.totalAmount,180)
 // After actual synthetic verified goods payment and recorded dispatch,
 // an unaccepted proposal cannot become a retroactive accepted agreement.
 const dispatched=(await direct(pA)).data.orderId,ds=await db.subOrders.findFirstOrThrow({where:{orderId:dispatched}})
 const dpath=route(dispatched,ds.id),dq=(await call(sellerA.token,dpath,'POST',proposal(null,9.25),201)).data.quote
 const transfer=(await call(buyer.token,'/api/orders/'+dispatched+'/payment-submit','POST',{method:'bank_transfer',transactionId:'QA-'+randomUUID(),amount:100},201)).data
 await call(admin.token,'/api/admin/payments/'+transfer.paymentId+'/verify','POST',{action:'verify'})
 for(const status of ['confirmed','packed','shipped'])await call(sellerA.token,'/api/supplier/orders/'+dispatched,'PATCH',{subOrderId:ds.id,status,...(status==='shipped'?{trackingNumber:'SYNTHETIC-'+randomUUID()}: {})})
 await call(buyer.token,dpath,'PATCH',decide(dq),409)
 const shippedView=(await call(buyer.token,dpath)).data
 assert.equal(shippedView.shipmentStatus,'shipped');assert.equal(shippedView.canDecide,false);assert.equal(shippedView.latestQuote.status,'proposed');assert.equal(shippedView.latestQuote.effectiveStatus,'closed_unaccepted')
 assert.equal((await db.orders.findUniqueOrThrow({where:{id:dispatched}})).totalAmount,100)
 assert.equal((await db.payments.aggregate({where:{orderId:dispatched,status:'success'},_sum:{amount:true}}))._sum.amount,100)
 console.log('PASS quoted zero guard, cancelled/dispatch no retroactive acceptance, actual RFQ separate fee acceptance leaving negotiated goods amount unchanged; assertions='+assertions)
} finally {await db.$disconnect()}
