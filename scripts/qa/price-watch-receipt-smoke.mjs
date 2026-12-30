// Real price and stock watch HTTP acceptance; isolated DB, no providers.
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
 const bad=await buyer(price,'{"productId":"'+id+'","targetPrice":100.23000000000000001}')
 check('POST retains original token and refuses meaningful sub-paisa amount',bad.s===400&&await db.priceAlerts.count({where:{productId:id}})===0)
 const sw=await buyer(stock,{productId:id});assert.equal(sw.s,201);const swId=sw.d.id
 const sl=(await buyer(stock)).d.find(x=>x.id===swId),sd=(await buyer(stock+'/'+swId)).d
 check('current bundle unit, pieces and BDT on both watch projections',[sl,sd].every(x=>x.stockEvidence==='listing'&&x.unit==='bundle'&&x.baseUnit==='pcs'&&x.bundleSize===12&&x.currency==='BDT'))
 check('same active watch has explicit conflict reason',(await buyer(stock,{productId:id})).j.code==='watch_already_active')
 const pair=await Promise.all([target('১০০.২৫'),target('১০০.২৫')]);check('duplicate concurrent create leaves one active threshold',pair.map(r=>r.s).sort().join(',')==='201,409');const wid=pair.find(r=>r.s===201).d.id
 const detail=async()=> (await buyer(price+'/'+wid)).d
 const stored=()=>db.priceAlerts.findUniqueOrThrow({where:{id:wid}})
 const noticeCount=()=>db.notifications.count({where:{userId:u.id,relatedEntityId:id,title:{startsWith:'Price target met:'}}})
 const invalid=await buyer(price+'/'+wid,'{"targetPrice":99.00000000000000001}','PATCH')
 check('exact Bengali amount accepted, meaningful third place PATCH refused without mutation',invalid.s===400&&(await stored()).targetPrice===100.25)
 const pref=async enabled=>assert.equal((await buyer('/api/notifications/preferences',{pushPriceDrops:enabled,emailPriceDrops:enabled},'PATCH')).s,200)
 const sweep=()=>buyer('/api/notifications/evaluate-alerts',{})
 await pref(false)
 const original=(await seller('/api/supplier/products/'+id)).d
 const edit=await seller('/api/supplier/products/'+id,{...data,expectedInventoryRevision:original.inventoryRevision,expectedUpdatedAt:original.updatedAt,basePrice:91.25},'PATCH');assert.equal(edit.s,200,JSON.stringify(edit.j))
 const suppressed=await sweep();assert.equal(suppressed.s,200);const none=await detail()
 check('seller drop and explicit sweep with existing preferences off do not consume watch',none.status==='active'&&none.triggerEvidence==='none'&&none.triggerPrice===null&&(await noticeCount())===0&&suppressed.j.summary.priceAlertsTriggered===0)
 await pref(true); const runs=await Promise.all([sweep(),sweep()]);assert(runs.every(r=>r.s===200),JSON.stringify(runs))
 const row=await stored(),published=await detail(), notice=await db.notifications.findUniqueOrThrow({where:{id:row.triggerNotificationId}}), list=(await buyer(price)).d.find(x=>x.id===wid)
 check('two sweeps preserve one exact receipt and one threshold price',runs.reduce((n,r)=>n+r.j.summary.priceAlertsTriggered,0)===1&&await noticeCount()===1&&[list,published].every(r=>r.triggerEvidence==='recorded'&&r.triggerPrice===91.25&&r.triggerNotificationId===notice.id)&&notice.createdAt.getTime()===row.lastNotifiedAt.getTime())
 check('cannot revise a consumed threshold',(await buyer(price+'/'+wid,{targetPrice:39},'PATCH')).s===409&&(await stored()).targetPrice===100.25)
 // Change only the disposable listing; historical trigger observation remains at 91.25.
 await db.products.update({where:{id},data:{basePrice:110,stockQuantity:5}})
 const after=await detail();check('true current price and immutable receipt have distinct values',after.currentPriceEvidence==='listing'&&after.currentPrice===110&&after.triggerPrice===91.25)
 check('stock already available does not claim watch creation',(await buyer(stock,{productId:id})).j.code==='already_in_stock')
 // Historic pre-column observations (including earlier false-positive timestamps) must not gain evidence.
 // A second live watch observes a real supplier edit without an explicit sweep.
 const eventWatch=await target(106.5);assert.equal(eventWatch.s,201,JSON.stringify(eventWatch.j))
 const preEvent=(await seller('/api/supplier/products/'+id)).d
 const liveEdit=await seller('/api/supplier/products/'+id,{...data,stockQuantity:5,expectedInventoryRevision:preEvent.inventoryRevision,expectedUpdatedAt:preEvent.updatedAt,basePrice:106.25},'PATCH')
 assert.equal(liveEdit.s,200,JSON.stringify(liveEdit.j))
 const fired=await waitFor(async()=>{const w=await db.priceAlerts.findUnique({where:{id:eventWatch.d.id}});return w?.triggerNotificationId?w:null})
 check('ordinary opted-in supplier price decrease records actual in-app notice without a sweep',!!fired&&fired.currentPrice===106.25&&!!await db.notifications.findUnique({where:{id:fired.triggerNotificationId}}))
 const old=await db.priceAlerts.create({data:{userId:u.id,productId:id,productName:data.name,currentPrice:99,targetPrice:101,status:'triggered',lastNotifiedAt:new Date()}})
 const oldDetail=(await buyer(price+'/'+old.id)).d
 check('legacy trigger carries no invented receipt or trigger price',oldDetail.triggerEvidence==='unknown'&&oldDetail.triggerPrice===null&&oldDetail.triggerNotificationId===null)
 await db.products.update({where:{id},data:{isApproved:false}})
 const unavailable=await detail(),oldStock=(await buyer(stock+'/'+swId)).d
 check('withdrawn listing does not expose current stock or price as known',unavailable.currentPriceEvidence==='unknown'&&oldStock.stockEvidence==='unknown'&&!oldStock.inStock&&oldStock.currency===null)
 check('price and stock watches create no orders or payments',await db.orders.count()===0&&await db.payments.count()===0)
 console.log('Price watch tally',checks.length,'passed')
}catch(e){console.error(e);process.exitCode=1}finally{await db.$disconnect()}
