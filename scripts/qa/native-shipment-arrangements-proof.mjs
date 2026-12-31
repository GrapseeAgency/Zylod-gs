import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {realpathSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
const f=process.env.DATABASE_URL?.slice(5),base=process.env.QA_BASE,cp=process.env.NATIVE_DISPATCH_CP
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!/^\/tmp\/zylod-native-arrangements-[\w-]+\.sqlite$/.test(f||'')||realpathSync(f)!==f||!/^http:\/\/127\.0\.0\.1:\d+$/.test(base||'')||!cp)throw Error('New private loopback fixture required')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts'),tokens={}
try{
 assert.equal(await db.users.count(),0)
 for(const [id,role] of [['client','buyer'],['other','buyer'],['one','driver'],['two','driver'],['seller','supplier'],['admin','admin']]){
  await db.users.create({data:{id,userType:role,authProvider:'email',email:id+'-not-to-be-disclosed@example.invalid'}});tokens[id]=await createSession(id)
 }
 await db.supplierProfiles.create({data:{id:'mill',userId:'seller',companyName:'Synthetic shipping fixture',...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'fixture']))}})
 await db.orders.create({data:{id:'o',orderNumber:'QA-chat-076',buyerId:'client',totalAmount:100,paymentStatus:'unpaid'}})
 for(const id of ['s','sibling'])await db.subOrders.create({data:{id,orderId:'o',supplierId:'mill',status:'shipped',subtotal:50}})
 const baseline=async()=>JSON.stringify({orders:await db.orders.findMany(),pays:await db.payments.findMany(),wallet:await db.walletTransactions.findMany(),carrier:await db.orderTracking.findMany(),productChat:await db.messages.findMany(),notifications:await db.notifications.findMany()})
 const before=await baseline(),key=randomUUID(),wk=randomUUID(),bk=randomUUID()
 await db.deliveryAssignments.create({data:{id:'a',subOrderId:'s',driverId:'one',status:'active',assignedAt:new Date(Date.now()-86400000)}})
 function run(phase){
  const v=spawnSync('java',['-cp',cp,'com.zylod.wholesale.ui.delivery.NativeShipmentArrangementsProofKt'],{input:[tokens.client,tokens.one,tokens.two,tokens.other,phase,key,wk,bk].join('\n')+'\n',encoding:'utf8',timeout:90000})
  if(v.status!==0)throw Error(v.stderr.slice(-1600));console.log(v.stdout.trim())
 }
 run('before');assert.equal(await db.driverShipmentAttempts.count(),1)
 await db.deliveryAssignments.update({where:{id:'a'},data:{status:'cancelled'}})
 await db.deliveryAssignments.create({data:{id:'b',subOrderId:'s',driverId:'two',status:'active'}})
 run('after');assert.equal(await db.driverShipmentAttempts.count(),1);assert.equal(await db.buyerWindowBookings.count(),2);assert.equal(await db.driverWindowOffers.count(),2);assert.equal(await db.orderReschedules.count(),0);assert.equal(await baseline(),before)
 console.log('One factual attempt, two original appointments, no order-wide date requests, unchanged shipments, carrier records and money.')
}finally{await db.$disconnect()}
