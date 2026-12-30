// Ordinary sample selection/receipt checks, disposable loopback only.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
const base=new URL(process.env.QA_BASE??'http://127.0.0.1:3147')
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||base.protocol!=='http:'||!['127.0.0.1','localhost'].includes(base.hostname)||base.pathname!=='/'||base.username||base.password||base.search||base.hash||!process.env.ADMIN_BOOTSTRAP_SECRET)throw Error('Fresh disposable fixture, explicit administrator provisioning and loopback API required')
const { PrismaClient }=await import('@prisma/client')
const { realpathSync }=await import('node:fs')
const file=(process.env.DATABASE_URL??'').slice(5)
const root=process.env.GITHUB_ACTIONS==='true' && process.env.RUNNER_TEMP?realpathSync(process.env.RUNNER_TEMP):'/tmp'
if(!file.startsWith(root+'/') || process.env.DATABASE_URL!=='file:'+realpathSync(file))throw Error('An isolated disposable SQLite database is required')
const db=new PrismaClient()
const pw='Local!Qa9-'+randomUUID(),tag=randomUUID(),checks=[]
function check(name,cond,detail=''){checks.push({name,ok:!!cond});console.log(`${cond?'PASS':'FAIL'} ${name} ${typeof detail==='string'?detail:JSON.stringify(detail)}`);assert(cond,name)}
function session(origin=base.origin){let token='';return async(path,body,method=body===undefined?'GET':'POST',extra={})=>{const r=await fetch(origin+path,{method,headers:{...extra,...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:typeof body==='string'?body:JSON.stringify(body),signal:AbortSignal.timeout(95000)});const j=await r.json().catch(()=>({}));if(typeof j.token==='string')token=j.token;return {s:r.status,j,d:j.data??j}}}
const admin=session(),seller=session(),buyer=session(),guest=session()
async function register(role,ss,suffix){const email=role+'-'+suffix+'-'+tag+'@example.invalid';const r=await ss('/api/auth/register',{email,password:pw,authProvider:'email',userType:role,fullName:'Disposable '+suffix,businessName:'Disposable QA',...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})});assert.equal(r.s,201,JSON.stringify(r.j));assert.equal((await ss('/api/auth/login',{email,password:pw})).s,200)}
const getProduct=async id=>(await guest(`/api/products/${id}`)).d
try{
 for(const [r,ss,label] of [['admin',admin,'admin'],['supplier',seller,'seller'],['buyer',buyer,'buyer']])await register(r,ss,label)
 const category=await admin('/api/admin/categories',{name:'RFQ SKU fixture '+tag,isActive:true});assert.equal(category.s,201)
 async function listing(ss,label,variants,extra={}){const r=await ss('/api/supplier/products',{name:'QA '+label+' '+tag,description:'Local synthetic catalog SKU',sku:'QA-'+label+'-'+tag,categoryId:category.d.id,unit:'box',moq:5,basePrice:100,stockQuantity:variants.length?variants.reduce((n,v)=>n+v.stockQuantity,0):20,priceTiers:[],images:[],videos:[],variants,...extra});assert.equal(r.s,201,JSON.stringify(r.j));const ap=await admin('/api/admin/products',{productId:r.d.id,action:'approve',reason:'Local QA'},'PATCH');assert.equal(ap.s,200,JSON.stringify(ap.j));return getProduct(r.d.id)}


 const listed=await listing(seller,'selected finish',[{variantName:'Finish',variantValue:'Polished',sku:'F-P',stockQuantity:10},{variantName:'Finish',variantValue:'Raw',sku:'F-R',stockQuantity:10}],{unit:'kg',bundleSize:2.5})
 const productId=listed.id,p=await db.products.findUniqueOrThrow({where:{id:productId},include:{variants:true}}),v=p.variants.find(v=>v.variantValue==='Polished')
 const expectedItem={productId,productName:p.name,productSku:p.sku,supplierId:p.supplierId,variantId:v.id,variantName:v.variantName,variantValue:v.variantValue,variantSku:v.sku,baseUnit:'kg',unit:'bundle',bundleSize:2.5,selection:'variant'}
 const body={productId,quantity:2,variantId:v.id,expectedItem},legacy={productId,quantity:2},key='review-sample-'+tag
 const req=(body,key)=>buyer('/api/samples',body,'POST',key?{'Idempotency-Key':key}:{})
 const counts=()=>Promise.all([db.sampleOrders.count(),db.auditLogs.count({where:{action:'sample_requested'}}),db.notifications.count()])
 const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
 if(process.env.QA_SAMPLE_BASELINE==='1'){
  await db.products.update({where:{id:productId},data:{name:'After review',bundleSize:25}})
  const old=await req({productId,quantity:2,variantId:v.id},key)
  check('unguarded original endpoint records currently changed commercial terms although the shopper reviewed prior SKU/pack',old.s===201&&old.d.requestedItem.bundleSize===25&&old.d.requestedItem.productName==='After review')
 }else if(process.env.QA_SAMPLE_RECOVERY==='1'){
  const noKey=await req({...legacy,recoverOnly:true}),before=await counts(),none=await req({...legacy,recoverOnly:true},key)
  check('legacy recovery requires an original key and does not create a sample, audit or notice with no receipt',noKey.s===400&&none.s===409&&none.j.code==='sample_receipt_not_found'&&eq(before,await counts()))
  const actual=await req(legacy,key);assert.equal(actual.s,201,JSON.stringify(actual.j));await db.products.update({where:{id:productId},data:{isActive:false}})
  const again=await req({...legacy,recoverOnly:true},key),wrong=await req({...legacy,quantity:3,recoverOnly:true},key)
  check('old keyed body recovers the exact filing after withdrawal while a changed payload cannot',again.s===200&&again.j.replayed&&again.d.sampleId===actual.d.sampleId&&wrong.s===409)
  await db.products.update({where:{id:productId},data:{isActive:true}})
  assert.equal((await buyer('/api/samples/'+actual.d.sampleId,{action:'cancel'},'PATCH')).s,200)
  const listed={...expectedItem,selection:'listing_with_options'};for(const k of ['variantId','variantName','variantValue','variantSku'])delete listed[k]
  const chosen=await req({...legacy,expectedItem:listed},'listing-review-'+tag)
  check('omitted nullable option fields mean explicitly unselected seller-coordinated listing, not a wildcard or inferred variant',chosen.s===201&&chosen.d.requestedItem.selection==='listing_with_options'&&chosen.d.requestedItem.variantId===null)
 }else{
  const before=await counts()
  const oldName=await req({...body,expectedItem:{...expectedItem,productName:'Old reviewed listing'}},key)
  check('stale reviewed listing cannot create a sample, filing audit, or supplier notice',oldName.s===409&&oldName.j.code==='sample_item_changed'&&eq(before,await counts()))
  const oldSku=await req({...body,expectedItem:{...expectedItem,variantSku:'Earlier SKU'}},key)
  const oldPack=await req({...body,expectedItem:{...expectedItem,bundleSize:25}},key)
  check('same product and variant identifiers do not permit substitution of a different original SKU or pack',oldSku.s===409&&oldPack.s===409&&eq(before,await counts()))
  const precise=await req(JSON.stringify(body).replace('"bundleSize":2.5','"bundleSize":2.50000000000000001'),key)
  check('raw excess pack digits are not silently rounded into agreement',precise.s===400&&eq(before,await counts()))
  const invalid=await req({...body,expectedItem:{selection:'variant'}},key)
  check('incomplete expected identity is not a wildcard',invalid.s===400&&eq(before,await counts()))
  const actual=await req(body,key);assert.equal(actual.s,201,JSON.stringify(actual.j))
  check('reviewed sample records exact 2.5 kg bundle and selected original SKU',actual.d.requestedItem.variantSku==='F-P'&&actual.d.requestedItem.bundleSize===2.5&&actual.d.requestedItem.selection==='variant'&&actual.j.filingReceipt.id===actual.d.sampleId)
  await db.productVariants.update({where:{id:v.id},data:{variantValue:'New finish'}})
  const again=await req(body,key),conflict=await req({...body,expectedItem:{...expectedItem,variantValue:'New finish'}},key)
  check('same key replays historical request before comparing current listing, changed reviewed body conflicts',again.s===200&&again.j.replayed&&again.d.requestedItem.variantValue==='Polished'&&conflict.s===409)
  const plain={...expectedItem,selection:'listing',variantId:null,variantName:null,variantValue:null,variantSku:null}
  const listingOnly=await req({...legacy,expectedItem:plain},'option-added-'+tag)
  check('a listing review without options cannot silently hide currently available options',listingOnly.s===409&&listingOnly.j.code==='sample_item_changed')
  check('sample coordination neither consumes ordinary stock nor creates an order or payment',await db.orders.count()===0&&await db.payments.count()===0&&(await db.products.findUniqueOrThrow({where:{id:productId}})).stockQuantity===20)
 }
 console.log('Sample reviewed-item checks',checks.length,'passed')
}catch(e){console.error(e);process.exitCode=1}finally{await db.$disconnect()}
