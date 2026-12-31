import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {realpathSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
const f=process.env.DATABASE_URL?.slice(5),base=process.env.QA_BASE,cp=process.env.NATIVE_CHAT_CP
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!/^\/tmp\/zylod-native-chat-[\w-]+\.sqlite$/.test(f||'')||realpathSync(f)!==f||!/^http:\/\/127\.0\.0\.1:\d+$/.test(base||'')||!cp)throw Error('New private loopback fixture required')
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
 const before=await baseline(),key=randomUUID()
 await db.deliveryAssignments.create({data:{id:'a',subOrderId:'s',driverId:'one',status:'active'}})
 function run(phase){
  const v=spawnSync('java',['-cp',cp,'com.zylod.wholesale.ui.delivery.NativeAssignedChatProofKt'],{input:[tokens.client,tokens.one,tokens.two,tokens.other,phase,key].join('\n')+'\n',encoding:'utf8',timeout:90000})
  if(v.status!==0)throw Error(v.stderr.slice(-1600));console.log(v.stdout.trim())
 }
 run('before');assert.equal(await db.deliveryThreadMessages.count(),2)
 await db.deliveryAssignments.update({where:{id:'a'},data:{status:'cancelled'}})
 await db.deliveryAssignments.create({data:{id:'b',subOrderId:'s',driverId:'two',status:'active'}})
 run('after');assert.equal(await db.deliveryThreadMessages.count(),2);assert.equal(await db.deliveryMessageThreads.count(),1);assert.equal(await baseline(),before)
 console.log('Exact same-key receipt despite reassignment. Zero support, notification, shipment, carrier or money mutations.')
}finally{await db.$disconnect()}
