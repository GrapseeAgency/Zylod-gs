import assert from 'node:assert/strict'
import {realpathSync} from 'node:fs'
const file=process.env.DATABASE_URL?.slice(5),origin=process.env.QA_BASE
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!file||!/^\/tmp\/zylod-reschedule-pages-[\w-]+\.sqlite$/.test(file)||file!==realpathSync(file)||!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin))throw Error('Disposable preference pages only')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
try{
 assert.equal(await db.users.count(),0);const token={};for(const [id,userType] of [['buyer','buyer'],['other','buyer'],['admin','admin'],['seller','supplier']]){await db.users.create({data:{id,authProvider:'email',userType}});token[id]=await createSession(id)}
 for(const [id,buyerId] of [['o','buyer'],['otherOrder','buyer'],['notMine','other']])await db.orders.create({data:{id,orderNumber:'QA-pref-pages-'+id,buyerId,totalAmount:2,paymentStatus:'unpaid'}})
 const tied=new Date('2026-01-12T10:00:00Z'),date=new Date('2026-05-03T00:00:00Z'),rows=Array.from({length:56},(_,i)=>({id:'history-'+String(i).padStart(2,'0'),orderId:'o',buyerId:'buyer',requestedDate:date,window:i%2?'morning':'afternoon',instructions:'Warehouse request '+i,status:i===55?'pending':'superseded',createdAt:tied}))
 await db.orderReschedules.createMany({data:[...rows,{...rows[0],id:'previous-owner',buyerId:'other',instructions:'Private earlier owner'}, {...rows[0],id:'other-order-row',orderId:'otherOrder'}]})
 await db.auditLogs.create({data:{actorId:'buyer',action:'delivery_reschedule_requested',entityType:'orderReschedules',entityId:rows[0].id,metadata:JSON.stringify({requestedDate:'2026-05-03'})}})
 await db.auditLogs.create({data:{actorId:'buyer',action:'delivery_reschedule_requested',entityType:'orderReschedules',entityId:rows[1].id,metadata:JSON.stringify({requestedDate:'2026-02-30'})}})
 async function read(who,order='o',q=''){const r=await fetch(origin+'/api/orders/'+order+'/reschedule'+(q?'?'+q:''),{headers:who?{Authorization:'Bearer '+token[who]}:{}});return {s:r.status,j:await r.json()}}
 const first=await read('buyer');assert.equal(first.s,200);assert.equal(first.j.data.length,20);assert.equal(first.j.hasMore,true);let cursor=first.j.nextCursor,all=[...first.j.data];const q=()=>new URLSearchParams({cursor,limit:'17'}).toString()
 assert.equal((await read('buyer','otherOrder',q())).s,400);assert.equal((await read('admin','o',q())).s,400);assert.equal((await read('other','o',q())).s,404);assert.equal((await read(null,'o')).s,401);assert.equal((await read('buyer','o','limit=0')).s,400)
 const boundary=all.at(-1).id;await db.orderReschedules.delete({where:{id:boundary}});await db.orderReschedules.create({data:{...rows[0],id:'later-arrival',createdAt:new Date(tied.getTime()+1000)}})
 while(cursor){const page=await read('buyer','o',q());assert.equal(page.s,200);all.push(...page.j.data);cursor=page.j.nextCursor;assert.equal(page.j.hasMore,!!cursor)}
 assert.deepEqual(all.map(x=>x.id),rows.map(x=>x.id).reverse());assert.equal(all.at(-1).calendarDateEvidence,'recorded');assert.equal(all.at(-2).calendarDateEvidence,'invalid_historical');assert.equal(all[0].calendarDateEvidence,'legacy_unknown')
 assert.equal((await read('buyer')).j.data[0].id,'later-arrival');assert.equal((await read('admin','o','limit=50')).j.data.length,50);assert.equal(await db.buyerRescheduleFilings.count(),0);assert.equal(await db.notifications.count(),0)
 console.log('PASS: all 56 original rows from the real history GET, stable tied-date paging following deleted boundary and new arrival, truthful audited date vs historical unknown, actor/order cursor scope; no foreign notes or original filing created.')
}finally{await db.$disconnect()}
