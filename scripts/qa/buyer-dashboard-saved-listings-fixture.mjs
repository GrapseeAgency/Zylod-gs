import assert from 'node:assert/strict'
import {realpathSync,writeFileSync} from 'node:fs'
const path=process.env.DATABASE_URL?.slice(5)
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!/^\/tmp\/zylod-saved-listing-dashboard-[a-zA-Z0-9-]+\.sqlite$/.test(path||'')||realpathSync(path)!==path)throw Error('Dedicated saved-listing disposable database required')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
try{
 assert.equal(await db.users.count(),0)
 const buyers=[]
 for(const id of ['buyer','other']){await db.users.create({data:{id,userType:'buyer',authProvider:'email'}});buyers.push({id,token:await createSession(id)})}
 await db.users.create({data:{id:'owner',userType:'supplier',authProvider:'email'}})
 await db.supplierProfiles.create({data:{id:'mill',userId:'owner',companyName:'Test mill',...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'fixture']))}})
 const cat=await db.categories.create({data:{name:'Test catalog',slug:'test-catalog'}})
 const when=new Date('2026-12-08T12:00:00Z')
 for(const [i,[id,name,extra]] of [
 ['foreign','Foreign listing',{currency:'USD'}],['withdrawn','Unpublished replacement label',{isApproved:false}],
 ['split','Split stock',{moq:3,stockQuantity:4}],['measure','Measured cotton',{unit:'kg',moq:8.25,basePrice:77}],
 ['pack','Twelve-piece bundle',{moq:2,bundleSize:12,unit:'pcs',basePrice:14}]
 ].entries()){
  await db.products.create({data:{id,slug:id,name,supplierId:'mill',categoryId:cat.id,description:'Test',basePrice:20,currency:'BDT',unit:'pcs',moq:1,stockQuantity:100,isActive:true,isApproved:true,...extra}})
  await db.wishlists.create({data:{id:'saved-'+i,buyerId:'buyer',productId:id,createdAt:when}})
 }
 for(const [id,productId,price,stock] of [['cheap','pack',12,1],['red','pack',74.55,3],['blue','pack',80,4],['small','split',4.20,2],['other-small','split',4.83,2]])
  await db.productVariants.create({data:{id,productId,variantName:'Option',variantValue:id,stockQuantity:stock,priceOverride:price}})
 for(const [minQty,maxQty,pricePerUnit] of [[1,2,11],[3,4,9],[5,7.99,7],[8,9,4.5],[10,null,40]])
  await db.productPriceTiers.create({data:{productId:'measure',minQty,maxQty,pricePerUnit}})
 await db.wishlists.create({data:{id:'other-save',buyerId:'other',productId:'measure',createdAt:when}})
 writeFileSync(path+'.fixture.json',JSON.stringify({buyers}),{mode:0o600});console.log('Saved 5 tied reference rows: option range with an ineligible cheaper SKU, right finite tier at 8.25 kg, split stock, withdrawn label, foreign-denominated price.')
}finally{await db.$disconnect()}
