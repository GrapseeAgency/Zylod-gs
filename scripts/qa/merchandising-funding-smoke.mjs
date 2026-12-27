// Disposable local merchandise eligibility regression; no real provider, sales or funding.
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
 const offer={name:'Synthetic seller campaign '+tag,type:'fixed',value:20,minOrderAmount:100,usageLimit:2,validFrom:new Date(Date.now()-60000).toISOString(),validUntil:new Date(Date.now()+86400000).toISOString(),isActive:true,productIds:[pA]}
 const seller=(await call(sellerA.token,'/api/supplier/promotions','POST',offer,201)).data
 assert.equal((await call('', '/api/suppliers/'+sa.id+'/campaigns')).data.campaigns[0].id,seller.id)
 await call(admin.token,'/api/admin/promotions/'+seller.id,'PATCH',{value:99},409)
 assert.equal((await db.promotions.findUniqueOrThrow({where:{id:seller.id}})).value,20)
 // Platform configuration can be recorded as a draft, not activated. Keep
 // a synthetic historical active campaign to exercise upgrade behavior.
 const platform=(await call(admin.token,'/api/admin/promotions','POST',{...offer,name:'Historical platform '+tag,isActive:false},201)).data
 assert.equal(platform.fundingAvailable,false)
 await call(admin.token,'/api/admin/promotions/'+platform.id,'PATCH',{isActive:true},409)
 await call(admin.token,'/api/admin/promotions','POST',{...offer,name:'New unfunded platform '+tag},409)
 await db.promotions.update({where:{id:platform.id},data:{isActive:true,value:85}})
 const rail=await call('', '/api/promotions');assert.deepEqual(rail.data,[]);assert.equal(rail.program.available,false)
 const exclusive=await call('', '/api/deals/exclusive');assert.equal(exclusive.data.length,1);assert.equal(exclusive.data[0].promotionName,seller.name);assert.equal(exclusive.data[0].dealPriceBDT,null);assert.equal(exclusive.data[0].promotionValue,20);assert.equal(exclusive.data[0].pricingBasis,'eligible_pinned_order_subtotal')
 // Historical flash/daily configurations did not feed the order pricing
 // engine; preserve their records, not an advertised price promise.
 const flash=await db.flashDeals.create({data:{productId:pA,dealPrice:40,discountPercent:60,startAt:new Date(Date.now()-60000),endAt:new Date(Date.now()+86400000),totalStock:10,isActive:true}})
 const daily=await db.dailyDeals.create({data:{productId:pB,dealPrice:80,discountPercent:60,dayDate:new Date(),isActive:true}})
 const publicDeals=await call('', '/api/deals');assert.deepEqual(publicDeals.data,{flashDeals:[],dailyDeals:[]});assert.equal(publicDeals.program.available,false)
 const adminDeals=await call(admin.token,'/api/admin/deals');assert.equal(adminDeals.data.stats.total,2);assert.equal(adminDeals.data.stats.live,0);assert.equal(adminDeals.program.available,false)
 await call(admin.token,'/api/admin/deals','POST',{type:'flash',productId:pA,dealPrice:40,startAt:new Date(Date.now()-60000).toISOString(),endAt:new Date(Date.now()+86400000).toISOString(),totalStock:7},409)
 await call(admin.token,'/api/admin/deals/'+flash.id,'PATCH',{isActive:true},409)
 assert.equal(await db.flashDeals.count(),1);assert.equal(await db.dailyDeals.count(),1)
 const participation=await call(sellerA.token,'/api/supplier/promotion-participation');assert.equal(participation.program.available,false);assert.deepEqual(participation.data,[])
 const ledger=await call(admin.token,'/api/admin/promotions');assert.equal(ledger.stats.live,1);assert.equal(ledger.data.find(c=>c.id===platform.id).computedStatus,'paused')
 // Real cart checkout: only consenting seller's subtotal is reduced, not
 // the sibling shipment and not verified funds from any unknown source.
 const order=(await standard([{productId:pA,quantity:2},{productId:pB,quantity:1}])).data.orderId
 const stored=await db.orders.findUniqueOrThrow({where:{id:order}}),ships=await db.subOrders.findMany({where:{orderId:order}})
 assert.equal(stored.totalAmount,380);assert.equal(stored.promotionId,seller.id);assert.equal(stored.promotionDiscount,20);assert(stored.financialSnapshot)
 assert.equal(ships.find(s=>s.supplierId===sa.id).subtotal,180);assert.equal(ships.find(s=>s.supplierId===sa.id).campaignDiscount,20);assert.equal(ships.find(s=>s.supplierId===sb.id).subtotal,200)
 const transfer=(await call(buyer.token,'/api/orders/'+order+'/payment-submit','POST',{method:'bank_transfer',transactionId:'LOCAL-'+randomUUID(),amount:380},201)).data
 await call(admin.token,'/api/admin/payments/'+transfer.paymentId+'/verify','POST',{action:'verify'})
 const holds=await db.escrowAccounts.findMany({where:{orderId:order}});assert.equal(holds.length,2);assert.equal(holds.find(h=>h.supplierId===sa.id).amount,180);assert.equal(holds.find(h=>h.supplierId===sb.id).amount,200)
 assert.equal((await db.payments.aggregate({where:{orderId:order,status:'success'},_sum:{amount:true}}))._sum.amount,380)
 const directOrder=(await direct(pA)).data.orderId
 const directStored=await db.orders.findUniqueOrThrow({where:{id:directOrder}});assert.equal(directStored.totalAmount,80);assert.equal(directStored.promotionId,seller.id)
 assert.equal((await db.subOrders.findFirstOrThrow({where:{orderId:directOrder}})).subtotal,80)
 assert.equal((await db.promotions.findUniqueOrThrow({where:{id:seller.id}})).usedCount,2)
 assert.deepEqual((await call('', '/api/suppliers/'+sa.id+'/campaigns')).data.campaigns,[])
 assert.deepEqual((await call('', '/api/deals/exclusive')).data,[]);assert.equal((await db.flashDeals.findUniqueOrThrow({where:{id:flash.id}})).soldCount,0);assert.equal((await db.dailyDeals.findUniqueOrThrow({where:{id:daily.id}})).isActive,true)
 const ordinary=(await direct(pA)).data.orderId;const normal=await db.orders.findUniqueOrThrow({where:{id:ordinary}});assert.equal(normal.totalAmount,100);assert.equal(normal.promotionId,null)
 assert.equal((await db.promotions.findUniqueOrThrow({where:{id:platform.id}})).usedCount,0)
 // A stored historical coupon remains an available-for-review record, not
 // new unfunded money. No coupon creation/collection/checkout mutation.
 const code='LOCAL-'+tag.toUpperCase(),future=new Date(Date.now()+86400000),past=new Date(Date.now()-60000)
 const legacy=await db.coupons.create({data:{code,userId:buyer.user.id,discountType:'fixed',discountPercent:10,validFrom:past,validUntil:future,isActive:true,usageLimit:1}})
 const couponBefore=await db.coupons.findUniqueOrThrow({where:{id:legacy.id}})
 const vault=await call(buyer.token,'/api/coupons/my');const record=vault.data.find(c=>c.id===legacy.id);assert(record);assert.equal(record.redeemable,false);assert.equal(record.status,'active');assert(vault.program.reason)
 assert.equal((await call(buyer.token,'/api/coupons/'+legacy.id)).data.redeemable,false)
 assert.deepEqual((await call(buyer.token,'/api/coupons')).data,[])
 assert.equal((await call(buyer.token,'/api/coupons/validate','POST',{code,orderAmount:100},409)).valid,false)
 await call(buyer.token,'/api/coupons/claim','POST',{code},409)
 assert.deepEqual((await call(buyer.token,'/api/coupons/earn')).data,[])
 await call(buyer.token,'/api/coupons/earn','POST',{taskId:'synthetic'},409)
 await call(admin.token,'/api/coupons','POST',{code:'NEW-'+tag.toUpperCase(),discountType:'fixed',discountPercent:10,validUntil:future.toISOString(),usageLimit:1},409)
 const before={orders:await db.orders.count(),stock:(await db.products.findUniqueOrThrow({where:{id:pA}})).stockQuantity,payments:await db.payments.count(),vouchers:await db.userCoupons.count(),coupons:await db.coupons.count()}
 const denied=await call(buyer.token,'/api/orders','POST',{items:[{productId:pA,quantity:1}],shippingAddressId:addr,paymentMethod:'bank_transfer',acceptSeparateShipping:true,couponCode:code},409,{'Idempotency-Key':randomUUID()});assert(/funding/i.test(denied.error))
 assert.deepEqual({orders:await db.orders.count(),stock:(await db.products.findUniqueOrThrow({where:{id:pA}})).stockQuantity,payments:await db.payments.count(),vouchers:await db.userCoupons.count(),coupons:await db.coupons.count()},before)
 assert.deepEqual(await db.coupons.findUniqueOrThrow({where:{id:legacy.id}}),couponBefore)
 console.log('PASS seller-funded promotion on actual multi-supplier cart and Buy Now; exact funded escrow, cap, seller consent, historical platform offer paused without counter; coupon history preserved and unavailable issuance/use no writes; assertions='+assertions)
} finally {await db.$disconnect()}
