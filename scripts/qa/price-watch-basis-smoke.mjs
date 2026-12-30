// Actual purchase-basis price watch HTTP acceptance; isolated DB, no providers.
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
 const data={name:'Fixture '+tag,sku:'P-'+tag,description:'Synthetic watch fixture',categoryId:cat.d.id,unit:'pcs',bundleSize:12,moq:1,basePrice:120,stockQuantity:0,priceTiers:[],images:[],videos:[],variants:[]}
 const pp=await seller('/api/supplier/products',data);assert.equal(pp.s,201,JSON.stringify(pp.j)); const id=pp.d.id
 assert.equal((await admin('/api/admin/products',{productId:id,action:'approve',reason:'Disposable QA'},'PATCH')).s,200)
 const price='/api/price-alerts', stock='/api/stock-alerts'
 const target=(v)=>buyer(price,{productId:id,targetPrice:v})
 const again=await buyer(price,{productId:id,targetPrice:100});assert.equal(again.s,201,JSON.stringify(again.j));const wid=again.d.id
 const read=async()=>(await buyer(price+'/'+wid)).d
 const notices=()=>db.notifications.count({where:{userId:u.id,relatedEntityId:id,title:{startsWith:'Price target met:'}}})
 const sweep=()=>buyer('/api/notifications/evaluate-alerts',{})
 const reprice=async(basePrice,bundleSize,unit='pcs')=>{
   const was=(await seller('/api/supplier/products/'+id)).d
   const r=await seller('/api/supplier/products/'+id,{...data,basePrice,unit,bundleSize,expectedUpdatedAt:was.updatedAt,expectedInventoryRevision:was.inventoryRevision},'PATCH')
   assert.equal(r.s,200,JSON.stringify(r.j))
 }
 await reprice(20,1);await sweep()
 if(process.env.QA_PRICE_BASIS_BASELINE==='1'){
  const stale=await read();check('prior repack falsely triggers target and archives wrong current purchase unit',stale.status==='triggered'&&stale.triggerPrice===20&&stale.unit==='bundle'&&stale.bundleSize===1&&await notices()===1)
 }else{
 const changed=await read();const original={unit:'bundle',baseUnit:'pcs',bundleSize:12},now={unit:'pcs',baseUnit:'pcs',bundleSize:null}
 check('repacked unit cannot trigger a differently denominated threshold; both bases distinguishable',changed.status==='active'&&changed.comparisonEvidence==='changed_basis'&&JSON.stringify(changed.targetBasis)===JSON.stringify(original)&&JSON.stringify(changed.currentBasis)===JSON.stringify(now)&&changed.triggerEvidence==='none'&&await notices()===0)
 const edit=await buyer(price+'/'+wid,{targetPrice:19},'PATCH')
 check('editing numeric threshold cannot silently change purchase basis',edit.s===409&&edit.j.code==='price_watch_basis_changed'&&(await read()).targetPrice===100)
 const otherData={...data,name:'Single-unit '+tag,sku:'plain-'+tag,bundleSize:1,basePrice:21}
 const other=await seller('/api/supplier/products',otherData);assert.equal(other.s,201);assert.equal((await admin('/api/admin/products',{productId:other.d.id,action:'approve',reason:'Disposable QA'},'PATCH')).s,200)
 const sw=await buyer(stock,{productId:other.d.id}),ss=(await buyer(stock+'/'+sw.d.id)).d
 const search=await buyer('/api/search/price-alerts',{query:otherData.name,targetPrice:30});assert.equal(search.s,200,JSON.stringify(search.j))
 const options=(await buyer('/api/search/price-alerts')).d.find(w=>w.id===search.d.id)
 check('bundleSize=1 is a plain unit across product, stock and saved-search watch projections',changed.unit==='pcs'&&changed.bundleSize===null&&ss.unit==='pcs'&&ss.bundleSize===null&&options.bestListing.unit==='pcs'&&options.bestListing.bundleSize===null)
 await buyer(price+'/'+wid,undefined,'DELETE')
 const malformed=await buyer(price,'{"productId":"'+id+'","targetPrice":19,"expectedBasis":{"unit":"bundle","baseUnit":"pcs","bundleSize":12.00000000000000001}}');check('original precise pack digits cannot silently become a different reviewed pack',malformed.s===400)
 const stale=await buyer(price,{productId:id,targetPrice:19,expectedBasis:original})
 check('new enrollment refuses stale reviewed terms',stale.s===409&&stale.j.code==='price_watch_basis_changed')
 const fresh=await buyer(price,{productId:id,targetPrice:19,expectedBasis:now});assert.equal(fresh.s,201,JSON.stringify(fresh.j))
 const staleEdit=await buyer(price+'/'+fresh.d.id,{targetPrice:17,expectedBasis:original},'PATCH')
 const exactEdit=await buyer(price+'/'+fresh.d.id,{targetPrice:19.25,expectedBasis:now},'PATCH')
 check('editing like-for-like requires supplied reviewed basis to match before mutation',staleEdit.s===409&&exactEdit.s===200&&exactEdit.d.targetPrice===19.25)
 await reprice(18.75,null);await sweep()
 const recorded=(await buyer(price+'/'+fresh.d.id)).d
 check('equivalent one/null plain-unit representations allow an actual recorded threshold',recorded.triggerEvidence==='recorded'&&recorded.comparisonEvidence==='same_basis'&&recorded.triggerPrice===18.75&&await notices()===1)
 const snapshot=await db.priceAlerts.findUniqueOrThrow({where:{id:fresh.d.id}})
 // A pre-snapshot active row is intentionally not assigned today's unit.
 const legacy=await db.priceAlerts.create({data:{userId:u.id,productId:id,productName:'Legacy',currentPrice:19,targetPrice:25}})
 await sweep();const old=(await buyer(price+'/'+legacy.id)).d
 check('unproven original unit never fires or changes old amount',old.comparisonEvidence==='unknown'&&old.targetBasis===null&&old.status==='active'&&old.targetPrice===25&&await notices()===1)
 await reprice(10,8,'kg');await sweep()
 const historical=(await buyer(price+'/'+fresh.d.id)).d
 check('subsequent repack cannot rewrite recorded price, receipt or its original units',historical.comparisonEvidence==='changed_basis'&&historical.triggerPrice===snapshot.currentPrice&&historical.triggerNotificationId===snapshot.triggerNotificationId&&historical.targetBasis.unit==='pcs'&&historical.currentBasis.baseUnit==='kg'&&historical.currentBasis.bundleSize===8)
 }
 console.log('Purchase basis watch checks',checks.length,'passed')
}catch(e){console.error(e);process.exitCode=1}finally{await db.$disconnect()}
