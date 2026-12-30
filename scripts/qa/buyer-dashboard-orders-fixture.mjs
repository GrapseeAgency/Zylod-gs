import assert from 'node:assert/strict'
import {realpathSync,writeFileSync} from 'node:fs'
const path=process.env.DATABASE_URL?.slice(5)
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!/^\/tmp\/zylod-dashboard-order-rows-[a-zA-Z0-9-]+\.sqlite$/.test(path||'')||realpathSync(path)!==path)throw Error('Dedicated disposable order-row fixture required')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts'),{snapshotOrderFinancials}=await import('../../src/lib/order-financials.ts')
try{
 assert.equal(await db.users.count(),0)
 const buyers=[]
 for(const id of ['buyer','other']){await db.users.create({data:{id,userType:'buyer',authProvider:'email'}});buyers.push({id,token:await createSession(id)})}
 const cat=await db.categories.create({data:{name:'Cloth fixture',slug:'fixture-cloth'}})
 for(const id of ['north','south']){
  await db.users.create({data:{id:'owner-'+id,userType:'supplier',authProvider:'email'}})
  await db.supplierProfiles.create({data:{id,userId:'owner-'+id,companyName:'Synthetic '+id,...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'fixture']))}})
  await db.products.create({data:{id:'roll-'+id,supplierId:id,categoryId:cat.id,name:'Woven cotton '+id,slug:'roll-'+id,description:'Fixture',sku:'BASE-'+id,basePrice:10,unit:'kg',stockQuantity:100,isApproved:true,isActive:true}})
 }
 await db.productVariants.create({data:{id:'option-red',productId:'roll-north',variantName:'Weave',variantValue:'Red cotton',sku:'RED-ORIGINAL',stockQuantity:80}})
 const date=new Date('2026-12-01T18:10:00Z')
 async function order(id,buyerId='buyer',totalAmount=0,paymentStatus='unpaid'){
  return db.orders.create({data:{id,buyerId,orderNumber:'TEST-'+id,totalAmount,paymentStatus,placedAt:date}})
 }
 async function ship(id,orderId,supplierId,status,n,option=false){
  await db.subOrders.create({data:{id,orderId,supplierId,status,subtotal:n*12.5}})
  for(let ix=0;ix<n;ix++)await db.orderItems.create({data:{id:id+'-line-'+ix,subOrderId:id,productId:'roll-'+supplierId,variantId:option?'option-red':null,quantity:1.25,unitPrice:10,totalPrice:12.5}})
 }
 await order('z-multi','buyer',75,'partial')
 await ship('basket-s1','z-multi','north','shipped',3);await ship('basket-s2','z-multi','south','cancelled',2);await ship('basket-s3','z-multi','north','delivered',1)
 await order('y-single','buyer',12.5,'paid');await ship('single-s1','y-single','north','delivered',1,true)
 await db.$transaction(tx=>snapshotOrderFinancials(tx,'y-single'))
 await order('x-legacy','buyer',12.5);await ship('old-s1','x-legacy','north','confirmed',1,true)
 for(let i=0;i<7;i++)await order('empty-'+i)
 await order('newest-other','other',12.5,'paid');await ship('other-s1','newest-other','south','delivered',1)
 await db.productVariants.update({where:{id:'option-red'},data:{sku:'REPLACED-SKU',variantValue:'Blue denim'}})
 await db.products.update({where:{id:'roll-north'},data:{name:'Changed synthetic upholstery'}})
 writeFileSync(path+'.fixture.json',JSON.stringify({buyers}),{mode:0o600});console.log('10 tied buyer orders, 6 lines across 3 shipments and 2 suppliers, one order-time option and one legacy option; current product changed after purchase.')
}finally{await db.$disconnect()}
