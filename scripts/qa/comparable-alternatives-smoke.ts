import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {realpathSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {sep} from 'node:path'
import {PrismaClient} from '@prisma/client'
const api=new URL(process.env.QA_BASE??'http://127.0.0.1:3187'),file=(process.env.DATABASE_URL??'').slice(5),root=realpathSync(process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP||tmpdir())
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!file.startsWith(root+sep)||realpathSync(file)!==file||api.protocol!=='http:'||!['127.0.0.1','localhost'].includes(api.hostname)||api.pathname!=='/'||api.username||api.password||api.search||api.hash)throw Error('Fresh disposable SQLite/loopback required')
const db=new PrismaClient(),baseline=process.env.QA_ALT_BASELINE==='1'
try{
 assert.equal(await db.products.count(),0)
 const supplier=async(name:string)=>{const u=await db.users.create({data:{authProvider:'email',userType:'supplier'}});return (await db.supplierProfiles.create({data:{userId:u.id,companyName:name,nidNumber:'fixture',nidFrontImageUrl:'',nidBackImageUrl:'',tradeLicenseNumber:'fixture',tradeLicenseImageUrl:'',tinNumber:'',bankAccountName:'',bankAccountNumber:'',bankName:'',branch:''}})).id}
 const a=await supplier('North mill'),b=await supplier('South mill'),cat=await db.categories.create({data:{name:'Yarn',slug:randomUUID()}}),other=await db.categories.create({data:{name:'Hardware',slug:randomUUID()}})
 const make=(name:string,extra:any={})=>({name,sku:randomUUID(),slug:randomUUID(),description:'Local catalog fixture',supplierId:b,categoryId:cat.id,moq:2,currency:'BDT',unit:'pcs',basePrice:100,stockQuantity:10,isApproved:true,createdAt:new Date('2025-01-01T00:00:00Z'),...extra})
 const anchor=await db.products.create({data:make('Blue yarn',{supplierId:a,bundleSize:12})})
 const silk=await db.products.create({data:make('Actual twelve-piece yarn',{bundleSize:12,createdAt:new Date('2024-01-01T00:00:00Z'),priceTiers:{create:[{minQty:2,maxQty:3,pricePerUnit:74.5},{minQty:15,maxQty:20,pricePerUnit:1}]}})})
 const opts=await db.products.create({data:make('Option case',{bundleSize:12,variants:{create:[{variantName:'Weave',variantValue:'Fine',stockQuantity:4,priceOverride:8},{variantName:'Weave',variantValue:'Low stock',stockQuantity:1,priceOverride:1}]}})})
 const split=await db.products.create({data:make('Split case',{bundleSize:12,variants:{create:[{variantName:'Weave',variantValue:'A',stockQuantity:1,priceOverride:9},{variantName:'Weave',variantValue:'B',stockQuantity:1,priceOverride:7}]}})})
 await db.products.createMany({data:Array.from({length:11},(_,i)=>make('Loose yarn '+(i+1),{unit:'kg',moq:0.25}))})
 const foreign=await db.products.create({data:make('Foreign kilo',{currency:'USD',unit:'kg',createdAt:new Date('2025-02-01T00:00:00Z')})})
 const bad=await db.products.create({data:make('Unclear pack',{bundleSize:0.5})})
 await db.products.createMany({data:[make('Hidden competitor',{bundleSize:12,isActive:false}),make('Draft competitor',{bundleSize:12,isApproved:false}),make('Unrelated bolts',{bundleSize:12,categoryId:other.id})]})
 const request=async(path:string)=>{const r=await fetch(api.origin+path);return {status:r.status,...await r.json()}}
 const get=(params:string,id=anchor.id)=>request('/api/products/'+id+'/similar?'+params)
 const first=await get('limit=8');assert.equal(first.status,200)
 if(baseline){
  const row=first.data.similarProducts.find((p:any)=>p.id===foreign.id);assert.equal(row.matchPercentage,100);assert(!first.data.similarProducts.some((p:any)=>p.id===silk.id));console.log('BASELINE USD per kg vs BDT twelve-piece pack advertised as 100% match, older eligible twelve-piece offer absent from the bounded list.')
 }else{
  assert.deepEqual([first.data.total,first.data.categoryTotal,first.data.sameBasisTotal],[16,16,3])
  assert.equal(first.data.similarProducts[0].id,foreign.id);assert.equal(first.data.similarProducts[0].matchPercentage,null);assert.equal(first.data.similarProducts[0].purchaseTerms.available,false)
  const matching=await get('basis=same&limit=8');assert.equal(matching.data.total,3)
  const byId=new Map<string,any>(matching.data.similarProducts.map((p:any)=>[p.id,p]))
  assert.deepEqual([...byId.keys()].sort(),[silk.id,opts.id,split.id].sort());assert.equal(byId.get(silk.id).purchaseTerms.min,74.5);assert.equal(byId.get(silk.id).purchaseTerms.goods,149);assert.equal(byId.get(opts.id).purchaseTerms.min,8);assert.equal(byId.get(split.id).purchaseTerms.available,false)
  const ids=new Set<string>();let cursor:string|null=null
  do{const r=await get('limit=3'+(cursor?'&cursor='+encodeURIComponent(cursor):''));assert.equal(r.status,200);for(const p of r.data.similarProducts){assert(!ids.has(p.id));ids.add(p.id)}cursor=r.data.nextCursor}while(cursor)
  assert.equal(ids.size,16)
  assert.equal((await get('basis=same&cursor='+encodeURIComponent(first.data.nextCursor))).status,409)
  assert.equal((await get('basis=same',bad.id)).status,422)
  const dead=await db.products.findFirstOrThrow({where:{name:'Draft competitor'}});assert.equal((await get('',dead.id)).status,404)
  console.log('PASS real category + same basis counts, finite tier at MOQ, eligible option, split-stock and USD unquoted, stable tied-date pages, incompatible continuation/refused unknown basis/withdrawn root.')
 }
 if(process.env.QA_ALT_BROWSER==='1')await (await import('./comparable-alternatives-browser')).runAlternativeBrowser(api,{baseline,anchor:anchor.id,foreign:foreign.id,silk:silk.id})
 if(!baseline){
  const page=await get('limit=2'),last=page.data.similarProducts.at(-1);await db.products.update({where:{id:last.id},data:{isActive:false}})
  const next=await get('limit=2&cursor='+encodeURIComponent(page.data.nextCursor));assert.equal(next.status,200);assert(!next.data.similarProducts.some((p:any)=>p.id===last.id))
  await db.products.update({where:{id:anchor.id},data:{bundleSize:24}})
  assert.equal((await get('limit=2&cursor='+encodeURIComponent(page.data.nextCursor))).status,409)
  console.log('PASS former anchor withdrawal continues without repeating; changed source pack forces fresh comparison.')
 }
 assert.equal(await db.orders.count(),0);assert.equal(await db.cartItems.count(),0)
}finally{await db.$disconnect()}
