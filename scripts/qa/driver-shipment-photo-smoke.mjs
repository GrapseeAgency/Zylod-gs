// Proof-of-source, not proof-of-handover: generated nonpersonal image, fresh private loopback DB only.
import assert from 'node:assert/strict'
import {realpathSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import sharp from 'sharp'
const dbfile=process.env.DATABASE_URL?.slice(5),hosts=[process.env.QA_BASE,process.env.QA_SECOND_ORIGIN,process.env.QA_DISABLED_ORIGIN]
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!dbfile||!/^\/tmp\/zylod-driver-proof-[\w-]+\.sqlite$/.test(dbfile)||dbfile!==realpathSync(dbfile)||new Set(hosts).size!==3||!hosts.every(h=>/^http:\/\/127\.0\.0\.1:\d+$/.test(h)))throw Error('Dedicated private three-process loopback fixture only')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
const api='/api/delivery/orders/o/proof',tokens={}
const originalBytes=await sharp({create:{width:31,height:17,channels:3,background:'#17747c'}}).withMetadata({orientation:6,exif:{IFD0:{Artist:'synthetic local QA only'}}}).jpeg().toBuffer()
const form=(assignment='a',note='গেটের কার্টন।',bytes=originalBytes)=>{const f=new FormData();f.set('file',new Blob([bytes],{type:'image/jpeg'}),'private-fixture-name.jpg');f.set('expectedAssignmentId',assignment);f.set('note',note);return f}
const auth=(actor,key)=>({...actor&&{Authorization:'Bearer '+tokens[actor]},...key&&{'Idempotency-Key':key}})
async function req(actor,sub='s',body,key,host=hosts[0]){const r=await fetch(host+api+'?subOrderId='+sub,{method:body?'POST':'GET',headers:auth(actor,key),body});return {s:r.status,j:await r.json(),cache:r.headers.get('cache-control')}}
const content=(actor,path,host=hosts[0])=>fetch(host+path,{headers:auth(actor)})
try{
 assert.equal(await db.users.count(),0)
 for(const [id,role] of [['client','buyer'],['other','buyer'],['one','driver'],['two','driver'],['seller','supplier'],['admin','admin']]){
  await db.users.create({data:{id,userType:role,authProvider:'email',email:id+'-restricted@example.invalid'}});tokens[id]=await createSession(id)
 }
 await db.supplierProfiles.create({data:{id:'mill',userId:'seller',companyName:'Synthetic shipping fixture',...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'fixture']))}})
 await db.orders.create({data:{id:'o',orderNumber:'QA-private-078',buyerId:'client',totalAmount:100,paymentStatus:'unpaid'}})
 for(const id of ['s','sibling'])await db.subOrders.create({data:{id,orderId:'o',supplierId:'mill',status:'shipped',subtotal:50}})
 await db.deliveryAssignments.create({data:{id:'a',subOrderId:'s',driverId:'one',status:'active'}})
 const nonEvidence=async()=>JSON.stringify({orders:await db.orders.findMany(),pays:await db.payments.findMany(),wallet:await db.walletTransactions.findMany(),carrier:await db.orderTracking.findMany(),stock:await db.products.findMany(),messages:await db.deliveryThreadMessages.findMany(),notice:await db.notifications.findMany(),receipts:await db.buyerGoodsReceipts.findMany()})
 const before=await nonEvidence(),key=randomUUID()
 assert.equal((await req('one','s',undefined,key)).s,404);assert.deepEqual((await req('client')).j.data.assets,[]);assert.equal(await db.driverShipmentPhotos.count(),0)
 assert((await req('one')).j.data.capabilities.canUpload);assert.equal((await req('client')).j.data.capabilities.canUpload,false)
 for(const [actor,expected] of [[null,401],['other',404],['two',404],['seller',403],['admin',403]])assert.equal((await req(actor)).s,expected)
 assert.equal((await req('one','s',undefined,null,hosts[2])).j.data.capabilities.reason,'operator_not_configured')
 assert.equal((await req('one','s',form(),key,hosts[2])).s,503);assert.equal((await req('client','s',form(),key)).s,403)
 assert.equal((await req('one','s',form('a','not a photo',new Uint8Array([1,2])),key)).s,422)
 assert.equal((await req('one','s',form('old'),key)).s,409);assert.equal(await db.driverShipmentPhotos.count(),0)
 const pair=await Promise.all(hosts.slice(0,2).map(h=>req('one','s',form(),key,h)));assert.deepEqual(pair.map(x=>x.s).sort(),[200,201],JSON.stringify(pair));const original=pair[0].j.data
 assert.deepEqual(pair[1].j.data,original);assert.equal(original.width,17);assert.equal(original.height,31);assert.equal(original.source,'assigned_driver_photo');for(const x of ['signatureRecorded','buyerReceipt','carrierVerified'])assert.equal(original[x],false)
 assert.equal(await db.driverShipmentPhotos.count(),1);assert.equal(await db.auditLogs.count({where:{action:'assigned_driver_shipment_photo_filed'}}),1)
 assert.deepEqual((await req('one','s',undefined,key)).j.data,original);assert.equal((await req('one','s',form('a','other note'),key)).s,409)
 const b=(await req('client')).j.data.assets[0],d=(await req('one')).j.data.assets[0]
 assert.equal(b.id,original.id);assert.equal(b.access.requiresSession,true);assert(!JSON.stringify(b).includes('private-fixture-name'))
 const by=await content('client',b.access.path);assert.equal(by.status,200);assert.match(by.headers.get('cache-control'),/no-store/);assert.equal(by.headers.get('content-type'),'image/jpeg')
 const out=Buffer.from(await by.arrayBuffer()),m=await sharp(out).metadata();assert.equal(out.length,original.byteLength);assert.equal(m.width,17);assert.equal(m.height,31);assert.equal(m.exif,undefined);assert.equal(m.orientation,undefined)
 assert.equal((await content('one',d.access.path)).status,200);assert.equal((await content('other',b.access.path)).status,403);assert.equal((await content(null,b.access.path)).status,401)
 assert.equal((await req('client','s',undefined,null,hosts[2])).j.data.assets[0].access,null);assert.equal((await content('client',b.access.path,hosts[2])).status,503)
 await db.deliveryAssignments.update({where:{id:'a'},data:{status:'cancelled'}})
 await db.deliveryAssignments.create({data:{id:'b',subOrderId:'s',driverId:'two',status:'active'}})
 assert.equal((await content('one',d.access.path)).status,403);assert.equal((await content('two',d.access.path)).status,403);assert.deepEqual((await req('two')).j.data.assets,[])
 assert.deepEqual((await req('one','s',undefined,key)).j.data,original);assert.equal((await req('one','s',form('a'),randomUUID())).s,403);assert.equal((await req('two','s',undefined,key)).s,404)
 assert.deepEqual((await req('client','sibling')).j.data.assets,[]);assert.equal((await content('client',b.access.path)).status,200)
 // Add to the selected shipment limit; another shipment has its own independent limit.
 for(let i=2;i<=5;i++){const r=await req('two','s',form('b','fixture '+i),randomUUID());assert.equal(r.s,201);assert.equal(r.j.data.ordinal,i)}
 assert.equal((await req('two')).j.data.capabilities.reason,'filing_limit_reached');assert.equal((await req('two','s',form('b','sixth'),randomUUID())).s,409)
 assert.equal((await req('client')).j.data.assets.length,5);assert.equal((await req('two')).j.data.assets.length,4)
 assert.equal(await nonEvidence(),before);assert.equal(await db.subOrders.count({where:{status:'shipped'}}),2)
 // Returned access expires by its real server clock, not by an edited or synthetic token.
 const wait=Date.parse(b.access.expiresAt)-Date.now()+1500;assert(wait>0&&wait<123000);console.log('PASS original filing, two-server race, permissions, switch, JPEG normalization and cap; waiting for genuine 120-second grant expiry.');await new Promise(done=>setTimeout(done,wait))
 assert.equal((await content('client',b.access.path)).status,403);const refreshed=(await req('client')).j.data.assets[0].access;assert.equal((await content('client',refreshed.path)).status,200)
 console.log('PASS 078: real expired grant refused; authenticated fresh grant opened. No production image, process, external provider, carrier or money change.')
}finally{await db.$disconnect()}
