// Two local application servers, isolated actors and reassigned shipment. No SMS, external courier or provider.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {realpathSync} from 'node:fs'
const file=process.env.DATABASE_URL?.slice(5),hosts=[process.env.QA_BASE,process.env.QA_SECOND_ORIGIN]
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!file||!/^\/tmp\/zylod-driver-window-[\w-]+\.sqlite$/.test(file)||file!==realpathSync(file)||new Set(hosts).size!==2||!hosts.every(h=>/^http:\/\/127\.0\.0\.1:\d+$/.test(h)))throw Error('Dedicated private two-process loopback fixture only')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
const api='/api/delivery/orders/o/windows',tokens={}
async function req(actor,query,body,key,host=hosts[0]){
 const r=await fetch(host+api.replace('/o/',query?.subOrderId==='external'||body?.subOrderId==='external'?'/p/':'/o/')+(query?'?'+new URLSearchParams(query):''),{method:body?'POST':'GET',headers:{...(actor?{Authorization:'Bearer '+tokens[actor]}:{}),...(body?{'Content-Type':'application/json'}:{}),...(key?{'Idempotency-Key':key}:{})},...(body?{body:JSON.stringify(body)}:{})})
 return {s:r.status,j:await r.json(),cache:r.headers.get('cache-control')}
}
try{
 assert.equal(await db.users.count(),0)
 for(const [id,role] of [['client','buyer'],['other','buyer'],['one','driver'],['two','driver'],['seller','supplier'],['admin','admin']]){
  await db.users.create({data:{id,userType:role,authProvider:'email',email:id+'-not-to-be-disclosed@example.invalid'}});tokens[id]=await createSession(id)
 }
 await db.supplierProfiles.create({data:{id:'mill',userId:'seller',companyName:'Synthetic shipping fixture',...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'fixture']))}})
 await db.orders.create({data:{id:'o',orderNumber:'QA-window-080',buyerId:'client',totalAmount:100,paymentStatus:'unpaid'}})
 for(const id of ['s','sibling'])await db.subOrders.create({data:{id,orderId:'o',supplierId:'mill',status:'shipped',subtotal:50}})
 const disabled=process.env.QA_DISABLED_ORIGIN;if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(disabled)||hosts.includes(disabled))throw Error('Third distinct loopback disabled application required')
 await db.orders.create({data:{id:'p',orderNumber:'QA-080-separate',buyerId:'other',totalAmount:10,paymentStatus:'unpaid'}})
 await db.subOrders.create({data:{id:'external',orderId:'p',supplierId:'mill',status:'shipped',subtotal:10}})
 for(const [subOrderId,id] of [['s','a'],['sibling','b'],['external','c']])await db.deliveryAssignments.create({data:{id,subOrderId,driverId:'one',status:'active'}})
 const base=Date.now()+86400000,time=(n)=>new Date(base+n*60000).toISOString(),q={subOrderId:'s'},buyer='client',driver='one'
 const unrelated=async()=>JSON.stringify({orders:await db.orders.findMany(),subs:await db.subOrders.findMany(),payments:await db.payments.findMany(),ledger:await db.walletTransactions.findMany(),tracking:await db.orderTracking.findMany(),receipt:await db.buyerGoodsReceipts.findMany(),reschedule:await db.orderReschedules.findMany(),attempt:await db.driverShipmentAttempts.findMany(),notice:await db.notifications.findMany()})
 const before=await unrelated(),offer=(subOrderId,expectedAssignmentId,from,to)=>({action:'offer',subOrderId,expectedAssignmentId,startsAt:time(from),endsAt:time(to)}),book=(o,previousBookingId=null)=>({action:'book',subOrderId:o.subOrderId,expectedAssignmentId:o.assignmentId,offerId:o.id,offerRevision:o.offeredRevision,previousBookingId}),key=randomUUID(),bk=randomUUID(),cmd=offer('s','a',10,50)
 assert.deepEqual((await req(buyer,q)).j.data.offers,[]);assert.equal((await req(buyer,q,null,bk)).s,404);assert.equal((await req(driver,q,null,key)).s,404);assert.equal(await db.driverWindowOffers.count(),0)
 assert.equal((await req(buyer,q,null,null,disabled)).j.data.capabilities.reason,'operator_not_configured');assert.equal((await req(driver,null,cmd,key,disabled)).s,503)
 assert.equal((await req(buyer,null,cmd,key)).s,403);assert.equal((await req('other',q)).s,404);assert.equal((await req('two',q)).s,404);assert.equal((await req('admin',q)).s,403)
 assert.equal((await req(driver,null,{...cmd,fee:25},key)).s,422);assert.equal((await req(driver,null,{...cmd,endsAt:cmd.startsAt},key)).s,422)
 const offerRace=await Promise.all(hosts.map(h=>req(driver,null,cmd,key,h)));assert.deepEqual(offerRace.map(x=>x.s).sort(),[200,201],JSON.stringify(offerRace))
 const o=offerRace[0].j.data;assert.deepEqual(offerRace[1].j.data,o);assert.equal(o.source,'assigned_driver_offer');assert.equal(o.feeQuote,null)
 const option=(await req(buyer,q)).j.data.offers[0];assert.equal(option.id,o.id);assert.equal(option.available,true)
 assert.equal((await req('one',null,book(o),bk)).s,403);assert.equal((await req(buyer,null,{...book(o),offerRevision:2},bk)).s,409);assert.equal(await db.buyerWindowBookings.count(),0)
 const pair=await Promise.all(hosts.map(h=>req(buyer,null,book(o),bk,h)));assert.deepEqual(pair.map(x=>x.s).sort(),[200,201],JSON.stringify(pair))
 const orig=pair[0].j.data;assert.deepEqual(pair[1].j.data,orig);assert.equal(orig.confirmation,'recorded_with_assigned_driver');assert.equal(orig.externalCarrierConfirmed,false);assert.equal(orig.deliveryGuaranteed,false);assert.equal(orig.collectionAuthorized,false);assert.equal(orig.feeQuote,null)
 let home=(await req(buyer,q)).j.data;assert.deepEqual(home.currentBooking,orig);assert.equal(home.currentBookingStatus,'upcoming')
 assert.equal((await req(driver,null,{action:'withdraw_offer',subOrderId:'s',expectedAssignmentId:'a',offerId:o.id,offerRevision:1})).s,409)
 const overlap=(await req(driver,null,offer('external','c',20,30),randomUUID())).j.data
 const otherQ={subOrderId:'external'};assert.equal((await req('other',otherQ)).j.data.offers[0].available,false);assert.equal((await req('other',null,book(overlap),randomUUID())).j.code,'WINDOW_NO_LONGER_AVAILABLE')
 // Another future window on this shipment is a replacement only with the exact prior booking.
 const second=(await req(driver,null,offer('s','a',60,70),randomUUID())).j.data
 assert.equal((await req(buyer,null,book(second),randomUUID())).j.code,'CURRENT_BOOKING_CHANGED')
 const secondKey=randomUUID(),r2=await req(buyer,null,book(second,orig.id),secondKey);assert.equal(r2.s,201);assert.equal(r2.j.data.replacesBookingId,orig.id)
 assert.deepEqual((await req(buyer,q,null,bk)).j.data,orig);assert.deepEqual((await req(driver,q,null,key)).j.data,o);assert.deepEqual((await req(buyer,null,book(o),bk)).j.data,orig);assert.equal((await req(buyer,null,book(second,orig.id),bk)).s,409)
 assert.equal((await req('other',otherQ)).j.data.offers[0].available,true)
 const third=(await req(driver,null,offer('sibling','b',25,35),randomUUID())).j.data,ka=randomUUID(),kb=randomUUID()
 // Two distinct buyers and orders book overlapping offers concurrently; no artificial serialized client.
 const competing=await Promise.all([req('other',null,book(overlap),ka,hosts[0]),req(buyer,null,book(third),kb,hosts[1])]);assert.deepEqual(competing.map(x=>x.s).sort(),[201,409],JSON.stringify(competing));assert.equal(competing.find(x=>x.s===409).j.code,'WINDOW_NO_LONGER_AVAILABLE')
 const adjacent=(await req(driver,null,offer('sibling','b',70,80),randomUUID())).j.data
 const curr=(await req(buyer,{subOrderId:'sibling'})).j.data.currentBooking;assert.equal((await req(buyer,null,book(adjacent,curr?.id??null),randomUUID())).s,201)
 const withdrawn=(await req(driver,null,offer('s','a',101,130),randomUUID())).j.data,w={action:'withdraw_offer',subOrderId:'s',expectedAssignmentId:'a',offerId:withdrawn.id,offerRevision:1};assert.equal((await req(driver,null,w)).s,200);assert.equal((await req(driver,null,w)).s,200);assert.equal((await req(buyer,null,book(withdrawn,r2.j.data.id),randomUUID())).s,409)
 const expired=(await req(driver,null,offer('s','a',145,165),randomUUID())).j.data;await db.driverWindowOffers.update({where:{id:expired.id},data:{startsAt:new Date(Date.now()-60000)}});assert.equal((await req(buyer,null,book(expired,r2.j.data.id),randomUUID())).s,409)
 const hist=(await req(buyer,{...q,view:'bookings',limit:'1'})).j.data;assert.equal(hist.items[0].id,r2.j.data.id);assert.equal((await req(buyer,{...q,view:'bookings',limit:'1',cursor:hist.nextCursor})).j.data.items[0].id,orig.id)
 assert.equal((await req('other',otherQ,null,bk)).s,404);assert.equal((await req(buyer,q,null,bk,disabled)).s,200)
 await db.deliveryAssignments.update({where:{id:'a'},data:{status:'cancelled'}});await db.deliveryAssignments.create({data:{id:'replacement',subOrderId:'s',driverId:'two',status:'active'}})
 assert.equal((await req(buyer,q)).j.data.currentBooking,null);assert.deepEqual((await req('two',{...q,view:'bookings'})).j.data.items,[]);assert.deepEqual((await req(buyer,q,null,bk)).j.data,orig);assert.equal((await req(driver,q,null,key)).s,200)
 assert.equal(await unrelated(),before);assert.equal(await db.auditLogs.count({where:{entityId:orig.id,action:'buyer_accepted_assigned_driver_window'}}),1)
 console.log('PASS 080: actual manually offered windows, two distinct buyers/orders raced for one assigned driver; winner committed, other 409, no double-booking. Old revision, withdrawn/expired offer, interrupted registration, prior replacement, re-assignment, original history and operator-off all preserved. No external carrier/slot or financial/legacy tracking mutation.')
}finally{await db.$disconnect()}
