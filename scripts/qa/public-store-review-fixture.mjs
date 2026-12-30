import assert from 'node:assert/strict'
import {realpathSync,writeFileSync} from 'node:fs'
const path=process.env.DATABASE_URL?.slice(5)
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!/^\/tmp\/zylod-store-reviews-[a-zA-Z0-9-]+\.sqlite$/.test(path||'')||realpathSync(path)!==path)throw Error('Dedicated local store review fixture required')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
try {
 assert.equal(await db.users.count(),0)
 const seller=await db.users.create({data:{userType:'supplier',authProvider:'email'}})
 await db.supplierProfiles.create({data:{id:'fixture-jute-store',userId:seller.id,companyName:'Jute Packing Works',verificationStatus:'approved',ratingAvg:4.9,ratingCount:999,
  ...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'fixture']))}})
 const ids=Array.from({length:63},(_,i)=>'review-fixture-'+String(i+1).padStart(3,'0')),sellerId='fixture-jute-store'
 await db.users.createMany({data:ids.map(id=>({id,userType:'buyer',authProvider:'email'}))})
 await db.orders.createMany({data:ids.map(id=>({id:'order-'+id,orderNumber:'LOCAL-'+id,buyerId:id,totalAmount:10,paymentStatus:'unpaid'}))})
 await db.subOrders.createMany({data:ids.map(id=>({orderId:'order-'+id,supplierId:sellerId,subtotal:10,status:'delivered'}))})
 const at=new Date(1700000000000)
 await db.supplierReviews.createMany({data:ids.map((id,i)=>({id:'record-'+id,buyerId:id,supplierId:sellerId,rating:i%5+1,comment:'Recorded sack review '+String(i+1).padStart(3,'0'),createdAt:at}))})
 const buyers=[]
 for(const id of ids.slice(0,4))buyers.push({id,token:await createSession(id),reviewId:'record-'+id})
 writeFileSync(path+'.fixture.json',JSON.stringify({supplierId:sellerId,buyers}),{mode:0o600})
 console.log('Seeded 63 tied reviews and four older reviewer sessions, with deliberately stale profile average and count')
} finally {await db.$disconnect()}
