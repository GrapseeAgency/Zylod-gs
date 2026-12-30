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
 const stock='/api/stock-alerts',same=()=>buyer(stock,{productId:id}),read=async w=>(await buyer(stock+'/'+w.id)).d
 const two=await Promise.all([same(),same()])
 const owned=await db.stockAlerts.findMany({where:{userId:u.id,productId:id,status:'active'}})
 if(process.env.QA_STOCK_CREATE_BASELINE==='1'){
   console.log('Unchanged concurrent enrollment observations:',two.map(r=>r.s),owned.length)
   // Preserve the existing old SetNull shape, without modifying any real seller product.
   for(const watch of owned)await buyer(stock+'/'+watch.id,undefined,'DELETE')
   await db.stockAlerts.create({data:{userId:u.id,productId:id,productName:data.name,variantId:null,variantLabel:'Original removed option',status:'active'}})
   const blocked=await same()
   check('old removed-option watch wrongly rejects a distinct new full listing watch as already active',blocked.s===409&&blocked.j.code==='watch_already_active')
 }else{
   check('two concurrent creates leave one exact stored watch and one unambiguous conflict',two.map(r=>r.s).sort().join(',')==='201,409'&&two.find(r=>r.s===409).j.code==='watch_already_active'&&owned.length===1)
   assert.equal((await read(owned[0])).notificationEvidence,'none')
   const activeNotices=await db.notifications.count({where:{userId:u.id,relatedEntityId:id,title:{startsWith:'Restock Watch Activated:'}}})
   check('winning create sends one activation record',activeNotices===1)
   await db.products.update({where:{id},data:{stockQuantity:2.5}})
   const sweep=await buyer('/api/notifications/evaluate-alerts',{});assert.equal(sweep.s,200,JSON.stringify(sweep.j))
   const detail=await read(owned[0]),list=(await buyer(stock)).d.find(x=>x.id===owned[0].id)
   const notice=await db.notifications.findUniqueOrThrow({where:{id:detail.restockNotificationId}})
   check('actual restock notice tied to exact watch, not activation notice or historical timestamp',detail.notificationEvidence==='recorded'&&list.notificationEvidence==='recorded'&&notice.title.startsWith('Restocked:')&&detail.restockNotificationId===list.restockNotificationId&&notice.createdAt.getTime()===Date.parse(detail.lastNotifiedAt))
   const old=await db.stockAlerts.create({data:{userId:u.id,productId:id,productName:data.name,status:'notified',lastNotifiedAt:new Date()}})
   check('historical notified row does not inherit a new notice on same item', (await read(old)).notificationEvidence==='unknown'&&(await read(old)).restockNotificationId===null)
   // A historical deleted-variant watch has variantId null and retained variantLabel. It is not a full listing watch.
   await db.products.update({where:{id},data:{stockQuantity:0}})
   await db.stockAlerts.create({data:{userId:u.id,productId:id,productName:data.name,variantId:null,variantLabel:'Original removed option',status:'active'}})
   const actualBase=await same()
   check('an older vanished variant watch cannot block an explicit new listing watch',actualBase.s===201&&actualBase.d.variantLabel===null)
   check('no orders or payments were created',await db.orders.count()===0&&await db.payments.count()===0)
 }
 console.log('Stock enrollment checks',checks.length,'passed')
}catch(e){console.error(e);process.exitCode=1}finally{await db.$disconnect()}
