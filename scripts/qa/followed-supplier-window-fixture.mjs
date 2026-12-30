import assert from 'node:assert/strict'
import {realpathSync,writeFileSync} from 'node:fs'
const path=process.env.DATABASE_URL?.slice(5)
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!/^\/tmp\/zylod-follow-suppliers-[a-zA-Z0-9-]+\.sqlite$/.test(path||'')||realpathSync(path)!==path)throw Error('Dedicated disposable followed-supplier fixture required')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
try{
 assert.equal(await db.users.count(),0)
 const pad=n=>String(n).padStart(3,'0')
 const suppliers=Array.from({length:56},(_,i)=>pad(i+1))
 await db.users.createMany({data:suppliers.map(n=>({id:'owner-'+n,userType:'supplier',authProvider:'email',accountStatus:n==='053'?'suspended':'active'}))})
 await db.addresses.create({data:{id:'north',userId:'owner-052',label:'Warehouse',addressLine1:'Fixture',city:'বগুড়া',district:'Bogura',postalCode:'5800'}})
 await db.supplierProfiles.createMany({data:suppliers.map(n=>({id:'store-'+n,userId:'owner-'+n,companyName:'Mill '+n,verificationStatus:n==='052'?'pending':'approved',warehouseAddressId:n==='052'?'north':null,ratingAvg:4.9,ratingCount:99,...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'fixture']))}))})
 const buyers=[]
 for(const n of [1,2]){const u=await db.users.create({data:{id:'buyer-'+n,userType:'buyer',authProvider:'email'}});buyers.push({id:u.id,token:await createSession(u.id)})}
 const when=new Date(1700000000000)
 await db.favoriteSuppliers.createMany({data:suppliers.slice(0,53).map(n=>({id:'follow-'+n,supplierId:'store-'+n,buyerId:'buyer-1',createdAt:when}))})
 await db.favoriteSuppliers.create({data:{id:'other-follow',supplierId:'store-056',buyerId:'buyer-2',createdAt:when}})
 const cat=await db.categories.create({data:{name:'Cloth',slug:'cloth'}})
 await db.products.createMany({data:Array.from({length:6},(_,i)=>({id:'cloth-'+i,supplierId:i<5?'store-052':'store-054',categoryId:cat.id,name:'Cotton '+i,slug:'cotton-'+i,description:'Fixture',basePrice:10,stockQuantity:12,isActive:i!==4,isApproved:i!==3}))})
 await db.supplierReviews.createMany({data:[{supplierId:'store-051',buyerId:'buyer-1',rating:4},{supplierId:'store-051',buyerId:'buyer-2',rating:5},{supplierId:'store-052',buyerId:'buyer-2',rating:3}]})
 // Three shipment records under one buyer order = one order, not three favorite signals.
 const order=await db.orders.create({data:{buyerId:'buyer-1',orderNumber:'fixture-one',totalAmount:30,paymentStatus:'unpaid'}})
 for(const [ix,s] of ['052','052','054'].entries()){
  const ship=await db.subOrders.create({data:{orderId:order.id,supplierId:'store-'+s,subtotal:10}})
  await db.orderItems.create({data:{subOrderId:ship.id,productId:s==='052'?'cloth-0':'cloth-5',quantity:1,unitPrice:10,totalPrice:10}})
 }
 writeFileSync(path+'.fixture.json',JSON.stringify({buyers}),{mode:0o600})
 console.log('53 tied follows, one unavailable store, separately purchased/unfollowed seller, one order with three shipments, independent second buyer')
}finally{await db.$disconnect()}
