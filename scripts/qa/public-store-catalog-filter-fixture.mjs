import assert from 'node:assert/strict'
import {realpathSync} from 'node:fs'
const file=process.env.DATABASE_URL?.slice(5)
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!/^\/tmp\/zylod-store-catalog-filter-[a-zA-Z0-9-]+\.sqlite$/.test(file||'')||realpathSync(file)!==file)throw Error('Dedicated disposable public supplier catalog required')
const {db}=await import('../../src/lib/db.ts')
try{
 assert.equal(await db.users.count(),0)
 for(const id of ['factory','other']){
  const user=await db.users.create({data:{userType:'supplier',authProvider:'email'}})
  await db.supplierProfiles.create({data:{id,userId:user.id,companyName:id==='factory'?'Dhaka Packing Mill':'Other Mill',verificationStatus:'approved',
   ...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'fixture']))}})
 }
 await db.categories.createMany({data:[{id:'cloth',name:'Cloth',slug:'cloth'},{id:'machinery',name:'Machinery',slug:'machinery'}]})
 const pad=n=>String(n).padStart(3,'0')
 await db.categories.createMany({data:[{id:'cloth-loop',parentId:'cloth',name:'Loops',slug:'cloth-loops'},{id:'machine-loop',parentId:'machinery',name:'Loops',slug:'machine-loops'},
   ...Array.from({length:26},(_,i)=>({id:'dept-'+pad(i),name:'Tools '+pad(i),slug:'tools-'+pad(i)}))]})
 const product=(n,categoryId,over={})=>({id:'stock-'+pad(n),name:'Stock listing '+pad(n),description:'Disposable',sku:'ROOT-'+pad(n),slug:'stock-'+pad(n),supplierId:'factory',categoryId,moq:1,basePrice:10,stockQuantity:100,isActive:true,isApproved:true,createdAt:new Date(1700000000000-n*1000),...over})
 const rows=Array.from({length:47},(_,i)=>product(i+1,'cloth-loop'))
 rows.push(product(48,'machine-loop',{name:'Industrial loop 12-pack',bundleSize:12,moq:2}),...Array.from({length:26},(_,i)=>product(49+i,'dept-'+pad(i))))
 rows.push(product(75,'machine-loop',{isApproved:false}),product(76,'machine-loop',{isActive:false}),product(77,'machine-loop',{supplierId:'other'}))
 await db.products.createMany({data:rows})
 await db.productVariants.createMany({data:[{id:'red-loop',productId:'stock-048',variantName:'Finish',variantValue:'Red',sku:'লুপ-১২',priceOverride:74.55,stockQuantity:12},{id:'blue-loop',productId:'stock-048',variantName:'Finish',variantValue:'Blue',sku:'LOOP-BLUE',priceOverride:12,stockQuantity:15},{id:'other-loop',productId:'stock-077',variantName:'Finish',variantValue:'Other',sku:'লুপ-১২',priceOverride:5,stockQuantity:15}]})
 await db.productVariants.createMany({data:[{id:'shared-thin',productId:'stock-049',variantName:'Gauge',variantValue:'Thin',sku:'DUP-PACK',priceOverride:3,stockQuantity:12},{id:'shared-thick',productId:'stock-049',variantName:'Gauge',variantValue:'Thick',sku:'DUP-PACK',priceOverride:8,stockQuantity:15}]})
 console.log('74 public supplier listings across 30 reachable category nodes; duplicate leaf names, foreign seller and pending/withdrawn sibling rows')
}finally{await db.$disconnect()}
