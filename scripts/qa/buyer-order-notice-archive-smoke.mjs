// Run with Bun on a freshly schema-pushed disposable /tmp SQLite database.
// Uses actual route/auth/db code; does not provision a server or use real users.
import assert from 'node:assert/strict'
import {realpathSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {sep} from 'node:path'
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!process.env.DATABASE_URL?.startsWith('file:'))throw Error('Explicit disposable SQLite fixture required')
const file=process.env.DATABASE_URL.slice(5),root=realpathSync(process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP||tmpdir())
if(!file.startsWith(root+sep)||realpathSync(file)!==file)throw Error('Use a fresh disposable database under the temporary directory')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
const {GET}=await import('../../src/app/api/notifications/order-updates/route.ts'),{NextRequest}=await import('next/server')
try{
 const buyer=await db.users.create({data:{authProvider:'email',userType:'buyer'}})
 const seller=await db.users.create({data:{authProvider:'email',userType:'supplier'}})
 const sp=await db.supplierProfiles.create({data:{userId:seller.id,companyName:'Fixture Supplier',nidNumber:'fixture',nidFrontImageUrl:'fixture',nidBackImageUrl:'fixture',tradeLicenseNumber:'fixture',tradeLicenseImageUrl:'fixture',tinNumber:'fixture',bankAccountName:'fixture',bankAccountNumber:'fixture',bankName:'fixture',branch:'fixture'}})
 const o=await db.orders.create({data:{buyerId:buyer.id,orderNumber:'NOTICE-'+buyer.id,totalAmount:49.25,subOrders:{create:[{supplierId:sp.id,status:'cancelled',subtotal:20},{supplierId:sp.id,status:'delivered',subtotal:29.25}]}},include:{subOrders:true}})
 const delivered=o.subOrders.find(s=>s.status==='delivered')
 const noticeData=(title,i,extra={})=>({userId:buyer.id,type:'order',title,body:'Recorded message only',createdAt:new Date(Date.UTC(2024,0,1,0,i)),...extra})
 await db.notifications.createMany({data:[noticeData('Parent',0,{relatedEntityId:o.id}),noticeData('Linked',1,{relatedEntityId:o.id,relatedShipmentId:delivered.id}),noticeData('Missing shipment',2,{relatedEntityId:o.id,relatedShipmentId:'not-recorded'}),...Array.from({length:24},(_,i)=>noticeData('Sourcing '+i,3+i,{relatedEntityId:'not-an-order'}))]})
 const token=await createSession(buyer.id)
 const read=async args=>{const r=await GET(new NextRequest('http://127.0.0.1/api/notifications/order-updates?'+new URLSearchParams(args),{headers:{Authorization:'Bearer '+token}}));assert.equal(r.status,200);return r.json()}
 const all=await read({limit:'10'});assert.equal(all.pagination.total,27);assert.equal(all.data.length,10);assert(all.data.every(x=>x.order===null))
 const linked=await read({limit:'10',status:'delivered'});assert.equal(linked.pagination.total,1);assert.equal(linked.data[0].title,'Linked');assert.equal(linked.data[0].order.shipmentId,delivered.id);assert.equal(linked.data[0].order.totalAmount,49.25);assert.equal(linked.data[0].order.supplierName,'Fixture Supplier')
 const mixed=await read({limit:'10',status:'partial'});assert.equal(mixed.pagination.total,1);assert.equal(mixed.data[0].order.statusEvidence,'order_shipments');assert.equal(mixed.data[0].order.shipmentCount,2);assert.equal(mixed.data[0].order.supplierName,null)
 const last=await read({limit:'10',page:'3'});assert.equal(last.data.length,7);assert.equal(last.data.find(x=>x.title==='Missing shipment').order.statusEvidence,'unknown');assert.equal(last.data.find(x=>x.title==='Missing shipment').order.status,null)
 console.log('PASS buyer notice archive: history before paging; exact linked shipment; aggregate mixed state; missing link; real supplier and total; notice-only references')
}finally{await db.$disconnect()}
