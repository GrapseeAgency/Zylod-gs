// Run after buyer-dashboard-orders-fixture.mjs on its newly created synthetic SQLite only.
import assert from 'node:assert/strict'
import {realpathSync} from 'node:fs'
import {db} from '../../src/lib/db'
import {snapshotOrderFinancials} from '../../src/lib/order-financials'
const path=process.env.DATABASE_URL?.slice(5)
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!path||!/^\/tmp\/zylod-dashboard-order-rows-confirmation-[\w-]+\.sqlite$/.test(path)||realpathSync(path)!==path)throw Error('Dedicated local confirmation fixture required')
try{
 assert.equal(await db.users.count(),4);assert.equal(await db.orders.count(),11)
 await db.$transaction(async tx=>{
   await tx.products.update({where:{id:'roll-north'},data:{name:'Original north linen',unit:'kg',bundleSize:1.125}})
   await tx.productVariants.update({where:{id:'option-red'},data:{sku:'ORIGINAL-051',variantValue:'Crimson weave'}})
   await tx.orders.create({data:{id:'confirmation-split',orderNumber:'QA-confirmation-split',buyerId:'buyer',paymentStatus:'unpaid',totalAmount:32.5}})
   for(const [id,supplierId,status,shippingCost,estimate,subtotal,quantity] of [
     ['north-free','north','shipped',0,'2026-12-07T19:00:00Z',22.50,2.25],
     ['south-separate','south','confirmed',null,null,10,1],
     ['north-cancelled','north','cancelled',3.14,'2026-12-01T00:00:00Z',5,0.5]
   ] as const){
     await tx.subOrders.create({data:{id,orderId:'confirmation-split',supplierId,status,shippingCost,estimatedDelivery:estimate?new Date(estimate):null,subtotal}})
     await tx.orderItems.create({data:{id:id+'-line',subOrderId:id,productId:'roll-'+supplierId,variantId:supplierId==='north'?'option-red':null,quantity,totalPrice:subtotal,unitPrice:10}})
   }
   await snapshotOrderFinancials(tx,'confirmation-split')
   await tx.products.update({where:{id:'roll-north'},data:{name:'Renamed current catalog only',unit:'box',bundleSize:24}})
   await tx.productVariants.update({where:{id:'option-red'},data:{sku:'UNRELATED-REPLACEMENT',variantValue:'Changed option'}})
 })
 console.log('PASS staged 3 separate shipment records, one 1.125 kg recorded pack, later catalog label/SKU replacement and untouched legacy order.')
}finally{await db.$disconnect()}
