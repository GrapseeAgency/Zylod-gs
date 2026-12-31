import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {realpathSync} from 'node:fs'
const file=process.env.DATABASE_URL?.slice(5),hosts=[process.env.QA_BASE,process.env.QA_DISABLED_ORIGIN]
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!file||!/^\/tmp\/zylod-pickup-points-[\w-]+\.sqlite$/.test(file)||file!==realpathSync(file)||new Set(hosts).size!==2||!hosts.every(h=>/^http:\/\/127\.0\.0\.1:\d+$/.test(h)))throw Error('Fresh disposable pickup fixture required')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts'),tokens={}
async function req(path,actor=null,opt={}){
 const {q,key,body,method=body?'POST':'GET',host=0}=opt
 const r=await fetch(hosts[host]+path+(q?'?'+new URLSearchParams(q):''),{method,headers:{...(actor?{Authorization:'Bearer '+tokens[actor]}:{}),...(body?{'Content-Type':'application/json'}:{}),...(key?{'Idempotency-Key':key}:{})},...(body?{body:JSON.stringify(body)}:{})})
 return {s:r.status,j:await r.json(),cache:r.headers.get('cache-control')}
}
const pub='/api/pickup-points',own='/api/supplier/pickup-points',shipment='/api/orders/order/pickup-points',q={subOrderId:'a'},k=randomUUID(),selKey=randomUUID()
const base={name:'সংগ্রহ কেন্দ্র',district:'ঢাকা',city:'ঢাকা',publicAddress:'Public counter 5',coordinates:null,openingHours:null,declaredDailyVisits:null}
const mk=d=>({publishPublicDetails:true,details:d}),post=(body,key,host=0)=>({body,key,host})
const ok=(r,s=200)=>{assert.equal(r.s,s,JSON.stringify(r));return r.j.data}
const quiet=async()=>JSON.stringify({orders:await db.orders.findMany(),wallet:await db.walletTransactions.count(),payment:await db.payments.count(),shipment:await db.subOrders.findMany({orderBy:{id:'asc'}}),address:await db.addresses.count(),stock:await db.warehouseSkuLocationStocks.count(),alliance:await db.warehouseLocations.findMany(),notices:await db.notifications.count(),tracking:await db.orderTracking.count(),receipts:await db.buyerGoodsReceipts.count(),dates:await db.orderReschedules.count()})
try{
 assert.equal(await db.users.count(),0)
 for(const [id,userType] of [['buyer','buyer'],['other','buyer'],['seller','supplier'],['neighbor','supplier'],['pending','supplier'],['driver','driver']]){
  await db.users.create({data:{id,userType,authProvider:'email',email:id+'@example.invalid',accountStatus:'active'}});tokens[id]=await createSession(id)
 }
 for(const [id,u] of [['p','seller'],['p2','neighbor'],['p3','pending']])await db.supplierProfiles.create({data:{id,userId:u,companyName:'Fixture '+u,verificationStatus:u==='pending'?'pending':'approved',...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(x=>[x,'private-fixture']))}})
 await db.warehouseLocations.create({data:{id:'ship-from-only',supplierId:'p',name:'Dispatch warehouse',addressLine1:'Ship-from only',city:'ঢাকা',district:'ঢাকা'}})
 await db.orders.create({data:{id:'order',orderNumber:'TEST-PICKUP-081',buyerId:'buyer',totalAmount:99,paymentStatus:'unpaid'}})
 for(const [id,supplierId,status] of [['a','p','confirmed'],['sibling','p','packed'],['neighbor-sub','p2','packed'],['shipped','p','shipped'],['assigned','p','packed']])await db.subOrders.create({data:{id,supplierId,status,orderId:'order',subtotal:20}})
 await db.deliveryAssignments.create({data:{subOrderId:'assigned',driverId:'driver',status:'active'}})
 assert.equal((await req('/api/warehouses')).j.data[0].id,'ship-from-only');assert.deepEqual(ok(await req(pub)).items,[])
 assert.equal((await req(own,'buyer')).s,403);assert.equal((await req(own)).s,401);assert.equal((await req(own,'pending',post(mk(base),k))).s,403)
 assert.equal((await req(own,'seller',{key:k})).s,404);assert.equal((await req(own,'seller',post(mk(base),k,1))).s,503)
 for(const v of [{...base,openingHours:[{day:2,opensAt:'21:00',closesAt:'10:00'}]},{...base,openingHours:[{day:2,opensAt:'09:00',closesAt:'12:00'},{day:2,opensAt:'11:00',closesAt:'16:00'}]},{...base,coordinates:{latitude:91,longitude:90}},{...base,declaredDailyVisits:-1}])assert.equal((await req(own,'seller',post(mk(v),k))).s,422)

 const first=ok(await req(own,'seller',post(mk(base),k)),201).id
 const full={...base,name:'প্রবেশ দুই',publicAddress:'Public entrance two',coordinates:{latitude:23.81,longitude:90.41},declaredDailyVisits:12,openingHours:[{day:7,opensAt:'20:00',closesAt:'24:00'},{day:2,opensAt:'08:00',closesAt:'12:00'}]}
 const second=ok(await req(own,'seller',post(mk(full),randomUUID())),201).id
 ok(await req(own,'seller',post(mk({...base,declaredDailyVisits:0}),randomUUID())),201);ok(await req(own,'neighbor',post(mk(base),randomUUID())),201)
 for(const id of [first,second])ok(await req(shipment,'seller',post({action:'offer',subOrderId:'a',pointId:id,pointRevision:1,expectedOfferRevision:null,offerForSelectedShipment:true})),201)
 const cp=process.env.NATIVE_PICKUP_CP,secondKey=randomUUID();const {spawnSync}=await import('node:child_process')
 function invoke(phase){const z=spawnSync('java',['-cp',cp,'com.zylod.wholesale.ui.delivery.NativeShipmentPickupProofKt'],{input:[tokens.buyer,tokens.other,phase,selKey,secondKey,first,second].join(String.fromCharCode(10))+String.fromCharCode(10),encoding:'utf8',timeout:90000});if(z.status!==0)throw Error(z.stderr.slice(-1400));console.log(z.stdout.trim())}
 const initial=await quiet();invoke('initial');assert.equal(await quiet(),initial);assert.equal(await db.buyerPickupSelections.count(),2)
 await db.supplierPickupPoints.update({where:{id:first},data:{publicAddress:'A later address',published:false,revision:{increment:1}}})
 await db.subOrders.update({where:{id:'a'},data:{status:'delivered'}});const closed=await quiet();invoke('archived');assert.equal(await quiet(),closed);assert.equal(await db.shipmentPickupChoice.count(),1);assert.equal(await db.buyerPickupSelections.count(),2)
 console.log('Verified only two deliberately filed preferences. No stock, financial, booking, carrier or freight mutation.')
}finally{await db.$disconnect()}
