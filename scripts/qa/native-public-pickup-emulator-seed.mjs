import {PrismaClient} from '@prisma/client'
import {randomUUID} from 'node:crypto'
if(process.env.GITHUB_ACTIONS!=='true'||process.env.DATABASE_URL!=='file:../db/native-public-logistics.db'||process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||process.env.ZYLOD_PICKUP_POINTS_ENABLED!=='1'||!/^pickup-[a-f0-9]+@example\.invalid$/.test(process.argv[2]||''))throw Error('Named disposable API34 pickup account required')
const db=new PrismaClient()
try{
 const buyer=await db.users.findUniqueOrThrow({where:{email:process.argv[2]}}),seller=await db.supplierProfiles.findUniqueOrThrow({where:{id:'qa-facility-supplier'}})
 if(buyer.userType!=='buyer'||await db.buyerPickupSelections.count()||await db.orders.count())throw Error('Fresh buyer fixture required')
 const o=await db.orders.create({data:{id:'qa-pickup-order',orderNumber:'QA-ANDROID-PICKUP',buyerId:buyer.id,totalAmount:100,paymentStatus:'unpaid'}})
 const sub=await db.subOrders.create({data:{id:'qa-pickup-shipment',orderId:o.id,supplierId:seller.id,status:'packed',subtotal:100}})
 const domestic=await db.subOrders.create({data:{id:'qa-domestic-only',orderId:o.id,supplierId:seller.id,status:'shipped',trackingNumber:'QA-DOMESTIC-PARCEL',subtotal:0}})
 await db.orderTracking.create({data:{subOrderId:domestic.id,status:'packed',trackedAt:new Date('2026-12-01T12:00:00Z'),note:'Private fixture note, not outside evidence'}})
 const p=await db.supplierPickupPoints.create({data:{id:'qa-native-point',supplierId:seller.id,ownerUserId:seller.userId,requestKey:randomUUID(),creationIntent:JSON.stringify({name:'পরীক্ষার সংগ্রহ কেন্দ্র',district:'ঢাকা',city:'ঢাকা',publicAddress:'পরীক্ষার কাউন্টার সাত',coordinates:null,openingHours:[{day:2,opensAt:'09:00',closesAt:'12:00'}],declaredDailyVisits:8}),name:'পরীক্ষার সংগ্রহ কেন্দ্র',district:'ঢাকা',city:'ঢাকা',publicAddress:'পরীক্ষার কাউন্টার সাত',openingHours:JSON.stringify([{day:2,opensAt:'09:00',closesAt:'12:00'}]),declaredDailyVisits:8}})
 await db.shipmentPickupOffers.create({data:{orderId:o.id,subOrderId:sub.id,buyerId:buyer.id,supplierId:seller.id,pointId:p.id,pointRevision:p.revision}})
 console.log(JSON.stringify({order:o.id,shipment:sub.id,point:p.id,domestic:domestic.id}))
}finally{await db.$disconnect()}
