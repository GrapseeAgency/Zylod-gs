import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
const email=process.argv[2]
if(process.env.DATABASE_URL!=='file:../db/native-discovery.db'||process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!/^count-[0-9a-f]{12}@example\.invalid$/.test(email||'')||process.env.OSRM_BASE_URL)throw Error('Fresh no-provider emulator fixture required')
const {db}=await import('../../src/lib/db.ts'),{snapshotOrderFinancials}=await import('../../src/lib/order-financials.ts')
try{
 const u=await db.users.findUniqueOrThrow({where:{email}});assert.equal(u.userType,'buyer');assert.equal(await db.orders.count({where:{buyerId:u.id}}),0)
 const supplierId='qa-discovery-supplier',categoryId='qa-discovery-category',prefix=randomUUID()
 const order=await db.orders.create({data:{buyerId:u.id,orderNumber:'COUNT-'+prefix,totalAmount:48,paymentStatus:'unpaid'}})
 const leg=await db.subOrders.create({data:{orderId:order.id,supplierId,status:'delivered',subtotal:45}})
 const sibling=await db.subOrders.create({data:{orderId:order.id,supplierId,status:'shipped',subtotal:3}})
 const lines=[]
 for(const [kind,unit,pack,qty] of [['cloth','kg',1.125,2.25],['trim','pcs',12,1.50]]){
    const product=await db.products.create({data:{supplierId,categoryId,name:'Measured '+kind,thumbnailUrl:kind==='cloth'?'/images/products/cotton-fabric.png':null,slug:prefix+'-'+kind,description:'Isolated physical-count test',unit,bundleSize:pack,basePrice:12,stockQuantity:39.75,moq:0.25,isApproved:true,isActive:true}})
    const row=await db.orderItems.create({data:{subOrderId:leg.id,productId:product.id,quantity:qty,unitPrice:12,totalPrice:qty*12}});lines.push(row.id)
    if(kind==='trim')await db.orderItems.create({data:{subOrderId:sibling.id,productId:product.id,quantity:.25,unitPrice:12,totalPrice:3}})
 }
 await db.$transaction(tx=>snapshotOrderFinancials(tx,order.id))
 console.log(JSON.stringify({buyer:u.id,order:order.id,leg:leg.id,sibling:sibling.id,cloth:lines[0],trim:lines[1]}))
}finally{await db.$disconnect()}
