// Two local application servers, isolated actors and reassigned shipment. No SMS, external courier or provider.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {realpathSync} from 'node:fs'
const file=process.env.DATABASE_URL?.slice(5),hosts=[process.env.QA_BASE,process.env.QA_SECOND_ORIGIN]
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!file||!/^\/tmp\/zylod-assigned-chat-[\w-]+\.sqlite$/.test(file)||file!==realpathSync(file)||new Set(hosts).size!==2||!hosts.every(h=>/^http:\/\/127\.0\.0\.1:\d+$/.test(h)))throw Error('Dedicated private two-process loopback fixture only')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
const api='/api/delivery/orders/o/messages',tokens={}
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
 await db.orders.create({data:{id:'o',orderNumber:'QA-chat-076',buyerId:'client',totalAmount:100,paymentStatus:'unpaid'}})
 for(const id of ['s','sibling'])await db.subOrders.create({data:{id,orderId:'o',supplierId:'mill',status:'shipped',subtotal:50}})
 const baseline=async()=>JSON.stringify({orders:await db.orders.findMany(),pays:await db.payments.findMany(),wallet:await db.walletTransactions.findMany(),carrier:await db.orderTracking.findMany(),productChat:await db.messages.findMany(),notifications:await db.notifications.findMany()})
 const before=await baseline(),q={subOrderId:'s'},key=randomUUID(),text='লোডিং গেটে ট্রলি আছে।'
 assert.equal((await req('client',q)).j.data.capabilities.reason,'no_current_assignment');assert.equal(await db.deliveryMessageThreads.count(),0)
 await db.deliveryAssignments.create({data:{id:'a',subOrderId:'s',driverId:'one',status:'active'}})
 const blank=(await req('one',q)).j.data;assert.equal(blank.assignmentId,'a');assert.equal(blank.conversationId,null);assert.equal(blank.capabilities.canAttach,false);assert.equal(blank.capabilities.canSend,true)
 assert.equal((await req('client',q,null,key)).s,404);assert.equal(await db.deliveryMessageThreads.count(),0)
 for(const [actor,status] of [['other',404],['two',404],['seller',403],['admin',403]])assert.equal((await req(actor,q)).s,status)
 const cmd={subOrderId:'s',expectedAssignmentId:'a',text}
 const pair=await Promise.all(hosts.map(h=>req('client',null,cmd,key,h)))
 assert.deepEqual(pair.map(x=>x.s).sort(),[200,201],JSON.stringify(pair));const original=pair[0].j.data
 assert.deepEqual(original,pair[1].j.data);assert.equal(original.text,text);assert.equal(original.senderRole,'buyer');assert.equal(original.acknowledgement,'recorded');assert.equal(original.readAt,null)
 assert.equal((await req('client',null,{...cmd,text:'different'},key)).j.code,'MESSAGE_INTENT_CHANGED');assert.equal((await req('client',null,{...cmd,attachmentUrl:'unavailable'},randomUUID())).s,422)
 const reply=(await req('one',null,{...cmd,text:'গেটে পৌঁছে জানাব।'},key)).j.data
 assert.equal(reply.senderRole,'driver');assert.notEqual(reply.id,original.id);assert.equal(reply.conversationId,original.conversationId)
 let data=(await req('client',q)).j.data;assert.deepEqual(data.messages.map(x=>x.id),[reply.id,original.id]);assert(!JSON.stringify(data).includes('not-to-be-disclosed'))
 assert.equal((await req('client',{subOrderId:'sibling'},null,key)).s,404)
 // Reassignment must preserve the old conversation but never hand it to the replacement driver.
 await db.deliveryAssignments.update({where:{id:'a'},data:{status:'cancelled'}})
 await db.deliveryAssignments.create({data:{id:'b',subOrderId:'s',driverId:'two',status:'active'}})
 assert.deepEqual((await req('client',{...q,assignmentId:'a'},null,key)).j.data,original)
 assert.deepEqual((await req('client',null,cmd,key)).j.data,original)
 assert.equal((await req('client',null,cmd,randomUUID())).j.code,'DELIVERY_ASSIGNMENT_CHANGED')
 assert.equal((await req('two',{...q,assignmentId:'a'})).s,404)
 assert.equal((await req('one',{...q,assignmentId:'b'})).s,404)
 assert.equal((await req('one',{...q,assignmentId:'a'})).j.data.capabilities.canSend,false)
 assert.deepEqual((await req('two',q)).j.data.messages,[])
 const next=await req('two',null,{subOrderId:'s',expectedAssignmentId:'b',text:'Only the replacement thread.'},randomUUID())
 assert.equal(next.s,201);assert.notEqual(next.j.data.conversationId,original.conversationId)
 const history=(await req('client',{...q,view:'history',limit:'1'})).j.data
 assert.equal(history.items.length,1);const rest=(await req('client',{...q,view:'history',limit:'1',cursor:history.nextCursor})).j.data
 assert.deepEqual(new Set([...history.items,...rest.items].map(x=>x.assignmentId)),new Set(['a','b']))
 assert.deepEqual((await req('one',{...q,view:'history'})).j.data.items.map(x=>x.assignmentId),['a'])
 assert.equal(await db.deliveryThreadMessages.count(),3)
 // Stored fixture history with a tied clock; live append and reads share the same cursor contract.
 const fixed=new Date('2025-01-01T12:00:00Z')
 await db.deliveryThreadMessages.createMany({data:Array.from({length:53},(_,i)=>({id:'synthetic-old-'+String(i).padStart(3,'0'),threadId:original.conversationId,senderId:'one',senderRole:'driver',requestKey:randomUUID(),text:'Private fixture archive '+i,sentAt:fixed}))})
 const all=[],pageQuery={...q,assignmentId:'a',limit:'16'};let cursor
 do{const r=await req('client',{...pageQuery,...(cursor?{cursor}:{})});assert.equal(r.s,200);all.push(...r.j.data.messages.map(x=>x.id));cursor=r.j.data.nextCursor
   if(all.length===16){assert.equal((await req('client',{...q,assignmentId:'b',cursor})).s,400);await db.deliveryThreadMessages.delete({where:{id:all.at(-1)}})}
 }while(cursor)
 assert.equal(all.length,55);assert.equal(new Set(all).size,55)
 await db.subOrders.update({where:{id:'s'},data:{status:'delivered'}})
 assert.equal((await req('two',q)).j.data.capabilities.reason,'shipment_closed')
 assert.equal((await req('two',null,{subOrderId:'s',expectedAssignmentId:'b',text:'new'},randomUUID())).s,409)
 assert.equal(await baseline(),before)
 console.log('PASS 076: first read did not create a thread; two real servers filed one buyer message, driver reply used its own actor key, replacement never saw previous messages, retired thread stayed read-only, exact lost acknowledgement recovered and 55 tied messages survived deleted boundary. No contact fields, external sends, carrier or finance writes.')
}finally{await db.$disconnect()}
