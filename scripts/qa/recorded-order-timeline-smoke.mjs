// A restored mixed shipment order with exact tracking records; no production, provider, location or money.
import assert from 'node:assert/strict'
import {realpathSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {sep} from 'node:path'
import {randomUUID} from 'node:crypto'
import {PrismaClient} from '@prisma/client'
const base=new URL(process.env.QA_BASE??'http://127.0.0.1:3189')
const file=(process.env.DATABASE_URL??'').slice(5), root=realpathSync(process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP||tmpdir())
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||base.protocol!=='http:'||!['127.0.0.1','localhost'].includes(base.hostname)||base.pathname!=='/'||base.username||base.password||base.search||base.hash||!file.startsWith(root+sep)||realpathSync(file)!==file)throw Error('Fresh disposable SQLite and loopback required')
const db=new PrismaClient()
async function http(path,token,body) {
  const r=await fetch(new URL(path,base),{method:body===undefined?'GET':'POST',headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)})
  assert(r.ok,path+' returned '+r.status);return (await r.json())
}
async function register(role) {
  const j=await http('/api/auth/register',null,{userType:role,email:randomUUID()+'@example.invalid',password:'Fixture!'+randomUUID(),authProvider:'email',businessName:'Same registered store name'})
  return {id:j.user.id,token:j.token}
}
try{
  assert.equal(await db.users.count(),0)
  const [buyer,a,b]=[await register('buyer'),await register('supplier'),await register('supplier')]
  const ss=await db.supplierProfiles.findMany({where:{userId:{in:[a.id,b.id]}}}), first=ss.find(x=>x.userId===a.id),second=ss.find(x=>x.userId===b.id)
  const order=await db.orders.create({data:{buyerId:buyer.id,orderNumber:'TIMELINE-'+randomUUID(),totalAmount:49.25,paymentStatus:'paid',subOrders:{create:[{supplierId:first.id,status:'cancelled',subtotal:20},{supplierId:second.id,status:'delivered',subtotal:29.25}]}},include:{subOrders:true}})
  const received=order.subOrders.find(s=>s.status==='delivered'),cancelled=order.subOrders.find(s=>s.status==='cancelled')
  const at=new Date('2025-10-22T03:04:05Z')
  const event=await db.orderTracking.create({data:{subOrderId:received.id,status:'packed',note:'Retained carton packing record',trackedAt:at}})
  const path='/api/orders/'+order.id
  const read=async token=>(await http(path+'/timeline',token)).data
  if(process.env.QA_TIMELINE_BASELINE==='1'){
    const before=await read(buyer.token)
    assert.notEqual(String(before.status).toLowerCase(),'partial')
    assert(before.events.some(x=>x.description.includes('signed for by the recipient')))
    assert(before.events.some(x=>x.title==='Shipped'&&x.status==='completed'&&x.timestamp==='Pending'))
    console.log('PASS baseline: first shipment mislabeled mixed order; unsigned delivery was described as signed; no observed dispatch got completed status.')
  }else{
    const initial=await read(buyer.token)
    assert.equal(initial.status,'partial');assert.equal(initial.shipmentCount,2);assert.equal(initial.supplierCount,2)
    assert.equal(initial.events.filter(e=>e.source==='tracking').length,1)
    assert(!initial.events.some(e=>e.source==='buyer_receipt'||e.stage==='shipped'||e.description.includes('signed for')))
    assert.deepEqual(initial.events.filter(e=>e.source==='shipment_status').map(e=>e.stage).sort(),['cancelled','delivered'])
    assert(initial.events.filter(e=>e.source==='shipment_status').every(e=>e.timestamp===null&&e.status==='current'))
    const real=initial.events.find(e=>e.source==='tracking');assert.equal(real.recordId,event.id);assert.equal(real.shipmentId,received.id);assert.equal(real.timestamp,at.toISOString());assert.equal(real.note,'Retained carton packing record')
    console.log('PASS: mixed status, two same-name suppliers, actual tracking and two current untimed shipment states; no invented dispatch/signature.')
    const confirmed=await http(path+'/confirm-receipt',buyer.token,{subOrderId:received.id})
    assert.equal(confirmed.data.confirmed,true)
    const after=await read(buyer.token), receipt=after.events.find(e=>e.source==='buyer_receipt')
    const saved=await db.auditLogs.findFirstOrThrow({where:{actorId:buyer.id,action:'buyer_receipt_confirmed',entityId:received.id}})
    assert.equal(receipt.shipmentId,received.id);assert.equal(receipt.timestamp,saved.createdAt.toISOString());assert(!after.events.some(e=>e.source==='buyer_receipt'&&e.shipmentId===cancelled.id))
    const sellerA=await read(a.token),sellerB=await read(b.token);assert.equal(sellerA.status,'cancelled');assert.equal(sellerB.status,'delivered');assert.equal(sellerA.shipmentCount,1);assert.equal(sellerB.shipmentCount,1)
    assert(!sellerA.events.some(e=>e.source==='buyer_receipt'));assert.equal(sellerB.events.filter(e=>e.source==='buyer_receipt').length,1)
    const counts=async()=>JSON.stringify([await db.orderTracking.count(),await db.orders.count(),await db.auditLogs.count(),await db.payments.count(),await db.walletTransactions.count()])
    const before=await counts();await read(buyer.token);assert.equal(await counts(),before)
    if(process.env.QA_TIMELINE_BROWSER==='1') {
      const {verifyTimelinePage}=await import('./recorded-order-timeline-browser.ts')
      await verifyTimelinePage(base.origin,order.id,buyer.token)
    }
    console.log('PASS: actual per-shipment receipt appears after buyer confirmation only; both participating suppliers get their own timeline; rereading writes nothing.')
  }
} finally {await db.$disconnect()}
