import assert from 'node:assert/strict'
import {realpathSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
const file=process.env.DATABASE_URL?.slice(5),cp=process.env.NATIVE_SHIPMENT_CP,base=process.env.QA_BASE||''
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!/^\/tmp\/zylod-native-shipment-[\w-]+\.sqlite$/.test(file||'')||realpathSync(file)!==file||!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)||!cp||process.env.OSRM_BASE_URL)throw Error('Isolated no-provider shipment test required')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
try{
 for(const t of ['users','orders','orderTracking','payments'])assert.equal(await db[t].count(),0)
 const user=userType=>db.users.create({data:{userType,authProvider:'email'}}),who=await user('buyer'),other=await user('buyer'),driver=await user('driver')
 const order=await db.orders.create({data:{buyerId:who.id,orderNumber:'QA-mixed-shipment',totalAmount:40,paymentStatus:'unpaid'}})
 const legs=[]
 for(const status of ['shipped','shipped','delivered']){
   const seller=await user('supplier'),s=await db.supplierProfiles.create({data:{userId:seller.id,companyName:'Synthetic '+legs.length,...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'fixture']))}})
   legs.push(await db.subOrders.create({data:{orderId:order.id,supplierId:s.id,subtotal:10,status}}))
 }
 await db.subOrders.update({where:{id:legs[0].id},data:{trackingNumber:'QA-DOMESTIC-ONLY'}})
 const before=new Date(Date.now()-30000)
 const active=await db.deliveryAssignments.create({data:{subOrderId:legs[0].id,driverId:driver.id,assignedAt:before}})
 await db.deliveryAssignments.create({data:{subOrderId:legs[1].id,driverId:driver.id,assignedAt:before}})
 await db.orderTracking.create({data:{subOrderId:legs[0].id,status:'packed',note:'Isolated packing event',trackedAt:before}})
 await db.orderTracking.create({data:{subOrderId:legs[0].id,driverSessionId:active.id,status:'gps_ping',lat:23.8123,lng:90.4521,accuracy:7}})
 await db.auditLogs.create({data:{actorId:who.id,action:'buyer_receipt_confirmed',entityType:'subOrders',entityId:legs[2].id}})
 const counts=async()=>[await db.orders.count(),await db.payments.count(),await db.walletTransactions.count(),await db.orderTracking.count(),await db.deliveryAssignments.count(),await db.auditLogs.count()]
 const original=await counts()
 const out=spawnSync('java',['-cp',cp,'com.zylod.wholesale.ui.delivery.NativeShipmentReadProofKt'],{input:[await createSession(who.id),who.id,await createSession(other.id),order.id,...legs.map(l=>l.id)].join('\n')+'\n',encoding:'utf8',timeout:90000})
 if(out.status!==0)throw Error(out.stderr.slice(-1400));assert.deepEqual(await counts(),original)
 console.log(out.stdout.trim());console.log('No mutation to order, payment, wallet, tracking, assignments or receipt audits on read.')
}finally{await db.$disconnect()}
