// Public buyer lookup using literal supplier option codes. Run only on an isolated loopback fixture.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {realpathSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {sep} from 'node:path'
import {PrismaClient} from '@prisma/client'
const base=new URL(process.env.QA_BASE??'http://127.0.0.1:3187'),file=(process.env.DATABASE_URL??'').slice(5),root=realpathSync(process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP||tmpdir())
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!file.startsWith(root+sep)||realpathSync(file)!==file||base.protocol!=='http:'||!['127.0.0.1','localhost'].includes(base.hostname)||base.pathname!=='/'||base.username||base.password||base.search||base.hash)throw Error('New disposable SQLite and loopback required')
const db=new PrismaClient(),baseline=process.env.QA_SKU_BASELINE==='1'
try{
 assert.equal(await db.products.count(),0)
 const user=await db.users.create({data:{authProvider:'email',userType:'supplier'}}),supplier=await db.supplierProfiles.create({data:{userId:user.id,companyName:'Loopback mill',nidNumber:'fixture',nidFrontImageUrl:'',nidBackImageUrl:'',tradeLicenseNumber:'fixture',tradeLicenseImageUrl:'',tinNumber:'',bankAccountName:'',bankAccountNumber:'',bankName:'',branch:''}})
 const category=await db.categories.create({data:{name:'Textile',slug:randomUUID()}})
 const add=(name:string,code:string,variants:any[],extra:Record<string,unknown>={})=>db.products.create({data:{name,slug:randomUUID(),sku:code,description:'Wholesale fabric',supplierId:supplier.id,categoryId:category.id,isApproved:true,moq:2,unit:'pcs',bundleSize:12,basePrice:120,stockQuantity:40,variants:{create:variants},...extra},include:{variants:true}})
 const v=(sku:string,color:string,stockQuantity:number,priceOverride:number)=>({sku,variantName:'Color',variantValue:color,stockQuantity,priceOverride})
 const blueCode='Az-18_%',same='Thread-Aa',buyerCode='Cloth-Al',normal='Loom fabric'
 const listing=await add(normal,'Parent-LOOM',[v(blueCode,'Blue',5,74.5),v('Az-18-90','Red',10,2),v('Dry-X','Grey',1,3)])
 const secondUser=await db.users.create({data:{authProvider:'email',userType:'supplier'}})
 const secondSupplier=await db.supplierProfiles.create({data:{userId:secondUser.id,companyName:'Another loopback mill',nidNumber:'fixture',nidFrontImageUrl:'',nidBackImageUrl:'',tradeLicenseNumber:'fixture',tradeLicenseImageUrl:'',tinNumber:'',bankAccountName:'',bankAccountNumber:'',bankName:'',branch:''}})
 const crossCode='Shared-roll'
 const firstCross=await add('Matte paper','Matte-parent',[v(crossCode,'Matte',4,27)])
 const secondCross=await add('Glossy paper','Glossy-parent',[v(crossCode,'Glossy',3,110)],{supplierId:secondSupplier.id})
 const selected=listing.variants.find(v=>v.sku===blueCode)!
 const duplicate=await add('Doubled cloth','Parent-dup',[v(same,'Navy',4,14),v(same,'Black',5,9),v('Other-sibling','Pink',7,1)])
 const collision=await add('Plain twill',buyerCode,[v(buyerCode,'Natural',4,8),v('Twill-Y','Ochre',4,12)])
 await add('Unpublished cotton','Unlisted',[v(blueCode,'Blue',8,1)],{isApproved:false})
 await add('Withdrawn cotton','Inactive',[v(blueCode,'Blue',8,1)],{isActive:false})
 const get=async(path:string)=>{const response=await fetch(base.origin+path);assert.equal(response.status,200,path);return await response.json()}
 const routes=['/api/products?search=','/api/search?q=','/api/search/suggestions?q=']
 const rows=async(route:string,q:string)=>{const j=await get(route+encodeURIComponent(q));return route.includes('suggestions')?j.data.products:j.data}
 const resolved=(await get('/api/products/by-sku?sku='+encodeURIComponent(blueCode))).data
 assert.equal(resolved.line.variantId,selected.id);assert.equal(resolved.line.unitPrice,74.5)
 for(const route of routes){
  const hits=await rows(route,blueCode.toLowerCase())
  if(baseline){assert.equal(hits.length,0,route);console.log('BASELINE '+route+': no listing for the concrete option found by the real exact-SKU route.');continue}
  assert.deepEqual(hits.map((p:any)=>p.id),[listing.id]);const match=hits[0].optionSkuMatch
  assert.deepEqual([match.sku,match.count,match.option.id,match.option.variantValue,match.purchaseTerms.min,match.purchaseTerms.max],[blueCode,1,selected.id,'Blue',74.5,74.5])
  const unavailable=(await rows(route,'dry-x'))[0];assert.equal(unavailable.id,listing.id);assert.equal(unavailable.optionSkuMatch.purchaseTerms.available,false)
  const ambiguous=(await rows(route,same))[0];assert.equal(ambiguous.id,duplicate.id);assert.equal(ambiguous.optionSkuMatch.count,2);assert.equal(ambiguous.optionSkuMatch.option,null);assert.deepEqual([ambiguous.optionSkuMatch.purchaseTerms.min,ambiguous.optionSkuMatch.purchaseTerms.max],[9,14])
  const parent=(await rows(route,buyerCode))[0];assert.equal(parent.id,collision.id);assert.equal(parent.optionSkuMatch,null)
  const ordinary=(await rows(route,normal))[0];assert.equal(ordinary.id,listing.id);assert.equal(ordinary.optionSkuMatch,null)
  assert.equal((await rows(route,'Az-18!%')).length,0)
  const cross=(await rows(route,crossCode)).sort((a:any,b:any)=>a.id.localeCompare(b.id))
  assert.deepEqual(cross.map((p:any)=>[p.id,p.optionSkuMatch.option.id,p.optionSkuMatch.purchaseTerms.min]),[firstCross,secondCross].sort((a,b)=>a.id.localeCompare(b.id)).map(p=>[p.id,p.variants[0].id,p.variants[0].priceOverride]))

  console.log('PASS '+route+': exact concrete option incl punctuation/case, correct price, exhausted sibling, duplicate choice, parent collision, ordinary name, publication filter.')
 }
 if(!baseline&&process.env.QA_SKU_BROWSER==='1')await (await import('./search-option-sku-browser')).runSkuBrowser(base,{listing:listing.id,option:selected.id,duplicate:duplicate.id,code:blueCode,ambiguous:same})
 assert.equal(await db.cartItems.count(),0);assert.equal(await db.orders.count(),0)
} finally{await db.$disconnect()}
