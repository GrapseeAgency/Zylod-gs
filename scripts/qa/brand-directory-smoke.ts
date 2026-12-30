import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {realpathSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {sep} from 'node:path'
import {PrismaClient} from '@prisma/client'
const api=new URL(process.env.QA_BASE??'http://127.0.0.1:3187'),file=(process.env.DATABASE_URL??'').slice(5),root=realpathSync(process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP||tmpdir())
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!file.startsWith(root+sep)||realpathSync(file)!==file||api.protocol!=='http:'||!['127.0.0.1','localhost'].includes(api.hostname)||api.pathname!=='/'||api.username||api.password||api.search||api.hash)throw Error('Fresh disposable SQLite and loopback required')
const db=new PrismaClient(),baseline=process.env.QA_BRAND_BASELINE==='1'
try{
 assert.equal(await db.products.count(),0)
 const supplier=async(name:string)=>{const user=await db.users.create({data:{authProvider:'email',userType:'supplier'}});return (await db.supplierProfiles.create({data:{userId:user.id,companyName:name,nidNumber:'fixture',nidFrontImageUrl:'',nidBackImageUrl:'',tradeLicenseNumber:'fixture',tradeLicenseImageUrl:'',tinNumber:'',bankAccountName:'',bankAccountNumber:'',bankName:'',branch:''}})).id}
 const a=await supplier('North loom'),b=await supplier('South loom'),category=await db.categories.create({data:{name:'Textiles',slug:randomUUID()}})
 const make=(name:string,brand:string|null,supplierId=a)=>({name,brand,supplierId,categoryId:category.id,sku:randomUUID(),slug:randomUUID(),description:'Local wholesale fixture',moq:2,unit:'pcs',basePrice:100,stockQuantity:20,isApproved:true})
 await db.products.createMany({data:Array.from({length:65},(_,i)=>make('Woven shade '+(i+1),'Loom '+String(i+1).padStart(3,'0')))})
 const target='Zebra Mill',woven=await db.products.create({data:{...make('Zebra checked cloth',target),bundleSize:12,soldCount:15,priceTiers:{create:{minQty:2,maxQty:4,pricePerUnit:74.5}}}})
 await db.products.create({data:{...make('Imported mill roll',target,b),currency:'USD',unit:'kg',basePrice:1}})
 await db.products.create({data:{...make('Option-only cloth',target),basePrice:2,variants:{create:[{variantName:'Colour',variantValue:'Blue',stockQuantity:1,priceOverride:1},{variantName:'Colour',variantValue:'Pink',stockQuantity:1,priceOverride:1}]}}})
 await db.products.create({data:{...make('Publisher draft','Draft only'),isApproved:false}})
 await db.products.createMany({data:[{...make('Withdrawn brand','Pulled only'),isActive:false},make('Not branded',null),make('Whitespace label','  '),make('Case lower','loom 001'),make('Foreign only','USD Only'),make('Newly listed','Other brand')]})
 await db.products.updateMany({where:{name:'Foreign only'},data:{currency:'USD'}})
 const request=async(path:string)=>{const r=await fetch(api.origin+path);return {status:r.status,...await r.json()}}
 const live=await request('/api/brands?search=Zebra&view=directory');assert.equal(live.status,200);const row=live.data[0]
 if(baseline){
  assert.equal(row.startingPrice,1);console.log('BASELINE brand projects one bare scalar of 1 from a USD/kg listing as a brand starting price despite the reachable two 12-piece bundles at BDT 74.50 each.')
 }else{
  assert.deepEqual([row.name,row.productCount,row.supplierCount,row.startingPrice,row.representativeProduct.id,row.representativeProduct.bundleSize,row.representativeProduct.purchaseTerms.min,row.representativeProduct.purchaseTerms.goods],[target,3,2,null,woven.id,12,74.5,149])
  assert.deepEqual([live.pagination.total,live.pagination.listingTotal,live.pagination.hasMore],[1,3,false])
  const usa=await request('/api/brands?view=directory&search=USD');assert.equal(usa.data[0].representativeProduct.purchaseTerms.available,false)
  const ids=new Set<string>();let cursor:string|null=null,afterFirst=''
  do{const response=await request('/api/brands?view=directory&limit=13'+(cursor?'&cursor='+encodeURIComponent(cursor):''));assert.equal(response.status,200);assert.equal(response.pagination.total,69);for(const r of response.data){assert(!ids.has(r.name));ids.add(r.name)}cursor=response.pagination.nextCursor;if(!afterFirst)afterFirst=cursor??''}while(cursor)
  assert.equal(ids.size,69);assert(!ids.has('  '));assert(ids.has(target));assert(ids.has('Loom 001')&&ids.has('loom 001'));assert(!ids.has('Draft only'))
  assert.equal((await request('/api/brands?view=directory&search=unrelated&cursor='+encodeURIComponent(afterFirst))).status,400)
  const later=await request('/api/brands?search=Loom%200&view=directory&limit=2');const last=later.data.at(-1).name;await db.products.updateMany({where:{brand:last},data:{isActive:false}})
  const continued=await request('/api/brands?search=Loom%200&view=directory&limit=2&cursor='+encodeURIComponent(later.pagination.nextCursor));assert.equal(continued.status,200);assert(continued.data.length===2&&continued.data.every((r:any)=>r.name!==last))
  const exact=await request('/api/products?brand='+encodeURIComponent(target));assert.equal(exact.pagination.total,3);assert(exact.data.every((p:any)=>p.brand===target))
  console.log('PASS 69 distinct published names; stable literal search, case ties, deleted anchor, wrong-filter cursor refusal; actual two suppliers and exact representative-tier basis; no brand-wide or foreign price.')
 }
 if(process.env.QA_BRAND_BROWSER==='1')await (await import('./brand-directory-browser')).runBrandBrowser(api,{baseline,target,product:woven.id})
 assert.equal(await db.orders.count(),0);assert.equal(await db.cartItems.count(),0)
}finally{await db.$disconnect()}
