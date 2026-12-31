import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {realpathSync,writeFileSync} from 'node:fs'
const file=process.env.DATABASE_URL?.slice(5),hs=[process.env.QA_BASE,process.env.QA_SECOND_ORIGIN],out=process.argv[2]
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!file||!/^\/tmp\/zylod-reschedule-original-[\w-]+\.sqlite$/.test(file)||file!==realpathSync(file)||new Set(hs).size!==2||!hs.every(h=>/^http:\/\/127\.0\.0\.1:\d+$/.test(h))||out&&!/^\/tmp\/zylod-reschedule-original-[\w-]+\/actors\.json$/.test(out))throw Error('Dedicated local two-server fixture only')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts'),tokens={}
async function api(role,id,suffix='',body,key,host=hs[0]){
 const r=await fetch(host+'/api/orders/'+id+'/reschedule'+suffix,{method:body?'POST':'GET',headers:{...role&&{Authorization:'Bearer '+tokens[role]},...body&&{'Content-Type':'application/json'},...key&&{'Idempotency-Key':key}},...body&&{body:JSON.stringify(body)}});return {s:r.status,j:await r.json()}
}
try{
 assert.equal(await db.users.count(),0)
 for(const [id,userType] of [['buyer','buyer'],['other','buyer'],['open','supplier'],['closed','supplier'],['unrelated','supplier'],['admin','admin']]){
  await db.users.create({data:{id,userType,authProvider:'email'}});tokens[id]=await createSession(id)
  if(userType==='supplier')await db.supplierProfiles.create({data:{id:id+'-mill',userId:id,companyName:'Fixture '+id,...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'fixture']))}})
 }
 for(const id of ['o','previous','empty','archived'])await db.orders.create({data:{id,orderNumber:'QA-preference-'+id,buyerId:'buyer',totalAmount:99,paymentStatus:'unpaid'}})
 for(const [id,orderId,supplierId,status] of [['s','o','open-mill','shipped'],['s2','o','open-mill','packed'],['s3','o','closed-mill','delivered'],['s4','o','closed-mill','cancelled'],['l','previous','open-mill','confirmed'],['a','archived','closed-mill','returned']])await db.subOrders.create({data:{id,orderId,supplierId,status,subtotal:50}})
 const originally=await db.orders.findMany(),ledger=async()=>JSON.stringify({p:await db.payments.findMany(),w:await db.walletTransactions.findMany(),track:await db.orderTracking.findMany(),book:await db.buyerWindowBookings.findMany(),goods:await db.buyerGoodsReceipts.findMany()})
 const before=await ledger(),k=randomUUID(),next=randomUUID(),later=d=>new Date(Date.now()+86400000*d).toISOString().slice(0,10)
 const terms={requestedDate:later(5),window:'afternoon',instructions:'গুদামের এক নম্বর গেট।'},otherTerms={requestedDate:later(7),window:'morning',instructions:'দিনের সুপারভাইজারের সঙ্গে দেখা করুন।'}
 assert.equal((await api('buyer','o','/receipt',null,k)).j.code,'RESCHEDULE_FILING_NOT_FOUND');assert.equal(await db.buyerRescheduleFilings.count(),0)
 const pair=await Promise.all(hs.map(h=>api('buyer','o','',terms,k,h)));assert.deepEqual(pair.map(x=>x.s).sort(),[200,201],JSON.stringify(pair))
 const original=pair[0].j.data;assert.deepEqual(pair[1].j.data,original);assert.equal(original.requestedCalendarDate,terms.requestedDate);assert.equal(original.instructions,terms.instructions);assert.equal(original.noticeCount,1);assert.equal(original.status,'pending');assert.equal(original.appointmentBooked,false);assert.equal(original.carrierConfirmed,false)
 assert.equal(await db.orderReschedules.count(),1);assert.equal(await db.rescheduleSupplierRecipients.count(),1);assert.equal(await db.auditLogs.count({where:{action:'delivery_reschedule_requested'}}),1)
 const notice=await db.notifications.findMany();assert.equal(notice.length,1);assert.equal(notice[0].userId,'open');assert(!notice[0].body.includes(terms.instructions))
 assert.deepEqual((await api('closed','o','/supplier-notices')).j.data.items,[]);assert.equal((await api('unrelated','o','/supplier-notices')).s,404)
 const note=(await api('open','o','/supplier-notices')).j.data.items[0];assert.equal(note.requestId,original.id);assert.equal(note.instructions,terms.instructions);assert.equal(note.appointmentBooked,false)
 assert.equal((await api('buyer','o','/supplier-notices')).s,403);assert.equal((await api('open','o','/receipt',null,k)).s,403);assert.equal((await api(null,'o','/receipt',null,k)).s,401);assert.equal((await api('other','o','/receipt',null,k)).s,404)
 assert.equal((await api('buyer','o','',otherTerms,k,hs[1])).j.code,'RESCHEDULE_INTENT_CHANGED');assert.equal((await api('buyer','o','',terms,randomUUID(),hs[1])).j.code,'OTHER_PENDING_RESCHEDULE_EXISTS')
 await db.orderReschedules.update({where:{id:original.id},data:{status:'superseded',instructions:'Later administrative correction'}})
 const second=await api('buyer','o','',otherTerms,next);assert.equal(second.s,201);assert.notEqual(second.j.data.id,original.id)
 await db.subOrders.updateMany({where:{orderId:'o'},data:{status:'delivered'}})
 assert.deepEqual((await api('buyer','o','/receipt',null,k)).j.data,original);assert.deepEqual((await api('buyer','o','',terms,k)).j.data,original)
 assert.equal((await api('buyer','o')).j.data.find(x=>x.id===original.id).status,'superseded');assert.equal((await api('buyer','o','/receipt',null,next)).j.data.instructions,otherTerms.instructions)
 const unkeyed=await api('buyer','previous','',terms);assert.equal(unkeyed.s,201);const unrelatedOriginal=randomUUID();assert.equal((await api('buyer','previous','/receipt',null,unrelatedOriginal)).s,404)
 assert.equal((await api('buyer','previous','',terms,unrelatedOriginal)).j.code,'OTHER_PENDING_RESCHEDULE_EXISTS');assert.equal((await api('buyer','previous','/receipt',null,k)).s,404)
 assert.equal((await api('buyer','empty','',terms,randomUUID(),hs[1])).s,409);assert.equal((await api('buyer','archived','',terms,randomUUID(),hs[1])).s,409)
 assert.equal(await db.notifications.count(),3);assert.equal(await db.orderReschedules.count(),3);assert.equal(await ledger(),before);assert.deepEqual(await db.orders.findMany(),originally)
 if(out)writeFileSync(out,JSON.stringify({tokens,terms,otherTerms}),{mode:0o600})
 console.log('PASS: two actual servers, one original preference/audit/open-supplier notice; same terms under another key did not mint a filing. Original recovers exactly after closure, correction and later request; actual addressed supplier reads note privately, closed/other supplier receives no note, no legacy backfill, no appointment or money changes.')
}finally{await db.$disconnect()}
