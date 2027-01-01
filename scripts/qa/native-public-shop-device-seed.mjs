import assert from 'node:assert/strict'
import {realpathSync} from 'node:fs'
import bcrypt from 'bcryptjs'
const url=process.env.DATABASE_URL
assert.equal(process.env.ZYLOD_QA_DISPOSABLE_DB,'1')
if(url==='file:../db/native-public-shop.db')assert(realpathSync('db/native-public-shop.db').endsWith('/db/native-public-shop.db'))
else{const s=url?.replace(/^file:/,'');assert(/^file:\/tmp\/zylod-native-shop-[\w-]+\/fixture[.]db$/.test(url)&&s===realpathSync(s))}
const {db}=await import('../../src/lib/db.ts');const email=process.env.QA_STORE_EMAIL,pw=process.env.QA_STORE_PASSWORD;assert(/^store[a-f0-9]+@example\.invalid$/.test(email)&&pw.length>10)
try{
 assert.equal(await db.users.count(),0);const hash=await bcrypt.hash(pw,10)
 await db.users.create({data:{id:'shop-buyer',email,passwordHash:hash,userType:'buyer',authProvider:'email',accountStatus:'active',isEmailVerified:true}});await db.buyerProfiles.create({data:{userId:'shop-buyer',fullName:'Buyer QA'}})
 const privateBits=Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'not public']))
 for(const [id,account,name,status] of [['woven-store','collision-account','Synthetic Woven Shop','active'],['collision-account','other-account','Different Supplier','active'],['withdrawn-store','closed-account','Withdrawn Supplier','suspended']]){
   await db.users.create({data:{id:account,userType:'supplier',authProvider:'email',accountStatus:status}})
   await db.supplierProfiles.create({data:{...privateBits,id,userId:account,companyName:name,verificationStatus:'approved'}})
 }
 const cat=await db.categories.create({data:{id:'woven',name:'QA woven fabric',slug:'qa-woven'}})
 const ids=['cotton','foreign','draft','retired',...Array.from({length:24},(_,i)=>'extra-'+i.toString().padStart(2,'0'))]
 for(const [i,id] of ids.entries()){await db.products.create({data:{id,supplierId:'woven-store',categoryId:cat.id,createdAt:new Date(Date.UTC(2026,11,10,12,0,0)-i*1000),name:'QA '+id,sku:'SKU-'+id,slug:'qa-'+id,description:'Disposable product',basePrice:99.5,unit:'pcs',bundleSize:12,moq:1.5,stockQuantity:90,isActive:id!=='retired',isApproved:id!=='draft',currency:id==='foreign'?'USD':'BDT',thumbnailUrl:'/images/products/'+(i%2?'rice':'cotton-fabric')+'.png'}})}
 await db.productVariants.createMany({data:[{id:'option-ink',productId:'cotton',variantName:'Color',variantValue:'Ink',sku:'INK-12',stockQuantity:20,priceOverride:74.55},{id:'option-split',productId:'cotton',variantName:'Color',variantValue:'Red',sku:'RED-12',stockQuantity:1,priceOverride:20}]})
 await db.sellerStoreCustomizations.create({data:{supplierId:'woven-store',theme:'default',customSections:JSON.stringify({aboutBio:'Public woven story',featuredProductIds:['cotton','draft','retired'],privateOwnerDraft:'not public'})}})
 await db.supplierReviews.create({data:{supplierId:'woven-store',buyerId:'shop-buyer',rating:4,comment:'Synthetic store review'}})
 console.log('Seeded exact colliding identities, two purchasable previews, 26 published goods, one public review; no inquiries or orders.')
}finally{await db.$disconnect()}
