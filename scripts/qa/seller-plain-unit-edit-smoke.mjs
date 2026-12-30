// Seller catalog edits with equivalent plain unit representations; isolated DB, no providers.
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
const admin=session(),seller=session(),buyer=session()
async function register(role,ss,label){const email=role+'-'+label+'-'+tag+'@example.invalid';const r=await ss('/api/auth/register',{email,password:pw,authProvider:'email',userType:role,fullName:'Disposable '+label,businessName:'Disposable QA',...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})});assert.equal(r.s,201,JSON.stringify(r.j));assert.equal((await ss('/api/auth/login',{email,password:pw})).s,200);return email}
async function waitFor(predicate){for(let i=0;i<120;i++){const r=await predicate();if(r)return r;await new Promise(resolve=>setTimeout(resolve,100))}return null}
try{
 await register('admin',admin,'admin'); await register('supplier',seller,'seller'); const email=await register('buyer',buyer,'buyer')
 const u=await db.users.findUniqueOrThrow({where:{email}})
 const cat=await admin('/api/admin/categories',{name:'QA watch '+tag,isActive:true}); assert.equal(cat.s,201)
 const data={name:'Fixture '+tag,sku:'P-'+tag,description:'Synthetic watch fixture',categoryId:cat.d.id,unit:'pcs',bundleSize:1,moq:1,basePrice:120,stockQuantity:4.25,priceTiers:[],images:[],videos:[],variants:[]}
 const pp=await seller('/api/supplier/products',data);assert.equal(pp.s,201,JSON.stringify(pp.j)); const id=pp.d.id
 assert.equal((await admin('/api/admin/products',{productId:id,action:'approve',reason:'Disposable QA'},'PATCH')).s,200)
 const current=async()=> (await seller('/api/supplier/products/'+id)).d
 const put=async(bundleSize,changes={})=>{const before=await current();return seller('/api/supplier/products/'+id,{...data,expectedUpdatedAt:before.updatedAt,expectedInventoryRevision:before.inventoryRevision,bundleSize,...changes},'PATCH')}
 const initial=await current();assert.equal(initial.bundleSize,1)
 const loc=await seller('/api/supplier/warehouses',{name:'Fixture count',addressLine1:'Disposable only',city:'Dhaka',district:'Dhaka'});assert.equal(loc.s,201)
 const inventory=async()=>(await seller('/api/supplier/warehouse-stock')).d
 const uncounted=await inventory(),sku=uncounted.items.find(i=>i.productId===id)
 const declared=await seller('/api/supplier/warehouse-stock',{reason:'Fixture counted goods',updates:[{productId:id,variantId:null,inventoryRevision:sku.inventoryRevision,allocationRevision:sku.allocationRevision,locationScope:uncounted.locationScope,locations:[{warehouseId:loc.d.id,quantity:3.25}],unallocatedQuantity:1}]},'PATCH')
 assert.equal(declared.s,200,JSON.stringify(declared.j))
 const applied=await put(null,{name:'Updated plain unit '+tag})
 if(process.env.QA_PLAIN_EDIT_BASELINE==='1'){
  check('prior edit calls plain-to-plain representation change a prohibited repack on real stock',applied.s===409&&applied.j.code==='PRODUCT_PACK_IN_USE'&&(await current()).name===data.name)
 }else{
  check('stocked listing accepts real ordinary edit when plain one becomes plain null',applied.s===200&&applied.d.name==='Updated plain unit '+tag&&applied.d.bundleSize===null)
  check('no inventory movement or spurious revision for equivalent representations',applied.d.stockQuantity===4.25&&applied.d.inventoryRevision===initial.inventoryRevision)
  const back=await put(1,{name:'Plain one again '+tag});check('reverse null-to-one edit remains comparable',back.s===200&&back.d.inventoryRevision===initial.inventoryRevision&&back.d.stockQuantity===4.25)
  const truePack=await put(2),different=await put(null,{unit:'kg'}),still=await current()
  check('a genuinely different pack or base unit stays refused on stocked goods',truePack.s===409&&truePack.j.code==='PRODUCT_PACK_IN_USE'&&different.s===409&&different.j.code==='PRODUCT_PACK_IN_USE'&&still.bundleSize===1&&still.unit==='pcs'&&still.stockQuantity===4.25)
  const stale=await seller('/api/supplier/products/'+id,{...data,bundleSize:null,name:'Old unreconciled edit',expectedInventoryRevision:initial.inventoryRevision,expectedUpdatedAt:initial.updatedAt},'PATCH')
  check('a stale independent listing edit remains refused even for equivalent pack representations',stale.s===409&&stale.j.code==='PRODUCT_EDIT_STALE'&&(await current()).name===back.d.name)
  const latest=(await inventory()).items.find(i=>i.productId===id)
  check('real recorded warehouse count remains current, not stale, after representation-only edits',latest.status==='current'&&latest.inventoryRevision===initial.inventoryRevision&&latest.allocationRevision===1&&latest.currentUnallocatedQuantity===1&&latest.locations.find(l=>l.warehouseId===loc.d.id).currentQuantity===3.25)
  check('no orders, payments, or extra count rows created by seller metadata edit',await db.orders.count()===0&&await db.payments.count()===0&&await db.warehouseSkuStocks.count({where:{productId:id}})===1)
 }
 console.log('Plain unit edit checks',checks.length,'passed')
}catch(e){console.error(e);process.exitCode=1}finally{await db.$disconnect()}
