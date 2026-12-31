import assert from 'node:assert/strict'
import {realpathSync} from 'node:fs'
const file=process.env.DATABASE_URL?.slice(5),base=process.env.QA_BASE
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!file||!/^\/tmp\/zylod-tracking-scope-[\w-]+\.sqlite$/.test(file)||file!==realpathSync(file)||!/^http:\/\/127\.0\.0\.1:\d+$/.test(base))throw Error('Synthetic tracking fixtures and one loopback process only')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
try{
 assert.equal(await db.users.count(),0);const actor={};for(const [id,userType] of [['buyer','buyer'],['left','supplier'],['right','supplier'],['ops','admin']]){await db.users.create({data:{id,authProvider:'email',userType}});actor[id]=await createSession(id)}
 for(const who of ['left','right'])await db.supplierProfiles.create({data:{id:'firm-'+who,userId:who,companyName:'Fixture '+who,...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(s=>[s,'test']))}})
 await db.orders.create({data:{id:'shared',orderNumber:'QA-MULTI-TRACK',buyerId:'buyer',totalAmount:60}})
 const date=new Date('2026-05-05T05:05:00Z'),all=['left-1','right-1','left-2']
 for(const [i,id] of all.entries()){await db.subOrders.create({data:{id,orderId:'shared',supplierId:'firm-'+id.split('-')[0],status:'shipped',subtotal:20,trackingNumber:'Synthetic-'+id,createdAt:new Date(date.getTime()+i)}});for(const tag of ['a','b','gps'])await db.orderTracking.create({data:{id:id+tag,subOrderId:id,status:tag==='gps'?'gps_ping':'shipped',note:'Fixture '+id+tag,location:'Fixture bay '+i,trackedAt:date}})}
 const before=await db.orderTracking.findMany({orderBy:{id:'asc'}})
 const read=async(who,sub)=>{const r=await fetch(base+'/api/orders/shared/track'+(sub?'?'+new URLSearchParams({subOrderId:sub}):''),{headers:{Authorization:'Bearer '+actor[who]}});assert.equal(r.status,200);assert.match(r.headers.get('Cache-Control')??'',/private, no-store/);return (await r.json()).data}
 for(const [who,expected] of [['buyer',all],['ops',all],['left',['left-1','left-2']],['right',['right-1']]]){
 const v=await read(who);assert.deepEqual(v.subOrders.map(s=>s.id),expected);for(const s of v.subOrders){assert.equal(s.latest.note,'Fixture '+s.id+'b');assert.deepEqual(s.timeline.map(t=>t.id),[s.id+'b',s.id+'a'])}
 const selected=await read(who,expected.at(-1));assert.deepEqual(selected.subOrders.map(x=>x.id),[expected.at(-1)])
 }
 assert.deepEqual(await db.orderTracking.findMany({orderBy:{id:'asc'}}),before);assert.equal(await db.notifications.count(),0);assert.equal(await db.payments.count(),0)
 console.log('PASS scoped normal user journeys: buyer and admin see three shared-order shipments, the two suppliers see exactly their 2 or 1; each selected read returns its named shipment, stable tied milestones exclude GPS, no writes.')
}finally{await db.$disconnect()}
