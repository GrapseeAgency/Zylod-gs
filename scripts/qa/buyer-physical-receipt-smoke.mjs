// Direct Kotlin wire shapes through two actual application servers; synthetic count only, no stock/escrow mutations.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {realpathSync} from 'node:fs'
const path=process.env.DATABASE_URL?.slice(5),hosts=[process.env.QA_BASE,process.env.QA_SECOND_ORIGIN]
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!path||!/^\/tmp\/zylod-goods-receipt-[\w-]+\.sqlite$/.test(path)||path!==realpathSync(path)||new Set(hosts).size!==2||!hosts.every(x=>/^http:\/\/127\.0\.0\.1:\d+$/.test(x)))throw Error('Two local servers, new disposable physical-count database required')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts'),{snapshotOrderFinancials}=await import('../../src/lib/order-financials.ts')
const call=async(url,path,token,body=null,key=null)=>{
 const r=await fetch(url+path,{method:body?'POST':'GET',headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{}),...(key?{'Idempotency-Key':key}:{})},...(body?{body:JSON.stringify(body)}:{})})
 return {s:r.status,j:await r.json(),cache:r.headers.get('cache-control')}
}
try{
 assert.equal(await db.users.count(),0)
 for(const [id,role] of [['owner','buyer'],['other','buyer'],['seller','supplier'],['admin','admin']])await db.users.create({data:{id,userType:role,authProvider:'email'}})
 const who=await createSession('owner'),other=await createSession('other'),sellerToken=await createSession('seller')
 await db.supplierProfiles.create({data:{id:'mill',userId:'seller',companyName:'Synthetic loom',...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'fixture']))}})
 const c=await db.categories.create({data:{slug:'physical-count-fixture',name:'Synthetic'}})
 for(const [id,unit,pack] of [['cloth','kg',1.125],['trim','pcs',12]])await db.products.create({data:{id,supplierId:'mill',categoryId:c.id,name:'Original '+id,slug:'receipt-'+id,description:'Synthetic',unit,bundleSize:pack,basePrice:12,moq:0.25,stockQuantity:39.75,isApproved:true,isActive:true}})
 await db.orders.create({data:{id:'o',buyerId:'owner',orderNumber:'TEST-PHYSICAL-077',totalAmount:48,paymentStatus:'unpaid'}})
 for(const [shipment,status] of [['s','delivered'],['sibling','shipped']]){
  await db.subOrders.create({data:{id:shipment,orderId:'o',supplierId:'mill',status,subtotal:24}})
  for(const [pid,qty] of [['cloth',2.25],['trim',1.5]])await db.orderItems.create({data:{id:shipment+'-'+pid,subOrderId:shipment,productId:pid,quantity:qty,unitPrice:12,totalPrice:qty*12}})
 }
 await db.$transaction(tx=>snapshotOrderFinancials(tx,'o'))
 await db.products.update({where:{id:'cloth'},data:{name:'Different live listing',bundleSize:24,unit:'box'}})
 await db.wallets.create({data:{id:'money',userId:'seller',balance:14.25,currency:'BDT'}})
 await db.escrowAccounts.create({data:{id:'held',orderId:'o',buyerId:'owner',supplierId:'mill',amount:48,status:'held'}})
 const checks=async()=>JSON.stringify({order:await db.orders.findMany(),items:await db.orderItems.findMany(),wallet:await db.wallets.findMany(),ledger:await db.walletTransactions.findMany(),escrow:await db.escrowAccounts.findMany(),pays:await db.payments.findMany(),stock:await db.products.findMany(),carrier:await db.orderTracking.findMany()})
 const before=await checks(),initialShipments=await db.subOrders.findMany({orderBy:{id:'asc'}})
 const path='/api/orders/o/goods-receipts',get=(sub='s',key=null,whoToken=who,host=hosts[0])=>call(host,path+'?subOrderId='+sub,whoToken,null,key)
 const read=await get();assert.equal(read.s,200,JSON.stringify(read.j));assert.equal(read.cache,'private, no-store')
 const start=read.j.data;assert(start.eligibility.canFile);assert.equal(start.latestReceipt,null)
 const cloth=start.lines.find(x=>x.orderItemId==='s-cloth');assert.equal(cloth.pickingIdentity.productName,'Original cloth');assert.deepEqual(cloth.purchaseBasis,{baseUnit:'kg',bundleSize:1.125,unit:'bundle'});assert.equal(cloth.remaining,2.25)
 assert.equal((await get('sibling')).j.data.eligibility.canFile,false);assert.equal((await get('s',null,other)).s,404);assert.equal((await get('s',null,sellerToken)).s,403)
 const key=randomUUID();assert.equal((await get('s',key)).s,404);assert.equal(await db.buyerGoodsReceipts.count(),0)
 const cmd=(rev,ct,tr,sub='s')=>({subOrderId:sub,expectedRevision:rev,confirmedPhysicalCount:true,lines:[{orderItemId:sub+'-cloth',receivedQuantity:ct},{orderItemId:sub+'-trim',receivedQuantity:tr}]})
 const post=(body,key,host=hosts[0])=>call(host,path,who,body,key)
 for(const [q,r,code] of [['0','0','NO_NEW_PHYSICAL_QUANTITY'],['1.001','0','INVALID_PHYSICAL_COUNT'],['2.26','0','COUNT_OUTSIDE_REVIEWED_QUANTITY']]){
  const v=await post(cmd(start.revision,q,r),randomUUID());assert.equal(v.s,422);assert.equal(v.j.code,code)
 }
 assert.equal((await post({...cmd(start.revision,'1','0'),confirmedPhysicalCount:false},randomUUID())).s,422)
 const incomplete=cmd(start.revision,'1','0');incomplete.lines.pop();assert.equal((await post(incomplete,randomUUID())).s,422)
 const mixed=cmd(start.revision,'1','0');mixed.lines[1].orderItemId='sibling-trim';assert.equal((await post(mixed,randomUUID())).s,422)
 const proposal=cmd(start.revision,'১.২৫','০')
 const race=await Promise.all(hosts.map(h=>post(proposal,key,h)));assert.deepEqual(race.map(x=>x.s).sort(),[200,201],JSON.stringify(race))
 const original=race[0].j.data;assert.deepEqual(original,race[1].j.data);assert.equal(original.sequence,1);assert.equal(original.lines[0].receivedQuantity,1.25);assert.equal(original.lines[1].newlyReceived,0);assert.equal(original.source,'buyer_physical_count');assert.equal(original.settlementAuthorized,false);assert.equal(original.carrierProof,false)
 const now=(await get()).j.data;assert.notEqual(now.revision,start.revision);assert.equal(now.lines[0].remaining,1)
 assert.equal((await post(cmd(start.revision,'2','1'),randomUUID())).j.code,'GOODS_RECEIPT_REVIEW_CHANGED')
 assert.equal((await post(cmd(now.revision,'1','1'),randomUUID())).j.code,'COUNT_OUTSIDE_REVIEWED_QUANTITY')
 assert.equal((await post(cmd(start.revision,'1.26','0'),key)).j.code,'GOODS_RECEIPT_INTENT_CHANGED')
 const finalKey=randomUUID();const completed=await post(cmd(now.revision,'2.25','1.50'),finalKey)
 assert.equal(completed.s,201);assert.equal(completed.j.data.sequence,2);assert.equal(completed.j.data.lines[0].newlyReceived,1);assert.equal(completed.j.data.lines[1].newlyReceived,1.5)
 assert.equal((await get()).j.data.eligibility.reason,'all_quantities_recorded')
 assert.equal((await get('sibling',key)).s,404);assert.deepEqual((await call(hosts[0],path+'?subOrderId=s&sequence=1',who)).j.data,original)
 assert.deepEqual(await db.subOrders.findMany({orderBy:{id:'asc'}}),initialShipments)
 const priorShipment=await db.subOrders.findUnique({where:{id:'s'}});assert.equal(priorShipment.status,'delivered')
 await db.subOrders.update({where:{id:'s'},data:{status:'returned'}})
 assert.deepEqual((await get('s',key)).j.data,original);assert.deepEqual((await post(proposal,key)).j.data,original)
 const logs=await db.auditLogs.findMany({where:{action:'buyer_physical_count_filed'}});assert.equal(logs.length,2);assert.equal(await db.buyerGoodsReceipts.count(),2)
 assert.equal(await db.auditLogs.count({where:{action:'buyer_receipt_confirmed'}}),0);assert.equal(await checks(),before)
 console.log('PASS 077: 1.25 of 2.25 original 1.125 kg packs plus zero of 1.5 twelve-piece bundles, duplicate-safe across two instances; second filing counts remainder only. Missing, stale, decreased, cross-line, overage and imprecise counts refused; after a return original stays readable. No escrow release, wallet/stock/payment change or invented carrier proof.')
}finally{await db.$disconnect()}
