// New live captures must never turn unresolved recorded packs into ordinary units. Synthetic QA only.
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
function session(origin=base.origin){let token='';return async(path,body,method=body===undefined?'GET':'POST',extra={})=>{const r=await fetch(origin+path,{method,headers:{...extra,...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(95000)});const j=await r.json().catch(()=>({}));if(typeof j.token==='string')token=j.token;return {s:r.status,j,d:j.data??j}}}
const admin=session(),seller=session(),buyer=session(),guest=session()
async function register(role,ss,suffix){const email=role+'-'+suffix+'-'+tag+'@example.invalid';const r=await ss('/api/auth/register',{email,password:pw,authProvider:'email',userType:role,fullName:'Disposable '+suffix,businessName:'Disposable QA',...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})});assert.equal(r.s,201,JSON.stringify(r.j));assert.equal((await ss('/api/auth/login',{email,password:pw})).s,200)}
const getProduct=async id=>(await guest(`/api/products/${id}`)).d
try{
 for(const [r,ss,label] of [['admin',admin,'admin'],['supplier',seller,'seller'],['buyer',buyer,'buyer']])await register(r,ss,label)
 const category=await admin('/api/admin/categories',{name:'RFQ SKU fixture '+tag,isActive:true});assert.equal(category.s,201)
 async function listing(ss,label,variants,extra={}){const r=await ss('/api/supplier/products',{name:'QA '+label+' '+tag,description:'Local synthetic catalog SKU',sku:'QA-'+label+'-'+tag,categoryId:category.d.id,unit:'box',moq:5,basePrice:100,stockQuantity:variants.length?variants.reduce((n,v)=>n+v.stockQuantity,0):20,priceTiers:[],images:[],videos:[],variants,...extra});assert.equal(r.s,201,JSON.stringify(r.j));const ap=await admin('/api/admin/products',{productId:r.d.id,action:'approve',reason:'Local QA'},'PATCH');assert.equal(ap.s,200,JSON.stringify(ap.j));return getProduct(r.d.id)}


 const listed=await listing(seller,'reviewed pack',[],{unit:'kg',bundleSize:2.5})
 const other=await listing(seller,'plain reference',[],{unit:'kg'})
 const productId=listed.id
 const writePack=bundleSize=>db.products.update({where:{id:productId},data:{bundleSize}})
 const oldKey='sample-original-'+tag, priorBody={productId,quantity:2}
 const prior=await buyer('/api/samples',priorBody,'POST',{'Idempotency-Key':oldKey})
 check('a real fractional listing pack greater than one is preserved as its actual bundle',prior.s===201&&prior.d.requestedItem.bundleSize===2.5&&prior.d.requestedItem.baseUnit==='kg'&&prior.d.requestedItem.unit==='bundle')
 assert.equal((await buyer('/api/samples/'+prior.d.sampleId,{action:'cancel'},'PATCH')).s,200)
 const archive=await db.sampleOrders.findUniqueOrThrow({where:{id:prior.d.sampleId}})
 await writePack(0.5)
 const sc=await db.sampleOrders.count(),rc=await db.rfqRequests.count(),qc=await db.sellerCustomerQueries.count()
 const sample=await buyer('/api/samples',{productId,quantity:2})
 const rfqBody={title:'Recorded pack enquiry',description:'Disposable original pack comparison fixture',quantity:2,productId,unit:'kg'}
 const rfq=await buyer('/api/rfq',rfqBody)
 const basket=await buyer('/api/rfq',{title:'Two exact products',description:'Disposable sourcing basket',basketLines:[{productId,quantity:2,unit:'kg'},{productId:other.id,quantity:2,unit:'kg'}]})
 const question=await buyer('/api/queries',{productId,queryType:'pre_order',subject:'Package clarification',message:'Is the pictured package still the one on offer?'})
 if(process.env.QA_PACK_BASELINE==='1'){
  check('baseline records previously unresolved 0.5 pack as ordinary kg across new filing entry points',sample.s===201&&sample.d.requestedItem.bundleSize===null&&rfq.s===201&&JSON.parse(rfq.d.requestedSkuSnapshot).bundleSize===null&&basket.s===201&&question.s===201,[sample.s,rfq.s,basket.s,question.s])
 }else{
  check('new sample cannot record an unresolved pack as two ordinary kilograms',sample.s===409&&await db.sampleOrders.count()===sc)
  check('new linked RFQ and whole-basket request reject unknown purchasing unit without creating a partial request',rfq.s===400&&[400,409].includes(basket.s)&&await db.rfqRequests.count()===rc,[rfq.s,basket.s])
  check('private product-linked filing cannot record a fictitious original unit',question.s===409&&await db.sellerCustomerQueries.count()===qc)
  const replay=await buyer('/api/samples',priorBody,'POST',{'Idempotency-Key':oldKey})
  const after=await db.sampleOrders.findUniqueOrThrow({where:{id:prior.d.sampleId}})
  check('earlier exact receipt still resolves to originally reviewed 2.5 kg bundle despite unusable current pack',replay.s===200&&replay.j.replayed===true&&replay.d.requestedItem.bundleSize===2.5&&archive.requestedItemSnapshot===after.requestedItemSnapshot)
  for(const n of [1,null]){
   await writePack(n)
   const v=await buyer('/api/rfq',{...rfqBody,title:'Actual plain unit '+String(n)})
   check('ordinary linked filing remains available for recorded pack '+String(n),v.s===201&&JSON.parse(v.d.requestedSkuSnapshot).bundleSize===null&&JSON.parse(v.d.requestedSkuSnapshot).unit==='kg')
  }
  check('record corrections do not create orders, payments, or inventory movements',await db.orders.count()===0&&await db.payments.count()===0&&(await db.products.findUniqueOrThrow({where:{id:productId}})).stockQuantity===20)
 }
 console.log('Procurement purchase-basis checks',checks.length,'passed')
}catch(error){console.error(error);process.exitCode=1}finally{await db.$disconnect()}
