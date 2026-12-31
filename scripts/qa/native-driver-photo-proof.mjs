import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {realpathSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
const f=process.env.DATABASE_URL?.slice(5),base=process.env.QA_BASE,cp=process.env.NATIVE_PHOTO_CP
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!/^\/tmp\/zylod-native-photo-[\w-]+\.sqlite$/.test(f||'')||realpathSync(f)!==f||!/^http:\/\/127\.0\.0\.1:\d+$/.test(base||'')||!cp)throw Error('New private loopback fixture required')
const {default:sharp}=await import('sharp')
const originalBytes=await sharp({create:{width:31,height:17,channels:3,background:'#17747c'}}).withMetadata({orientation:6,exif:{IFD0:{Artist:'synthetic local QA only'}}}).jpeg().toBuffer()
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
  const v=spawnSync('java',['-cp',cp,'com.zylod.wholesale.ui.delivery.NativeDriverPhotoProofKt'],{input:[tokens.client,tokens.one,tokens.two,tokens.other,phase,key,originalBytes.toString('base64')].join('\n')+'\n',encoding:'utf8',timeout:90000})
  if(v.status!==0)throw Error(v.stderr.slice(-1600));console.log(v.stdout.trim())
 }
 run('before');assert.equal(await db.driverShipmentPhotos.count(),1)
 await db.deliveryAssignments.update({where:{id:'a'},data:{status:'cancelled'}})
 await db.deliveryAssignments.create({data:{id:'b',subOrderId:'s',driverId:'two',status:'active'}})
 run('after');assert.equal(await db.driverShipmentPhotos.count(),1);assert.equal(await db.deliveryMessageThreads.count(),0);assert.equal(await baseline(),before)
 console.log('One private driver photo, no retained EXIF metadata, no funds, shipment status, chat or carrier-event writes; owner original stable after reassignment.')
}finally{await db.$disconnect()}
