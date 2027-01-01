import assert from 'node:assert/strict'
import {realpathSync} from 'node:fs'
import bcrypt from 'bcryptjs'
assert.equal(process.env.ZYLOD_QA_DISPOSABLE_DB,'1')
const url=process.env.DATABASE_URL??'',device='file:../db/native-partner-sheets.db'
if(url===device)assert(realpathSync('db/native-partner-sheets.db').endsWith('/db/native-partner-sheets.db'))
else {const local=url.replace(/^file:/,'');assert(/^file:\/tmp\/zylod-native-partner-[A-Za-z0-9_-]+\/fixture[.]db$/.test(url)&&local===realpathSync(local))}
const {db}=await import('../../src/lib/db.ts')
try{
 assert.equal(await db.users.count(),0);const email=process.env.QA_PARTNER_EMAIL,pw=process.env.QA_PARTNER_PASSWORD
 assert(/^fold[a-f0-9]+@example\.invalid$/.test(email)&&pw.length>10)
 await db.users.create({data:{id:'fold-buyer',email,userType:'buyer',authProvider:'email',passwordHash:await bcrypt.hash(pw,10),isEmailVerified:true,accountStatus:'active'}})
 await db.buyerProfiles.create({data:{userId:'fold-buyer',fullName:'Synthetic buyer'}})
 await db.users.create({data:{id:'fold-seller',userType:'supplier',authProvider:'email',accountStatus:'active'}})
 const s=await db.supplierProfiles.create({data:{userId:'fold-seller',companyName:'QA Woven Store',verificationStatus:'approved',...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'synthetic fixture only']))}})
 const cat=await db.categories.create({data:{id:'woven',name:'QA Woven fabric',slug:'qa-woven'}})
 await db.users.create({data:{id:'fold-other',userType:'buyer',authProvider:'email',accountStatus:'active'}})
 const day=new Date('2026-12-01T08:00:00Z')
 for(const id of ['weave','grain','retired']){
  await db.products.create({data:{id,supplierId:s.id,categoryId:cat.id,name:'QA '+id,sku:'SKU-'+id,slug:'qa-'+id,description:'Synthetic product',thumbnailUrl:'/images/products/'+(id==='weave'?'cotton-fabric':'rice')+'.png',basePrice:id==='weave'?74.55:88.25,currency:id==='grain'?'USD':'BDT',unit:'pcs',bundleSize:12,moq:1.5,stockQuantity:70,isActive:id!=='retired',isApproved:true}})
  await db.wishlists.create({data:{id:'wish-'+id,buyerId:'fold-buyer',productId:id,createdAt:day}})
 }
 await db.collections.create({data:{id:'private-fabric',userId:'fold-buyer',name:'QA private fabric',description:'Never include this personal memo',privacy:'PRIVATE'}})
 for(const productId of ['weave','grain','retired'])await db.collectionItems.create({data:{id:'selection-'+productId,productId,collectionId:'private-fabric',addedAt:day}})
 await db.collections.create({data:{id:'other-folder',userId:'fold-other',name:'Other owner',privacy:'PRIVATE'}})
}finally{await db.$disconnect()}
