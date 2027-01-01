import assert from 'node:assert/strict'
import {realpathSync} from 'node:fs'
import bcrypt from 'bcryptjs'
assert.equal(process.env.ZYLOD_QA_DISPOSABLE_DB,'1')
const url=process.env.DATABASE_URL??'',device='file:../db/native-saved-register.db'
if(url===device)assert(realpathSync('db/native-saved-register.db').endsWith('/db/native-saved-register.db'))
else {const local=url.replace(/^file:/,'');assert(/^file:\/tmp\/zylod-native-shelf-[A-Za-z0-9_-]+\/fixture[.]db$/.test(url)&&local===realpathSync(local))}
const {db}=await import('../../src/lib/db.ts')
try{
 assert.equal(await db.users.count(),0);const email=process.env.QA_SHELF_EMAIL,pw=process.env.QA_SHELF_PASSWORD
 assert(/^shelf[a-f0-9]+@example\.invalid$/.test(email)&&pw.length>10)
 await db.users.create({data:{id:'shelf-buyer',email,userType:'buyer',authProvider:'email',passwordHash:await bcrypt.hash(pw,10),isEmailVerified:true,accountStatus:'active'}})
 await db.buyerProfiles.create({data:{userId:'shelf-buyer',fullName:'Synthetic buyer'}})
 await db.users.create({data:{id:'shelf-seller',userType:'supplier',authProvider:'email',accountStatus:'active'}})
 const s=await db.supplierProfiles.create({data:{userId:'shelf-seller',companyName:'QA Woven Store',verificationStatus:'approved',...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'synthetic fixture only']))}})
 const cat=await db.categories.create({data:{id:'woven',name:'QA Woven fabric',slug:'qa-woven'}})
 await db.followedCategories.create({data:{id:'follow-woven',buyerId:'shelf-buyer',categoryId:cat.id}})
 await db.favoriteSuppliers.create({data:{id:'follow-shop',buyerId:'shelf-buyer',supplierId:s.id}})
 for(const id of ['indigo','old',...Array.from({length:22},(_,n)=>'lot-'+n.toString().padStart(2,'0'))]){
  await db.products.create({data:{id,supplierId:s.id,categoryId:cat.id,name:'QA '+id,sku:'SKU-'+id,slug:'qa-'+id,description:'Synthetic row',thumbnailUrl:id==='old'?null:'/images/products/'+(['tshirts','rice','ceramic-dinner-set','led-bulb-9w','cotton-fabric','jute-bags'][id==='indigo'?0:Number(id.slice(-2))%6])+'.png',basePrice:99.5,currency:'BDT',unit:'pcs',bundleSize:12,moq:1.5,stockQuantity:100,isActive:id!=='old',isApproved:true}})
  await db.wishlists.create({data:{id:'wish-'+id,buyerId:'shelf-buyer',productId:id,note:'QA note for '+id,createdAt:new Date('2026-12-01T08:00:00Z')}})
 }
 await db.productVariants.create({data:{id:'blue-option',productId:'indigo',variantName:'Color',variantValue:'Ink',sku:'OPT-INK',stockQuantity:100,priceOverride:74.55}})
 await db.productVariants.create({data:{id:'group-blue',productId:'lot-21',variantName:'Color',variantValue:'Blue',sku:'GROUP-BLUE',stockQuantity:60,priceOverride:37.25}})
 await db.savedForLater.create({data:{id:'kept-option',userId:'shelf-buyer',productId:'indigo',variantId:'blue-option',quantity:1.5,movedFrom:'cart'}})
}finally{await db.$disconnect()}
