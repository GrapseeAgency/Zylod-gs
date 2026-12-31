import assert from 'node:assert/strict'
import {PrismaClient} from '@prisma/client'
const db=new PrismaClient(),email=process.argv[2]
if(process.env.DATABASE_URL!=='file:../db/native-discovery.db'||process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!/^shipproof-[0-9a-f]{12}@example\.invalid$/.test(email||'')||process.env.OSRM_BASE_URL)throw Error('Dedicated no-provider emulator fixture required')
try{
 const buyer=await db.users.findUniqueOrThrow({where:{email}});assert.equal(buyer.userType,'buyer')
 assert.equal(await db.orders.count({where:{buyerId:buyer.id}}),0);const supplierIds=['qa-discovery-supplier','ship-other']
 assert.equal(await db.supplierProfiles.count({where:{id:{in:supplierIds}}}),2)
 const o=await db.orders.create({data:{buyerId:buyer.id,orderNumber:'ZQA-'+email.split('@')[0],totalAmount:45,paymentStatus:'unpaid'}})
 const a=await db.subOrders.create({data:{orderId:o.id,supplierId:supplierIds[0],subtotal:20,status:'shipped',trackingNumber:'TEST-PACKING-024'}})
 const b=await db.subOrders.create({data:{orderId:o.id,supplierId:supplierIds[1],subtotal:25,status:'delivered'}})
 const u=await db.users.create({data:{userType:'driver',authProvider:'email'}}),at=new Date(Date.now()-45000)
 const assignment=await db.deliveryAssignments.create({data:{subOrderId:a.id,driverId:u.id,assignedAt:at}})
 await db.orderTracking.create({data:{subOrderId:a.id,status:'packed',trackedAt:at,note:'QA packed cartons'}})
 await db.orderTracking.create({data:{subOrderId:a.id,driverSessionId:assignment.id,status:'gps_ping',lat:23.8123,lng:90.4521,accuracy:7}})
 await db.auditLogs.create({data:{actorId:buyer.id,action:'buyer_receipt_confirmed',entityType:'subOrders',entityId:b.id}})
 console.log(JSON.stringify({order:o.id,number:o.orderNumber,active:a.id,delivered:b.id,buyer:buyer.id,assignment:assignment.id}))
}finally{await db.$disconnect()}
