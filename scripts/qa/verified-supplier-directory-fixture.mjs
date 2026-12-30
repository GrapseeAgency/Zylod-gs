import assert from 'node:assert/strict'
import {realpathSync} from 'node:fs'
const path=process.env.DATABASE_URL?.slice(5)
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!/^\/tmp\/zylod-verified-directory-[a-zA-Z0-9-]+\.sqlite$/.test(path||'')||realpathSync(path)!==path)throw Error('Only a dedicated disposable verified-directory fixture is allowed')
const {db}=await import('../../src/lib/db.ts')
try{
 assert.equal(await db.users.count(),0)
 const id=n=>String(n).padStart(3,'0')
 await db.users.createMany({data:Array.from({length:55},(_,i)=>({id:'d-user-'+id(i+1),userType:'supplier',authProvider:'email',accountStatus:i===54?'suspended':'active'}))})
 await db.addresses.create({data:{id:'d-late-warehouse',userId:'d-user-053',label:'Warehouse',addressLine1:'Fixture',city:'নরসিংদী',district:'Narsingdi',postalCode:'1600'}})
 await db.supplierProfiles.createMany({data:Array.from({length:55},(_,i)=>({id:'d-sup-'+id(i+1),userId:'d-user-'+id(i+1),companyName:i<41?'Jute cooperative':i===52?'Zaman Jute Mill':'Textile group '+id(i+1),verificationStatus:i===53?'pending':'approved',ratingAvg:4.9,ratingCount:24,warehouseAddressId:i===52?'d-late-warehouse':null,
   ...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'fixture']))}))})
 for (const [n,rating] of [[1,3],[2,4]]){
   const b=await db.users.create({data:{id:'d-buyer-'+n,userType:'buyer',authProvider:'email'}})
   await db.supplierReviews.create({data:{buyerId:b.id,supplierId:'d-sup-053',rating}})
 }
 const cat=await db.categories.create({data:{name:'Fabric',slug:'fixture-fabric'}})
 await db.products.createMany({data:[0,1,2].map(i=>({name:'Fixture cloth '+i,description:'Synthetic',slug:'cloth-'+i,stockQuantity:40,basePrice:15,categoryId:cat.id,supplierId:'d-sup-053',isActive:i!==1,isApproved:i!==2}))})
 console.log('Seeded 53 directory members, two ineligible profiles, three listings and two supplier reviews')
} finally {await db.$disconnect()}
