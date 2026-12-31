import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
const [email,order,ship,assignment]=process.argv.slice(2)
if(process.env.DATABASE_URL!=='file:../db/native-discovery.db'||process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||process.env.ZYLOD_DRIVER_WINDOWS_ENABLED!=='1'||!/^shipproof-[0-9a-f]{12}@example\.invalid$/.test(email||'')||![order,ship,assignment].every(x=>/^[A-Za-z0-9_-]{1,160}$/.test(x||'')))throw Error('Dedicated synthetic driver arrangement seed required')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
try{
 const a=await db.deliveryAssignments.findUniqueOrThrow({where:{id:assignment},include:{subOrder:{include:{order:{include:{buyer:true}}}}}})
 assert.equal(a.status,'active');assert.equal(a.subOrder.id,ship);assert.equal(a.subOrder.order.id,order);assert.equal(a.subOrder.order.buyer.email,email)
 assert.equal(await db.driverShipmentAttempts.count({where:{orderId:order}}),0);assert.equal(await db.driverWindowOffers.count({where:{orderId:order}}),0)
 const token=await createSession(a.driverId),now=Date.now()
 async function file(path,body){
  const res=await fetch('http://127.0.0.1:3000/api/delivery/orders/'+order+'/'+path,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token,'Idempotency-Key':randomUUID()},body:JSON.stringify(body)})
  assert.equal(res.status,201);const j=await res.json();assert.equal(j.data.subOrderId,ship);return j.data
 }
 const miss=await file('attempts',{subOrderId:ship,expectedAssignmentId:assignment,reason:'receiving_site_closed',attemptedAt:new Date(now-1000).toISOString()})
 const offer=await file('windows',{action:'offer',subOrderId:ship,expectedAssignmentId:assignment,startsAt:new Date(now+86400000).toISOString(),endsAt:new Date(now+90000000).toISOString()})
 console.log(JSON.stringify({id:offer.id,attempt:miss.id}))
}finally{await db.$disconnect()}
