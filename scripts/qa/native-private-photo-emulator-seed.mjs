import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import sharp from 'sharp'
const [email,order,shipment,assignment]=process.argv.slice(2)
if(process.env.DATABASE_URL!=='file:../db/native-discovery.db'||process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||process.env.ZYLOD_DRIVER_PHOTOS_ENABLED!=='1'||!/^shipproof-[0-9a-f]{12}@example\.invalid$/.test(email||'')||![order,shipment,assignment].every(x=>/^[A-Za-z0-9_-]{1,160}$/.test(x||'')))throw Error('Fresh private emulator photo fixture required')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
try{
 const a=await db.deliveryAssignments.findUniqueOrThrow({where:{id:assignment},include:{subOrder:{include:{order:{include:{buyer:true}}}}}})
 assert.equal(a.status,'active');assert.equal(a.subOrder.id,shipment);assert.equal(a.subOrder.order.id,order);assert.equal(a.subOrder.order.buyer.email,email)
 assert.equal(await db.driverShipmentPhotos.count({where:{orderId:order}}),0)
 const who=await createSession(a.driverId),bytes=await sharp({create:{width:120,height:96,channels:3,background:'#277579'}}).jpeg().toBuffer()
 const f=new FormData();f.set('file',new Blob([bytes],{type:'image/jpeg'}),'synthetic.jpg');f.set('expectedAssignmentId',assignment);f.set('note','QA private cartons')
 const res=await fetch('http://127.0.0.1:3000/api/delivery/orders/'+order+'/proof?subOrderId='+shipment,{method:'POST',headers:{Authorization:'Bearer '+who,'Idempotency-Key':randomUUID()},body:f})
 assert.equal(res.status,201);const j=await res.json();assert.equal(j.data.subOrderId,shipment);assert.equal(j.data.signatureRecorded,false);console.log(JSON.stringify({id:j.data.id}))
}finally{await db.$disconnect()}
