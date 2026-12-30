import assert from 'node:assert/strict'
import {realpathSync} from 'node:fs'
const f=process.env.DATABASE_URL?.slice(5)
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!/^\/tmp\/zylod-store-cert-[a-zA-Z0-9-]+\.sqlite$/.test(f||'')||realpathSync(f)!==f)throw Error('Dedicated disposable store certificate DB required')
const {db}=await import('../../src/lib/db.ts')
try{
 assert.equal(await db.users.count(),0)
 const owner=await db.users.create({data:{userType:'supplier',authProvider:'email'}})
 await db.supplierProfiles.create({data:{id:'s-loom',userId:owner.id,companyName:'Loom Factory',verificationStatus:'approved',...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'fixture']))}})
 const category=await db.categories.create({data:{name:'Rolls',slug:'loom-rolls'}})
 await db.products.createMany({data:Array.from({length:8},(_,i)=>({id:'loom-product-'+i,supplierId:'s-loom',categoryId:category.id,name:'Woven roll '+i,slug:'woven-roll-'+i,description:'fixture',basePrice:120,stockQuantity:50,isActive:i!==7,isApproved:i!==6}))})
 const at=(d)=>new Date(Date.now()+d*86400000),base=at(-100),pad=n=>String(n).padStart(2,'0')
 const rows=Array.from({length:42},(_,i)=>({id:'file-'+pad(i+1),productId:'loom-product-'+Math.floor(i/10),certName:'Loom record '+pad(i+1),issuedBy:'Fixture Loom Council',issuedAt:base,expiresAt:at(140)}))
 // Only product 5 owns a future-dated unique filter name.
 rows.push({id:'future',productId:'loom-product-5',certName:'Future Batch Record',issuedBy:'Dhaka Textile Lab',issuedAt:at(20),expiresAt:at(100)},
  {id:'undated',productId:'loom-product-4',certName:'No Expiry Record',issuedBy:'Dhaka Textile Lab',issuedAt:at(-50),expiresAt:null},
  {id:'soon',productId:'loom-product-4',certName:'Approaching Record',issuedBy:'Dhaka Textile Lab',issuedAt:at(-12),expiresAt:at(10)},
  {id:'expired',productId:'loom-product-4',certName:'Expired Batch Record',issuedBy:'Dhaka Textile Lab',issuedAt:at(-400),expiresAt:at(-100)},
  {id:'wrong',productId:'loom-product-4',certName:'Restored Dates Record',issuedBy:'Dhaka Textile Lab',issuedAt:at(-9),expiresAt:at(-15)},
  {id:'pending',productId:'loom-product-6',certName:'Not public',issuedBy:'Fixture',issuedAt:base,expiresAt:at(90)},
  {id:'withdrawn',productId:'loom-product-7',certName:'Not public',issuedBy:'Fixture',issuedAt:base,expiresAt:at(90)})
 await db.productCertifications.createMany({data:rows})
 console.log('47 public filings; 42 share one issue instant; two unpublished records; no external documents or providers')
}finally{await db.$disconnect()}
