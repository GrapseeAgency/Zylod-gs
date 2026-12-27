// Disposable historical group pricing/availability regression, no real stock or money.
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
 const now=new Date(),future=new Date(Date.now()+86400000)
 const active=await db.groupBuyCampaigns.create({data:{productId:pB,title:'Synthetic incomplete group',targetQty:20,currentQty:3,discountedPrice:150,originalPrice:200,status:'active',expiresAt:future}})
 await db.groupBuyParticipants.create({data:{campaignId:active.id,userId:buyer.user.id,quantity:3,status:'joined'}})
 const completed=await db.groupBuyCampaigns.create({data:{productId:pA,title:'Synthetic historical fulfilled price threshold',targetQty:4,currentQty:4,discountedPrice:70,originalPrice:100,status:'completed',expiresAt:new Date(Date.now()-60000)}})
 const a=await db.groupBuyParticipants.create({data:{campaignId:completed.id,userId:buyer.user.id,quantity:3,status:'joined'}})
 const b=await db.groupBuyParticipants.create({data:{campaignId:completed.id,userId:foreignBuyer.user.id,quantity:1,status:'joined'}})
 const counts={pools:await db.groupBuyCampaigns.count(),participants:await db.groupBuyParticipants.count()}
 const publicFeed=await call('','/api/group-buy');assert.deepEqual(publicFeed.data,[]);assert.equal(publicFeed.program.available,false)
 await call(sellerA.token,'/api/group-buy','POST',{productId:pA,targetQty:5,discountedPrice:75,durationHours:48},409)
 await call(buyer.token,'/api/group-buy/'+active.id,'POST',{quantity:17},409)
 assert.deepEqual({pools:await db.groupBuyCampaigns.count(),participants:await db.groupBuyParticipants.count()},counts)
 const personal=await call(buyer.token,'/api/group-buy');assert.equal(personal.data.length,2);assert(personal.data.every(c=>c.canJoin===false&&c.inventoryReserved===false));assert.equal(personal.data.find(c=>c.id===completed.id).pricingEligibleQuantity,3);assert.equal(personal.data.find(c=>c.id===active.id).pricingEligibleQuantity,0)
 const details=(await call(buyer.token,'/api/group-buy/'+completed.id)).data;assert.equal(details.inventoryReserved,false);assert.equal(details.currentSellableStock,100);assert.equal(details.totalParticipants,2);assert.equal(details.recordedParticipation.pricingEligibleQuantity,3)
 const foreignAddr=(await call(foreignBuyer.token,'/api/addresses','POST',{label:'Synthetic',addressLine1:'Local historical group',district:'Dhaka',city:'Dhaka',postalCode:'1200'},201)).data.id
 const failed=await call(foreignBuyer.token,'/api/orders/create-direct','POST',{productId:pA,quantity:1000,shippingAddressId:foreignAddr,paymentMethod:'bank_transfer',acceptSeparateShipping:true},409,{'Idempotency-Key':randomUUID()});assert(failed.error)
 assert.equal((await db.groupBuyParticipants.findUniqueOrThrow({where:{id:b.id}})).redeemedQty,0)
 const orig=await db.products.findUniqueOrThrow({where:{id:pA}})
 const directKey=randomUUID(),directBody={productId:pA,quantity:2,shippingAddressId:addr,paymentMethod:'bank_transfer',acceptSeparateShipping:true}
 const first=(await call(buyer.token,'/api/orders/create-direct','POST',directBody,201,{'Idempotency-Key':directKey})).data
 assert.equal(first.totalAmount,140);assert.equal(first.groupPoolDiscount.amount,60)
 const replay=(await call(buyer.token,'/api/orders/create-direct','POST',directBody,200,{'Idempotency-Key':directKey})).data;assert.equal(replay.orderId,first.orderId);assert.equal(replay.groupPoolDiscount.amount,60)
 const directLine=await db.orderItems.findFirstOrThrow({where:{subOrder:{orderId:first.orderId}}});assert.equal(directLine.unitPrice,70);assert.equal(directLine.totalPrice,140)
 assert.equal((await db.groupBuyParticipants.findUniqueOrThrow({where:{id:a.id}})).redeemedQty,2)
 const next=(await standard([{productId:pA,quantity:2}])).data;assert.equal(next.totalAmount,170);assert.equal(next.groupPoolDiscount.amount,30)
 const line=await db.orderItems.findFirstOrThrow({where:{subOrder:{orderId:next.orderId}}});assert.equal(line.unitPrice,85);assert.equal(line.totalPrice,170)
 assert.equal((await db.groupBuyParticipants.findUniqueOrThrow({where:{id:a.id}})).redeemedQty,3)
 assert.equal((await db.groupBuyParticipants.findUniqueOrThrow({where:{id:b.id}})).redeemedQty,0)
 const final=(await direct(pA)).data;assert.equal(final.totalAmount,100);assert.equal(final.groupPoolDiscount,null)
 const after=await db.products.findUniqueOrThrow({where:{id:pA}});assert.equal(after.stockQuantity,orig.stockQuantity-5);assert.equal(after.inventoryRevision,orig.inventoryRevision+3)
 assert.equal(await db.auditLogs.count({where:{action:'historical_group_price_applied'}}),2)
 const firstShipment=await db.subOrders.findFirstOrThrow({where:{orderId:first.orderId}});assert.equal(firstShipment.subtotal,140)
 assert.equal((await db.groupBuyCampaigns.findUniqueOrThrow({where:{id:active.id}})).currentQty,3)
 assert.equal((await db.groupBuyCampaigns.findUniqueOrThrow({where:{id:completed.id}})).currentQty,4)
 const history=(await call(buyer.token,'/api/group-buy/'+completed.id)).data;assert.equal(history.recordedParticipation.pricingEligibleQuantity,0);assert.equal(history.currentSellableStock,95)
 // Competing different checkout attempts against the final historical price
 // unit cannot discount it twice. Both orders use actual current stock.
 const keys=[randomUUID(),randomUUID()],body={productId:pA,quantity:1,shippingAddressId:foreignAddr,paymentMethod:'bank_transfer',acceptSeparateShipping:true}
 let pair=await Promise.all(keys.map(key=>request(foreignBuyer.token,'/api/orders/create-direct','POST',body,{'Idempotency-Key':key})))
 for(let i=0;i<pair.length;i++)if(pair[i].status===503||pair[i].status===409){pair[i]=await request(foreignBuyer.token,'/api/orders/create-direct','POST',body,{'Idempotency-Key':keys[i]})}
 assert(pair.every(r=>[200,201].includes(r.status)),JSON.stringify(pair.map(r=>({status:r.status,error:r.j?.error}))))
 assert.deepEqual(pair.map(r=>r.j.data.totalAmount).sort((a,b)=>a-b),[70,100]);assert.equal(new Set(pair.map(r=>r.j.data.orderId)).size,2)
 assert.equal((await db.groupBuyParticipants.findUniqueOrThrow({where:{id:b.id}})).redeemedQty,1)
 assert.equal((await db.products.findUniqueOrThrow({where:{id:pA}})).stockQuantity,93)
 const skuPool=await db.groupBuyCampaigns.create({data:{productId:pB,title:'Synthetic unmapped historical SKU',targetQty:1,currentQty:1,discountedPrice:100,originalPrice:200,status:'completed',expiresAt:future}})
 await db.groupBuyParticipants.create({data:{campaignId:skuPool.id,userId:buyer.user.id,quantity:1,status:'joined'}})
 await db.productVariants.create({data:{productId:pB,variantName:'Size',variantValue:'Local only',stockQuantity:100,priceOverride:210}})
 const skuHistory=(await call(buyer.token,'/api/group-buy/'+skuPool.id)).data;assert.equal(skuHistory.recordedParticipation.recordedRemainingQuantity,1);assert.equal(skuHistory.recordedParticipation.pricingEligibleQuantity,0);assert(/SKU/i.test(skuHistory.pricingReviewReason))
 const skuList=(await call(buyer.token,'/api/group-buy')).data.find(c=>c.id===skuPool.id);assert.equal(skuList.pricingEligibleQuantity,0);assert(/SKU/i.test(skuList.pricingReviewReason))

 console.log('PASS historical group price entitlement honored through Buy Now and cart, exact consumption and blended line price, same-key replay, real stock guard and epoch, unchanged historical campaigns, no new pools or physical reservation claims; assertions='+assertions)
} finally {await db.$disconnect()}
