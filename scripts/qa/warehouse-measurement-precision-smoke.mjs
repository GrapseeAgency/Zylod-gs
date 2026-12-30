// Exact warehouse location and unallocated measurements; isolated DB, no providers.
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
 const body={reason:'Fixture measured shelf quantity',updates:[{productId:id,variantId:null,inventoryRevision:sku.inventoryRevision,allocationRevision:null,locationScope:uncounted.locationScope,locations:[{warehouseId:loc.d.id,quantity:3.25}],unallocatedQuantity:1}]}
 const save=async b=>seller('/api/supplier/warehouse-stock',b,'PATCH')
 const text=JSON.stringify(body),details=()=>db.warehouseSkuStocks.findFirst({where:{productId:id},include:{locations:true}})
 const bad=await save(text.replace('"quantity":3.25','"quantity":3.2500004'))
 if(process.env.QA_RAW_COUNT_BASELINE==='1'){
   const row=await details();check('prior handler accepts and rounds measured location quantity despite extra nonzero decimal',bad.s===200&&row.locations[0].quantity===3.25&&row.allocationRevision===1)
 }else{
  check('near-grid explicit measurement rejected rather than stored as rounded count',bad.s===400&&!(await details()))
  const cut=await save(text.replace('"unallocatedQuantity":1','"unallocatedQuantity":1.00000000000000001'))
  const under=await save(text.replace('"quantity":3.25','"quantity":4.25').replace('"unallocatedQuantity":1','"unallocatedQuantity":1e-400'))
  check('beyond-number precision and nonzero underflow rejected before any declaration',cut.s===400&&under.s===400&&!(await details()))
  const mismatch=await save({...body,updates:[{...body.updates[0],unallocatedQuantity:'1.01'}]})
  check('correct precision does not bypass exact aggregate conservation',mismatch.s===409&&mismatch.j.code==='COUNT_MISMATCH'&&!(await details()))
  const batch=await save(JSON.stringify({...body,updates:[body.updates[0],{...body.updates[0],productId:'not-processed',unallocatedQuantity:2}]}).replace('"unallocatedQuantity":2','"unallocatedQuantity":2.00000000000000001'))
  check('second invalid raw declaration aborts the entire batch without writing first',batch.s===400&&!(await details()))
  const good=await save(text.replace('"quantity":3.25','"quantity":3.250000').replace('"unallocatedQuantity":1','"unallocatedQuantity":1e0'))
  const row=await details();check('exact decimal and exponent accepted without changing aggregate',good.s===200&&row.locations[0].quantity===3.25&&row.unallocatedQuantity===1&&row.allocationRevision===1)
  const prior=row.reconciledAt.getTime()
  const base2={...body,updates:[{...body.updates[0],allocationRevision:1}]}
  const afterBad=await save(JSON.stringify(base2).replace('"quantity":3.25','"quantity":3.25000000000000001'))
  const same=await details();check('invalid subsequent count does not move revision, timestamp or original recorded rows',afterBad.s===400&&same.reconciledAt.getTime()===prior&&same.allocationRevision===1&&same.locations[0].id===row.locations[0].id)
  const zm=await save({...body,updates:[{...base2.updates[0],locations:[{warehouseId:loc.d.id,quantity:'০.০০'}],unallocatedQuantity:'৪.২৫'}]});const final=await details()
  const view=(await inventory()).items.find(s=>s.productId===id)
  check('explicit Bengali zero and fractional unallocated unit accepted on same conservation rules',zm.s===200&&final.locations.length===0&&view.locations[0].currentQuantity===0&&final.unallocatedQuantity===4.25&&final.allocationRevision===2)
  const old=await db.warehouseSkuStocks.update({where:{id:final.id},data:{unallocatedQuantity:4.2500004}})
  const legacy=(await inventory()).items.find(s=>s.productId===id)
  check('old off-grid declaration is not retroactively rounded or certified as current',legacy.status==='needs_reconciliation'&&legacy.currentUnallocatedQuantity===null&&legacy.lastRecordedUnallocated===4.2500004&&(await details()).reconciledAt.getTime()===old.reconciledAt.getTime())
 }
 console.log('Raw warehouse measurement checks',checks.length,'passed')
}catch(e){console.error(e);process.exitCode=1}finally{await db.$disconnect()}
