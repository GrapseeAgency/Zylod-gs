// Actual app handlers, private SQLite and two synthetic participating shops.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync} from 'node:fs'
const seed=execFileSync('bun',['scripts/qa/buyer-saved-register-smoke.ts'],{encoding:'utf8'}),dir=seed.match(/^Disposable fixture: (\/tmp\/zylod-saved-register-[\w-]+)$/m)?.[1];if(!dir)throw Error('Disposable fixture required')
process.env.DATABASE_URL='file:'+dir+'/fixture.sqlite'
const actors=JSON.parse(readFileSync(dir+'/actors.json','utf8')),keep=process.argv.includes('--serve')
const [{db},{NextRequest},{sellerFulfillmentHttp},{createSession},legacy]=await Promise.all([import('../../src/lib/db'),import('next/server'),import('../../src/lib/seller-fulfillment-http'),import('../../src/lib/auth'),import('../../src/app/api/supplier/orders/[id]/route')])
const path='/api/supplier/fulfillment',mp=path+'/milestone',sid='seller-shipment-137',oid='mixed-parent-137',other='partner-shop-137',key='seller-milestone-cold-original-137'
const srv=Bun.serve({hostname:'127.0.0.1',port:keep?Number(process.env.QA_PORT??3470):0,fetch(req){const r=new NextRequest(req),p=r.nextUrl.pathname
 if(p.startsWith('/api/supplier/orders/'))return legacy.GET(r,{params:Promise.resolve({id:p.split('/').at(-1)!})})
 return sellerFulfillmentHttp(r,p===path?'register':p.split('/').at(-1) as 'file'|'receipt'|'review')}})
try{
 const shop=await db.supplierProfiles.update({where:{userId:'merchant'},data:{verificationStatus:'approved'}});await db.users.create({data:{id:other,userType:'supplier',authProvider:'email'}});actors[other]=await createSession(other)
 const shopB=await db.supplierProfiles.create({data:{...Object.fromEntries(Object.entries(shop).filter(([k])=>!['id','userId','createdAt','updatedAt'].includes(k))),userId:other,companyName:'Synthetic second shop'} as any})
 const secondProduct=await db.products.create({data:{...await db.products.findUniqueOrThrow({where:{id:'plain'}}),id:'other-goods-137',slug:'other-goods-137',sku:'other-goods-137',supplierId:shopB.id}})
 const clock=new Date('2026-08-01T01:55:44.000Z'),basis={quantity:1.5,unitPrice:74.55,totalPrice:111.83,unit:'bundle',baseUnit:'pcs',bundleSize:12}
 const mine={...basis,id:'recorded-line-137',productName:'নীল আসল ১২-পিস প্যাক',variant:'Indigo at checkout',sku:'মূল_%_ক',variantSku:'মূল_%_ক',productSku:'ORIGINAL-137'},theirs={...basis,id:'other-line-137',productName:'Neighbor material only',variant:null,sku:'OTHER-ONLY'}
 await db.orders.create({data:{id:oid,buyerId:'owner',orderNumber:'ZYL-137-ORDER',paymentStatus:'unpaid',totalAmount:239.86,shippingAddressSnapshot:JSON.stringify({contactName:'Original recipient',companyName:'Original B2B receiving',city:'Dhaka'}),financialSnapshot:JSON.stringify({version:2,shipments:[{id:sid,supplierId:shop.id,items:[mine]},{id:'partner-shipment-137',supplierId:shopB.id,items:[theirs]}]})}})
 await db.subOrders.createMany({data:[{id:sid,orderId:oid,supplierId:shop.id,subtotal:111.83,shippingCost:16.20,shippingMethodName:'Recorded depot ticket',createdAt:clock},{id:'partner-shipment-137',supplierId:shopB.id,orderId:oid,subtotal:111.83,createdAt:clock}]})
 await db.orderItems.createMany({data:[{id:mine.id,subOrderId:sid,productId:'blue',variantId:'indigo',quantity:1.5,unitPrice:74.55,totalPrice:111.83},{id:theirs.id,subOrderId:'partner-shipment-137',productId:secondProduct.id,quantity:1.5,unitPrice:74.55,totalPrice:111.83}]})
 await db.subOrders.createMany({data:Array.from({length:11},(_,i)=>({id:'tied-own-'+String(i).padStart(2,'0'),orderId:oid,supplierId:shop.id,subtotal:5,createdAt:clock}))})
 const call=async(p:string,actor='merchant',body?:object,k?:string)=>{const r=await fetch(new URL(p,srv.url),{method:body?'POST':'GET',headers:{...(actor?{Authorization:'Bearer '+actors[actor]}:{}),...(body?{'Content-Type':'application/json'}:{}),...(k?{'Idempotency-Key':k}:{})},...(body?{body:JSON.stringify(body)}:{})});return{s:r.status,j:await r.json()}}
 const exact=path+'?shipmentId='+sid+'&orderId='+oid,read=async()=>{const r=await call(exact);assert.equal(r.s,200,JSON.stringify(r));return r.j.data.row},legacyData=(await call('/api/supplier/orders/'+oid)).j.data
 assert(legacyData);assert.equal(legacyData.totalAmount,null);assert.equal(legacyData.shippingAddress.contactName,'Original recipient');assert.equal(legacyData.sellerRecordedFreight,16.2);assert(!('email' in legacyData.buyer));assert(!('financialSnapshot' in legacyData));assert(!JSON.stringify(legacyData).includes('other-line-137'))
 assert.equal((await call(exact,'')).s,401);assert.equal((await call(exact,'owner')).s,403);assert.equal((await call(exact,other)).s,404);assert.equal((await call(exact+'x')).s,404)
 const initial=await read();assert.equal(initial.paymentGate,'not_ready');assert.equal(initial.nextMilestone,null);assert.equal(initial.lines[0].pickingIdentity.recordedSku,'মূল_%_ক');assert.equal(initial.lines[0].purchaseBasis.bundleSize,12);assert.equal(initial.quantitySummary.groups[0].quantity,'1.5')
 const look=await call(path+'?q='+encodeURIComponent('মূল_%'));assert.equal(look.s,200,JSON.stringify(look));assert.deepEqual(look.j.data.rows.map((x:any)=>x.shipmentId),[sid]);assert.equal((await call(path+'?q=OTHER-ONLY')).j.data.totalMatching,0)
 const first=(await call(path+'?limit=4&orderId='+oid)).j.data;assert.equal(first.totalMatching,12);const seen=new Set(first.rows.map((r:any)=>r.shipmentId)),anchor=first.rows.at(-1).shipmentId;assert(anchor.startsWith('tied-own-'));await db.subOrders.delete({where:{id:anchor}})
 let next=first.next;while(next){const p=(await call(path+'?limit=4&orderId='+oid+'&after='+next)).j.data;assert.equal(p.totalMatching,11);for(const r of p.rows){assert(!seen.has(r.shipmentId));seen.add(r.shipmentId)}next=p.next}
 assert.equal(seen.size,12);assert.equal((await call(path+'?orderId='+oid+'&after='+first.next,other)).s,400);assert.equal((await call(path+'?orderId='+oid+'&status=confirmed&after='+first.next)).s,400)
 const input={orderId:oid,shipmentId:sid,to:'confirmed',note:'Synthetic seller picking confirmation'};assert.equal((await call(mp+'/review','merchant',input)).s,409)
 await db.payments.create({data:{orderId:oid,method:'cod',status:'pending',amount:239.86}})
 assert.equal((await read()).paymentGate,'unpaid_cod_recorded');assert.equal((await call(path+'?shipmentId=tied-own-10')).j.data.row.nextMilestoneUnavailable,'original_picking_unconfirmed')
 const totals=async()=>JSON.stringify([await db.orders.findUnique({where:{id:oid},select:{totalAmount:true,paymentStatus:true}}),await db.payments.findMany({where:{orderId:oid}}),await db.walletTransactions.count(),await db.products.findUnique({where:{id:'blue'},select:{stockQuantity:true,inventoryRevision:true}}),await db.subOrders.findUnique({where:{id:'partner-shipment-137'},select:{status:true,trackingNumber:true}})])
 const orig=await totals(),rev=await call(mp+'/review','merchant',input);assert.equal(rev.s,200);const body={...input,reviewRevision:rev.j.data.reviewRevision,confirmMilestone:true}
 assert.equal((await call(mp+'/receipt','merchant',undefined,key)).s,404);assert.equal((await call(mp+'/file','merchant',{...body,confirmMilestone:false},key)).s,428)
 assert.equal((await call(mp+'/file','merchant',{...body,note:'Different note'},key)).s,409)
 const race=await Promise.all([call(mp+'/file','merchant',body,key),call(mp+'/file','merchant',body,key)]);assert.deepEqual(race.map(r=>r.s).sort(),[201,409],JSON.stringify(race));const receipt=(await call(mp+'/receipt','merchant',undefined,key)).j.data
 assert.equal(receipt.originalPickingLines[0].pickingIdentity.productName,mine.productName);assert.equal(receipt.independentCarrierScan,false);assert.equal((await call(mp+'/receipt',other,undefined,key)).s,404)
 for(const to of ['packed','shipped']){const i={...input,to,...(to==='shipped'?{trackingNumber:'SELLER-REF-137'}:{})},v=await call(mp+'/review','merchant',i);assert.equal(v.s,200);const x=await call(mp+'/file','merchant',{...i,reviewRevision:v.j.data.reviewRevision,confirmMilestone:true},key+'-'+to);assert.equal(x.s,201)}
 const destination=await read();assert.equal(destination.status,'shipped');assert.equal(destination.nextMilestone,null);assert.equal(destination.trackingNumber,'SELLER-REF-137');assert.equal((await call(mp+'/review','merchant',{...input,to:'delivered'})).s,400)
 assert.deepEqual((await call(mp+'/receipt','merchant',undefined,key)).j.data,receipt);assert.equal(await totals(),orig);assert.equal(await db.orderTracking.count({where:{subOrderId:sid}}),3);assert.equal(await db.notifications.count({where:{relatedShipmentId:sid}}),3)
 await db.orders.update({where:{id:oid},data:{paymentStatus:'refunded'}});assert.equal((await read()).paymentGate,'not_ready')
 await db.supplierProfiles.update({where:{id:shop.id},data:{verificationStatus:'pending'}});assert.equal((await call(exact)).s,403);assert.deepEqual((await call(mp+'/receipt','merchant',undefined,key)).j.data,receipt)
 await db.supplierProfiles.update({where:{id:shop.id},data:{verificationStatus:'approved'}});await db.orders.update({where:{id:oid},data:{paymentStatus:'unpaid'}})
 writeFileSync(dir+'/actors.json',JSON.stringify(actors),{mode:0o600});writeFileSync(dir+'/fulfillment-137.json',JSON.stringify({sid,oid,exact,input,key,receipt}),{mode:0o600})
 console.log('PASS exact original picking, 12-piece 1.5 packs, private mixed-order projection & tied/deleted pages, seller-only reviewed confirmation/packing/handoff, unchanged sibling/stock/payments, read-only original after three distinct milestones.');console.log('Disposable fixture:',dir);if(keep)await new Promise(()=>{})
}finally{srv.stop(true);await db.$disconnect()}
