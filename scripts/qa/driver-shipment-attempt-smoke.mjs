// Two local application servers, isolated actors and reassigned shipment. No SMS, external courier or provider.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {realpathSync} from 'node:fs'
const file=process.env.DATABASE_URL?.slice(5),hosts=[process.env.QA_BASE,process.env.QA_SECOND_ORIGIN]
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!file||!/^\/tmp\/zylod-driver-attempt-[\w-]+\.sqlite$/.test(file)||file!==realpathSync(file)||new Set(hosts).size!==2||!hosts.every(h=>/^http:\/\/127\.0\.0\.1:\d+$/.test(h)))throw Error('Dedicated private two-process loopback fixture only')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
const api='/api/delivery/orders/o/attempts',tokens={}
async function req(actor,query,body,key,host=hosts[0]){
 const r=await fetch(host+api+(query?'?'+new URLSearchParams(query):''),{method:body?'POST':'GET',headers:{...(actor?{Authorization:'Bearer '+tokens[actor]}:{}),...(body?{'Content-Type':'application/json'}:{}),...(key?{'Idempotency-Key':key}:{})},...(body?{body:JSON.stringify(body)}:{})})
 return {s:r.status,j:await r.json(),cache:r.headers.get('cache-control')}
}
try{
 assert.equal(await db.users.count(),0)
 for(const [id,role] of [['client','buyer'],['other','buyer'],['one','driver'],['two','driver'],['seller','supplier'],['admin','admin']]){
  await db.users.create({data:{id,userType:role,authProvider:'email',email:id+'-not-to-be-disclosed@example.invalid'}});tokens[id]=await createSession(id)
 }
 await db.supplierProfiles.create({data:{id:'mill',userId:'seller',companyName:'Synthetic shipping fixture',...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'fixture']))}})
 await db.orders.create({data:{id:'o',orderNumber:'QA-attempt-079',buyerId:'client',totalAmount:100,paymentStatus:'unpaid'}})
 for(const id of ['s','sibling'])await db.subOrders.create({data:{id,orderId:'o',supplierId:'mill',status:'shipped',subtotal:50}})
 const unrelated=async()=>JSON.stringify({shipment:await db.subOrders.findMany(),orders:await db.orders.findMany(),pays:await db.payments.findMany(),wallet:await db.walletTransactions.findMany(),tracking:await db.orderTracking.findMany(),physical:await db.buyerGoodsReceipts.findMany(),reschedule:await db.orderReschedules.findMany(),notices:await db.notifications.findMany(),photos:await db.driverShipmentPhotos.count()})
 const before=await unrelated(),q={subOrderId:'s'},key=randomUUID(),now=Date.now(),iso=(d)=>new Date(now+d).toISOString()
 await db.deliveryAssignments.create({data:{id:'a',subOrderId:'s',driverId:'one',status:'active',assignedAt:new Date(now-120_000)}})
 const cmd={subOrderId:'s',expectedAssignmentId:'a',reason:'receiving_site_closed',attemptedAt:iso(-60_000)}
 assert.deepEqual((await req('client',q)).j.data.attempts,[]);assert.equal((await req('one',q,null,key)).s,404);assert.equal(await db.driverShipmentAttempts.count(),0)
 assert.equal((await req('client',null,cmd,key)).s,403);assert.equal((await req('one',q)).j.data.capabilities.canFile,true);assert.equal((await req('client',q)).j.data.capabilities.canFile,false)
 for(const [actor,s] of [[null,401],['other',404],['two',404],['seller',403],['admin',403]])assert.equal((await req(actor,q)).s,s)
 for(const edit of [{reason:'refused_payment'},{attemptedAt:iso(-300_000)},{attemptedAt:iso(300_000)},{fee:45},{rescheduled:true}])assert.equal((await req('one',null,{...cmd,...edit},key)).s,422)
 const pair=await Promise.all(hosts.map(h=>req('one',null,cmd,key,h)));assert.deepEqual(pair.map(x=>x.s).sort(),[200,201],JSON.stringify(pair))
 const orig=pair[0].j.data;assert.deepEqual(pair[1].j.data,orig);assert.equal(orig.source,'assigned_driver_report');assert.equal(orig.attemptedAt,cmd.attemptedAt);assert.equal(orig.reason,'receiving_site_closed');assert(Date.parse(orig.filedAt)>=Date.parse(orig.attemptedAt))
 for(const x of ['carrierVerified','buyerAcknowledged','feeAssessed','rescheduled'])assert.equal(orig[x],false)
 assert(!('driverId' in orig||'buyerId' in orig));assert.equal((await req('one',null,{...cmd,reason:'address_not_located'},key)).s,409);assert.equal((await req('one',null,cmd,randomUUID())).j.code,'ATTEMPT_TIME_ALREADY_FILED')
 assert.equal(await db.driverShipmentAttempts.count(),1);assert.equal(await db.auditLogs.count({where:{action:'driver_reported_missed_delivery_attempt'}}),1)
 assert.deepEqual((await req('client',q)).j.data.attempts,[orig]);assert.deepEqual((await req('client',{subOrderId:'sibling'})).j.data.attempts,[])
 await db.deliveryAssignments.update({where:{id:'a'},data:{status:'cancelled'}});await db.deliveryAssignments.create({data:{id:'b',subOrderId:'s',driverId:'two',status:'active',assignedAt:new Date(now-5000)}})
 assert.equal((await req('one',q)).j.data.capabilities.canFile,false);assert.deepEqual((await req('one',q,null,key)).j.data,orig);assert.deepEqual((await req('one',null,cmd,key)).j.data,orig)
 assert.equal((await req('one',null,{...cmd,attemptedAt:iso(-1000)},randomUUID())).s,409);assert.deepEqual((await req('two',q)).j.data.attempts,[]);assert.equal((await req('two',q,null,key)).s,404)
 const cmd2={...cmd,expectedAssignmentId:'b',attemptedAt:iso(-4000),reason:'site_access_unavailable'}
 const second=await req('two',null,cmd2,key);assert.equal(second.s,201);assert.notEqual(second.j.data.id,orig.id);assert.deepEqual((await req('two',q)).j.data.attempts,[second.j.data])
 const timer=new Date(now-3*86400000)
 await db.driverShipmentAttempts.createMany({data:Array.from({length:52},(_,i)=>({id:'old-'+i.toString().padStart(2,'0'),orderId:'o',subOrderId:'s',buyerId:'client',assignmentId:'a',driverId:'one',requestKey:randomUUID(),reason:'other_unspecified',attemptedAt:new Date(timer.getTime()+i*1000),filedAt:timer}))})
 let cursor;const ids=[];do{const page=(await req('client',{...q,limit:'15',...cursor&&{cursor}})).j.data;ids.push(...page.attempts.map(x=>x.id));cursor=page.nextCursor;if(ids.length===15){assert.equal((await req('client',{subOrderId:'sibling',cursor})).s,400);await db.driverShipmentAttempts.delete({where:{id:ids.at(-1)}})}}while(cursor)
 assert.equal(ids.length,54);assert.equal(new Set(ids).size,54);assert.equal(await unrelated(),before)
 await db.subOrders.update({where:{id:'s'},data:{status:'delivered'}});assert.equal((await req('two',q)).j.data.capabilities.reason,'shipment_not_in_transit')
 assert.deepEqual((await req('two',q,null,key)).j.data,second.j.data);assert.equal((await req('two',null,{...cmd2,attemptedAt:iso(-1000)},randomUUID())).s,409)
 console.log('PASS 079: exact original across two real servers, actual two actors and separate shipment, own retired history, truthful event vs filing times, 54 tied-date entries/deleted cursor. No fee, order/carrier update, physical receipt, transfer, notification or booked slot.')
}finally{await db.$disconnect()}
