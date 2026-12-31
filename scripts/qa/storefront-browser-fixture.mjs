import assert from 'node:assert/strict'
import {realpathSync,mkdtempSync,writeFileSync} from 'node:fs'
const file=process.env.DATABASE_URL?.slice(5)
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!file?.startsWith('/tmp/zylod-storefront-terms-')||realpathSync(file)!==file)throw Error('Dedicated disposable storefront database required')
const {db}=await import('../../src/lib/db.ts')
try{
 assert.equal(await db.products.count(),0)
 const seller=await db.users.create({data:{userType:'supplier',authProvider:'email'}})
 const sp=await db.supplierProfiles.create({data:{userId:seller.id,companyName:'Synthetic Bolts and Trims',nidNumber:'fixture',nidFrontImageUrl:'fixture',nidBackImageUrl:'fixture',tradeLicenseNumber:'fixture',tradeLicenseImageUrl:'fixture',tinNumber:'fixture',bankAccountName:'fixture',bankAccountNumber:'fixture',bankName:'fixture',branch:'fixture'}})
 const cat=await db.categories.create({data:{name:'Cloth',slug:'cloth'}}),trim=await db.categories.create({data:{name:'Trims',slug:'trims'}})
 const mk=(i,over={})=>({id:'storefront-fixture-'+String(i).padStart(3,'0'),name:'Local cloth '+i,sku:'ROLL-'+i,description:'Synthetic local listing',slug:'local-cloth-'+i,unit:'pcs',moq:1,basePrice:8,stockQuantity:40,isActive:true,isApproved:true,categoryId:cat.id,supplierId:sp.id,createdAt:new Date(1700020000000-i*1000),...over})
 const rows=Array.from({length:30},(_,i)=>mk(i+1))
 Object.assign(rows[0],{name:'Cotton pack',bundleSize:12,moq:2,basePrice:74.5})
 Object.assign(rows[1],{name:'Split-stock trim',moq:5,basePrice:99,stockQuantity:8})
 Object.assign(rows[2],{name:'Foreign base cloth',currency:'USD',basePrice:18.30})
 Object.assign(rows[3],{name:'Measured cotton',unit:'kg',moq:8.25,basePrice:5.50})
 Object.assign(rows[4],{name:'Unconfirmed old pack',bundleSize:.5})
 Object.assign(rows[29],{name:'Last published trim',categoryId:trim.id})
 await db.products.createMany({data:[...rows,mk(31,{isApproved:false}),mk(32,{isActive:false})]})
 await db.productVariants.createMany({data:['Red','Blue'].map((v,i)=>({productId:rows[1].id,variantName:'Finish',variantValue:v,sku:'TRIM-'+i,stockQuantity:4}))})
 await db.productPriceTiers.createMany({data:[{productId:rows[0].id,minQty:2,maxQty:4,pricePerUnit:70.25},{productId:rows[3].id,minQty:8.25,maxQty:9,pricePerUnit:4.5}]})
 const dir=mkdtempSync('/tmp/zylod-storefront-browser-')
 const fixture={supplierId:sp.id,first:rows[0].id,last:rows[29].id}
 if(process.env.ZYLOD_STOREFRONT_INQUIRY==='1'){
  const {createSession}=await import('../../src/lib/auth.ts')
  const buyer=await db.users.create({data:{userType:'buyer',authProvider:'email'}})
  const second=await db.users.create({data:{userType:'supplier',authProvider:'email'}})
  const secondProfile=await db.supplierProfiles.create({data:{userId:second.id,companyName:'Synthetic Sylhet Jute',nidNumber:'fixture',nidFrontImageUrl:'fixture',nidBackImageUrl:'fixture',tradeLicenseNumber:'fixture',tradeLicenseImageUrl:'fixture',tinNumber:'fixture',bankAccountName:'fixture',bankAccountNumber:'fixture',bankName:'fixture',branch:'fixture'}})
  if(process.env.ZYLOD_STORY_FILINGS==='1'){
   await db.productCertifications.createMany({data:[{productId:rows[0].id,certName:'Fixture cotton filing'},{productId:'storefront-fixture-031',certName:'Unpublished fixture filing'}].map(row=>({...row,issuedBy:'Fixture mill',issuedAt:new Date('2026-01-10T00:00:00Z')}))})
   fixture.storyFilings=true
  }
  Object.assign(fixture,{buyer:{id:buyer.id,token:await createSession(buyer.id)},sellers:[{id:sp.id,name:sp.companyName,token:await createSession(seller.id)},{id:secondProfile.id,name:secondProfile.companyName,token:await createSession(second.id)}]})
 }
 writeFileSync(dir+'/fixture.json',JSON.stringify(fixture),{mode:0o600})
 console.log('Synthetic storefront fixture: '+dir)
}finally{await db.$disconnect()}
