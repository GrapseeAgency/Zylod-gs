import assert from 'node:assert/strict'
import {realpathSync} from 'node:fs'
import bcrypt from 'bcryptjs'
assert.equal(process.env.ZYLOD_QA_DISPOSABLE_DB,'1')
const url=process.env.DATABASE_URL??'',device='file:../db/native-private-history.db'
if(url===device)assert(realpathSync('db/native-private-history.db').endsWith('/db/native-private-history.db'))
else {const local=url.replace(/^file:/,'');assert(/^file:\/tmp\/zylod-native-history-[A-Za-z0-9_-]+\/fixture[.]db$/.test(url)&&local===realpathSync(local))}
const {db}=await import('../../src/lib/db.ts')
try{
 assert.equal(await db.users.count(),0);const email=process.env.QA_HISTORY_EMAIL,pw=process.env.QA_HISTORY_PASSWORD
 assert(/^hist[a-f0-9]+@example\.invalid$/.test(email)&&pw.length>10)
 await db.users.create({data:{id:'hist-buyer',email,userType:'buyer',authProvider:'email',passwordHash:await bcrypt.hash(pw,10),isEmailVerified:true,accountStatus:'active'}})
 await db.buyerProfiles.create({data:{userId:'hist-buyer',fullName:'Synthetic buyer'}})
 await db.users.create({data:{id:'hist-seller',userType:'supplier',authProvider:'email',accountStatus:'active'}})
 const s=await db.supplierProfiles.create({data:{userId:'hist-seller',companyName:'QA Woven Store',verificationStatus:'approved',...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'synthetic fixture only']))}})
 const cat=await db.categories.create({data:{id:'woven',name:'QA Woven fabric',slug:'qa-woven'}})
 await db.users.create({data:{id:'hist-other',userType:'buyer',authProvider:'email',accountStatus:'active'}})
 const day=new Date('2026-12-01T08:00:00Z');const current=new Date(),yesterday=new Date(current.getTime()-86400000)
 for(const id of ['cotton','foreign','hidden']){
   await db.products.create({data:{id,supplierId:s.id,categoryId:cat.id,name:'QA '+id,sku:'SKU-'+id,slug:'qa-'+id,description:'Synthetic product',thumbnailUrl:id==='hidden'?null:'/images/products/'+(id==='cotton'?'cotton-fabric':'rice')+'.png',basePrice:74.55,currency:id==='foreign'?'USD':'BDT',unit:'pcs',bundleSize:12,moq:1.5,stockQuantity:70,isActive:true,isApproved:id!=='hidden'}})
   await db.browsingHistory.create({data:{id:'view-'+id,buyerId:'hist-buyer',productId:id,viewedAt:id==='foreign'?yesterday:current}})
 }
 await db.wishlists.create({data:{id:'saved-cotton',buyerId:'hist-buyer',productId:'cotton'}})
 await db.browsingHistory.create({data:{id:'private-other-view',buyerId:'hist-other',productId:'cotton',viewedAt:day}})
 const common='QA cotton'
 await db.searchHistory.createMany({data:[
   ...Array.from({length:22},(_,i)=>({id:'past-'+String(i).padStart(2,'0'),userId:'hist-buyer',query:'QA archive '+String(i).padStart(2,'0'),searchType:'text',createdAt:day})),
   {id:'typed-exact',userId:'hist-buyer',query:common,searchType:'text',filters:JSON.stringify({category:'qa-woven',minPrice:'50',sortBy:'name',sortOrder:'asc'}),createdAt:day},
   {id:'voice-exact',userId:'hist-buyer',query:common,searchType:'voice',createdAt:day},
   {id:'other-query',userId:'hist-other',query:common,searchType:'text',createdAt:day}
 ]})
}finally{await db.$disconnect()}
