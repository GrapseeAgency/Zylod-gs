import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {realpathSync} from 'node:fs'
const file=process.env.DATABASE_URL?.slice(5),hosts=[process.env.QA_BASE,process.env.QA_SECOND_ORIGIN,process.env.QA_DISABLED_ORIGIN]
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!file||!/^\/tmp\/zylod-pickup-points-[\w-]+\.sqlite$/.test(file)||file!==realpathSync(file)||new Set(hosts).size!==3||!hosts.every(h=>/^http:\/\/127\.0\.0\.1:\d+$/.test(h)))throw Error('Three disposable loopback processes required')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts'),tokens={}
async function req(path,actor=null,opt={}){
 const {q,key,body,method=body?'POST':'GET',host=0}=opt
 const r=await fetch(hosts[host]+path+(q?'?'+new URLSearchParams(q):''),{method,headers:{...(actor?{Authorization:'Bearer '+tokens[actor]}:{}),...(body?{'Content-Type':'application/json'}:{}),...(key?{'Idempotency-Key':key}:{})},...(body?{body:JSON.stringify(body)}:{})})
 return {s:r.status,j:await r.json(),cache:r.headers.get('cache-control')}
}
const pub='/api/pickup-points',own='/api/supplier/pickup-points',shipment='/api/orders/order/pickup-points',q={subOrderId:'a'},k=randomUUID(),selKey=randomUUID()
const base={name:'সংগ্রহ কেন্দ্র',district:'ঢাকা',city:'ঢাকা',publicAddress:'Public counter 5',coordinates:null,openingHours:null,declaredDailyVisits:null}
const mk=d=>({publishPublicDetails:true,details:d}),post=(body,key,host=0)=>({body,key,host})
const ok=(r,s=200)=>{assert.equal(r.s,s,JSON.stringify(r));return r.j.data}
const quiet=async()=>JSON.stringify({orders:await db.orders.findMany(),wallet:await db.walletTransactions.count(),payment:await db.payments.count(),shipment:await db.subOrders.findMany({orderBy:{id:'asc'}}),address:await db.addresses.count(),stock:await db.warehouseSkuLocationStocks.count(),alliance:await db.warehouseLocations.findMany(),notices:await db.notifications.count(),tracking:await db.orderTracking.count(),receipts:await db.buyerGoodsReceipts.count(),dates:await db.orderReschedules.count()})
try{
 assert.equal(await db.users.count(),0)
 for(const [id,userType] of [['buyer','buyer'],['other','buyer'],['seller','supplier'],['neighbor','supplier'],['pending','supplier'],['driver','driver']]){
  await db.users.create({data:{id,userType,authProvider:'email',email:id+'@example.invalid',accountStatus:'active'}});tokens[id]=await createSession(id)
 }
 for(const [id,u] of [['p','seller'],['p2','neighbor'],['p3','pending']])await db.supplierProfiles.create({data:{id,userId:u,companyName:'Fixture '+u,verificationStatus:u==='pending'?'pending':'approved',...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(x=>[x,'private-fixture']))}})
 await db.warehouseLocations.create({data:{id:'ship-from-only',supplierId:'p',name:'Dispatch warehouse',addressLine1:'Ship-from only',city:'ঢাকা',district:'ঢাকা'}})
 await db.orders.create({data:{id:'order',orderNumber:'TEST-PICKUP-081',buyerId:'buyer',totalAmount:99,paymentStatus:'unpaid'}})
 for(const [id,supplierId,status] of [['a','p','confirmed'],['sibling','p','packed'],['neighbor-sub','p2','packed'],['shipped','p','shipped'],['assigned','p','packed']])await db.subOrders.create({data:{id,supplierId,status,orderId:'order',subtotal:20}})
 await db.deliveryAssignments.create({data:{subOrderId:'assigned',driverId:'driver',status:'active'}})
 const before=await quiet()
 assert.equal((await req('/api/warehouses')).j.data[0].id,'ship-from-only');assert.deepEqual(ok(await req(pub)).items,[])
 assert.equal((await req(own,'buyer')).s,403);assert.equal((await req(own)).s,401);assert.equal((await req(own,'pending',post(mk(base),k))).s,403)
 assert.equal((await req(own,'seller',{key:k})).s,404);assert.equal((await req(own,'seller',post(mk(base),k,2))).s,503)
 for(const v of [{...base,openingHours:[{day:2,opensAt:'21:00',closesAt:'10:00'}]},{...base,openingHours:[{day:2,opensAt:'09:00',closesAt:'12:00'},{day:2,opensAt:'11:00',closesAt:'16:00'}]},{...base,coordinates:{latitude:91,longitude:90}},{...base,declaredDailyVisits:-1}])assert.equal((await req(own,'seller',post(mk(v),k))).s,422)
 const creation=await Promise.all(hosts.slice(0,2).map((_,i)=>req(own,'seller',post(mk(base),k,i))));assert.deepEqual(creation.map(r=>r.s).sort(),[200,201]);assert.deepEqual(creation[0].j.data,creation[1].j.data)
 const point=creation[0].j.data.id;assert.equal(await db.supplierPickupPoints.count(),1);assert.equal((await req(own,'seller',post(mk({...base,city:'revised'}),k))).s,409)
 assert.equal((await req(own,'neighbor',{key:k})).s,404);assert.deepEqual(ok(await req(own,'seller',{key:k})),creation[0].j.data)
 const detailed={...base,name:'প্রবেশ দুই',publicAddress:'Public entrance two',coordinates:{latitude:23.81,longitude:90.41},declaredDailyVisits:12,openingHours:[{day:7,opensAt:'20:00',closesAt:'24:00'},{day:2,opensAt:'08:00',closesAt:'12:00'}]}
 const second=ok(await req(own,'seller',post(mk(detailed),randomUUID())),201).id,zero=ok(await req(own,'seller',post(mk({...base,declaredDailyVisits:0}),randomUUID())),201).id,otherPt=ok(await req(own,'neighbor',post(mk(base),randomUUID())),201).id
 let points=ok(await req(pub,null,{q:{supplierId:'p',district:'ঢাকা'}})).items;assert.equal(points.length,3)
 const one=points.find(x=>x.id===point),two=points.find(x=>x.id===second);assert.equal(one.capacity,null);assert.equal(one.coordinates,null);assert.equal(one.openingHours,null)
 assert.deepEqual(two.coordinates,detailed.coordinates);assert.deepEqual(two.openingHours.weekly,[...detailed.openingHours].reverse());assert.equal(two.openingHours.timeZone,'Asia/Dhaka');assert.equal(two.capacity.isLiveAvailability,false);assert.equal(two.capacity.declaredDailyVisits,12);assert.equal(points.find(x=>x.id===zero).capacity.declaredDailyVisits,0)
 assert(!JSON.stringify(points).includes('private-fixture'));assert(!JSON.stringify(points).includes('@example'));assert.equal(two.stockDisclosed,false);assert.equal(two.reservationAvailable,false)
 assert.deepEqual(ok(await req(shipment,'buyer',{q})).offers,[]);assert.equal((await req(shipment,'buyer',{q,key:selKey})).s,404)
 assert.equal((await req(shipment,'other',{q})).s,404);assert.equal((await req(shipment,'neighbor',{q})).s,404);assert.equal((await req(shipment,'driver',{q})).s,403)
 const offer=(pointId,subOrderId='a',pointRevision=1,expectedOfferRevision=null)=>({action:'offer',subOrderId,pointId,pointRevision,expectedOfferRevision,offerForSelectedShipment:true})
 for(const [p,s,status] of [[zero,'a',409],[otherPt,'a',409],[point,'shipped',409],[point,'assigned',409],[point,'neighbor-sub',404]])assert.equal((await req(shipment,'seller',post(offer(p,s)))).s,status)
 assert.equal((await req(shipment,'buyer',post(offer(point)))).s,403)
 const a=ok(await req(shipment,'seller',post(offer(point))),201),b=ok(await req(shipment,'seller',post(offer(second))),201)
 assert.deepEqual(ok(await req(shipment,'seller',post(offer(point)))),a);assert.equal(ok(await req(shipment,'seller',{q:{...q,view:'offer_status',pointId:point}})).offer.id,a.id)
 assert.equal(ok(await req(shipment,'buyer',{q})).offers.length,2);assert.deepEqual(ok(await req(shipment,'buyer',{q:{subOrderId:'sibling'}})).offers,[])
 const select=(o,prev=null)=>({action:'select',subOrderId:'a',pointId:o.pointId,pointRevision:o.pointRevision,offerId:o.id,offerRevision:o.revision,previousSelectionId:prev})
 const orig=await Promise.all([0,1].map(i=>req(shipment,'buyer',post(select(a),selKey,i))));assert.deepEqual(orig.map(x=>x.s).sort(),[200,201]);assert.deepEqual(orig[0].j.data,orig[1].j.data)
 const first=orig[0].j.data
 for(const x of ['reservationCreated','stockReserved','appointmentBooked','freightChanged','deliveryMethodChanged','readyForCollection'])assert.equal(first[x],false)
 assert.equal((await req(shipment,'buyer',post(select(b),selKey))).s,409);assert.equal((await req(shipment,'buyer',post(select(b),randomUUID()))).s,409)
 const key2=randomUUID(),rep=ok(await req(shipment,'buyer',post(select(b,first.id),key2)),201);assert.equal(rep.replacesSelectionId,first.id);assert.equal(rep.point.id,second)
 assert.equal(ok(await req(shipment,'buyer',{q})).currentSelectionEligibility,'still_offered')
 assert.equal(ok(await req(shipment,'seller',{q})).currentSelection.id,rep.id)
 assert.equal((await req(own,'neighbor',{method:'PATCH',body:{action:'unpublish',id:second,expectedRevision:1}})).s,404)
 const newDetails={...detailed,publicAddress:'Changed-only after buyer review'}
 const patch=v=>req(own,'seller',{method:'PATCH',body:v})
 ok(await patch({action:'publish',id:second,expectedRevision:1,publishPublicDetails:true,details:newDetails}));assert.equal((await patch({action:'unpublish',id:second,expectedRevision:1})).s,409)
 const changed=ok(await req(shipment,'buyer',{q}));assert.equal(changed.currentSelectionEligibility,'no_longer_offered');assert.equal(changed.currentSelection.point.publicAddress,detailed.publicAddress);assert.equal(changed.offers.length,1)
 assert.equal((await req(shipment,'buyer',post(select(b,rep.id),randomUUID()))).s,409);assert.equal(ok(await req(shipment,'buyer',{q,key:key2})).point.publicAddress,detailed.publicAddress)
 const os=ok(await req(shipment,'seller',{q:{...q,view:'offer_status',pointId:second}})).offer;assert.equal(os.offered,false)
 const reoffer=ok(await req(shipment,'seller',post(offer(second,'a',2,os.revision))));assert.equal(reoffer.pointRevision,2)
 ok(await req(shipment,'seller',post({action:'withdraw_offer',subOrderId:'a',offerId:reoffer.id,expectedOfferRevision:reoffer.revision})))
 ok(await patch({action:'unpublish',id:point,expectedRevision:1}));assert(!ok(await req(pub)).items.some(x=>x.id===point));assert(ok(await req(own,'seller')).items.some(x=>x.id===point&&x.published===false))
 assert.deepEqual(ok(await req(shipment,'buyer',{q,key:selKey})),first);assert.deepEqual(ok(await req(shipment,'buyer',post(select(a),selKey,2))),first);assert.equal(ok(await req(shipment,'buyer',{q,host:2})).capabilities.reason,'operator_not_configured');assert.deepEqual(ok(await req(pub,null,{host:2})).items,[])
 const all=ok(await req(shipment,'buyer',{q:{...q,view:'history',limit:'1'}})),tail=ok(await req(shipment,'buyer',{q:{...q,view:'history',limit:'1',cursor:all.nextCursor}}));assert.deepEqual([all.items[0].id,tail.items[0].id],[rep.id,first.id])
 assert.equal((await req(shipment,'seller',{q:{...q,view:'history',cursor:all.nextCursor}})).s,400);assert.equal((await req(shipment,'buyer',{q:{subOrderId:'sibling'},key:selKey})).s,404)
 assert.equal(await quiet(),before);assert.equal(await db.buyerPickupSelections.count(),2);assert.equal(await db.shipmentPickupChoice.count(),1);assert.equal(await db.auditLogs.count({where:{action:'buyer_selected_pickup_preference'}}),2)
 await db.subOrders.update({where:{id:'a'},data:{status:'delivered'}});assert.equal(ok(await req(shipment,'buyer',{q,key:selKey})).filedAt,first.filedAt);assert.equal(ok(await req(shipment,'buyer',{q})).currentSelectionEligibility,'shipment_not_eligible')
 const date=new Date('2025-01-01T00:00:00Z')
 const rows=Array.from({length:57},(_,i)=>({id:'archive-'+String(i).padStart(2,'0'),supplierId:'p',ownerUserId:'seller',requestKey:randomUUID(),creationIntent:JSON.stringify(base),name:base.name,district:'archive',city:base.city,publicAddress:base.publicAddress,createdAt:date}))
 await db.supplierPickupPoints.createMany({data:rows});const page=ok(await req(pub,null,{q:{district:'archive',limit:'20'}}));assert.equal(page.items.length,20)
 await db.supplierPickupPoints.delete({where:{id:page.items.at(-1).id}});assert.equal((await req(pub,null,{q:{district:'other',cursor:page.nextCursor}})).s,400)
 const rest=ok(await req(pub,null,{q:{district:'archive',limit:'50',cursor:page.nextCursor}}));assert.deepEqual([...page.items,...rest.items].map(x=>x.id),rows.map(x=>x.id).reverse());assert.equal(rest.nextCursor,null)
 console.log('PASS 081: only opted-in supplier points, independent hours/pin/capacity, 57 tied directory rows and removed boundary; per-shipment offers, locked and foreign shipments, concurrent immutable buyer original/updated preference, changed address and original after closure/opt-out. No stock, dispatch, financial or reservation writes.')
}finally{await db.$disconnect()}
