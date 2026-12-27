// Actual ordinary exact variant stock watches; disposable local in-app notifications only.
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
async function register(role,ss,label){const email=role+'-'+label+'-'+tag+'@example.invalid';const r=await ss('/api/auth/register',{email,password:pw,authProvider:'email',userType:role,fullName:'Disposable '+label,businessName:'Disposable QA',...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})});assert.equal(r.s,201,JSON.stringify(r.j));assert.equal((await ss('/api/auth/login',{email,password:pw})).s,200);return email}
async function waitFor(predicate){for(let i=0;i<120;i++){const r=await predicate();if(r)return r;await new Promise(resolve=>setTimeout(resolve,100))}return null}
try{
 await register('admin',admin,'admin');await register('supplier',seller,'seller');const buyerEmail=await register('buyer',buyer,'buyer')
 const buyerUser=await db.users.findUniqueOrThrow({where:{email:buyerEmail}})
 const category=await admin('/api/admin/categories',{name:'Stock watch fixture '+tag,isActive:true});assert.equal(category.s,201)
 const make=async(label,variants)=>{const body={name:'QA '+label+' '+tag,description:'Disposable actual restock watch catalog',sku:'QA-'+label+'-'+tag,categoryId:category.d.id,unit:'box',moq:1,basePrice:100,stockQuantity:variants.length?variants.reduce((n,v)=>n+v.stockQuantity,0):0,priceTiers:[],images:[],videos:[],variants}
 const created=await seller('/api/supplier/products',body);assert.equal(created.s,201,JSON.stringify(created.j));assert.equal((await admin('/api/admin/products',{productId:created.d.id,action:'approve',reason:'Local QA'},'PATCH')).s,200)
 const p=(await seller('/api/supplier/products/'+created.d.id)).d;return {p,body}}
 const variant=(label,n,price)=>({variantName:'Size',variantValue:label,sku:'QA-'+label+'-'+randomUUID(),stockQuantity:n,priceOverride:price})
 const makeVar=label=>make(label,[variant('Exact zero',0,125),variant('Other stock',5,150)])
 const target=p=>p.variants.find(v=>v.variantValue==='Exact zero')
 const sibling=p=>p.variants.find(v=>v.variantValue==='Other stock')
 const watch=async(p,v)=>{const r=await buyer('/api/stock-alerts',{productId:p.id,...(v?{variantId:v.id}:{})});assert.equal(r.s,201,JSON.stringify(r.j));return r.d}
 const current=id=>db.stockAlerts.findUniqueOrThrow({where:{id}})
 const notices=productId=>db.notifications.findMany({where:{userId:buyerUser.id,relatedEntityId:productId,title:{startsWith:'Restocked:'}},orderBy:{id:'asc'}})
 const list=async()=>{const r=await buyer('/api/stock-alerts?limit=50');assert.equal(r.s,200);return r.d}
 const detail=async id=>{const r=await buyer('/api/stock-alerts/'+id);assert.equal(r.s,200);return r.d}
 const sweep=(ss=buyer)=>ss('/api/notifications/evaluate-alerts',{},'POST')
 const edit=async({p,body})=>{
   const a=target(p),b=sibling(p),payload={...body,stockQuantity:p.stockQuantity,expectedInventoryRevision:p.inventoryRevision,expectedUpdatedAt:p.updatedAt,
    variants:p.variants.map(v=>({id:v.id,variantName:v.variantName,variantValue:v.variantValue,sku:v.sku,stockQuantity:v.id===a.id?1.25:v.id===b.id?3.75:v.stockQuantity,priceOverride:v.priceOverride}))}
   const r=await seller('/api/supplier/products/'+p.id,payload,'PATCH');assert.equal(r.s,200,JSON.stringify(r.j));return r.d
 }
 const first=await makeVar('actual exact variant initial'),zero=target(first.p),one=await watch(first.p,zero)
 const beforeList=(await list()).find(a=>a.id===one.id),beforeDetail=await detail(one.id)
 const sweepZero=await sweep();assert.equal(sweepZero.s,200)
 const afterZero=await current(one.id),wrongNotices=await notices(first.p.id)
 const second=await makeVar('actual stock-neutral aggregate edit'),two=await watch(second.p,target(second.p))
 const actualEdit=await edit(second);assert.equal(actualEdit.stockQuantity,5);assert.equal(target(actualEdit).id,target(second.p).id);assert.equal(target(actualEdit).stockQuantity,1.25)
 const afterEditList=(await list()).find(a=>a.id===two.id),afterEditDetail=await detail(two.id),afterEdit=await current(two.id)
 if(process.env.QA_EXPECT_OLD_STOCK_WATCH_VARIANT==='1'){
   check('prior actual valid zero-variant watch detail incorrectly claims aggregate five in stock while actual list/variant is zero',beforeList.stockQuantity===0&&beforeList.inStock===false&&beforeDetail.stockQuantity===5&&beforeDetail.inStock===true)
   check('prior ordinary actual sweep marks watched zero variant notified and emits false aggregate restock notice',afterZero.status==='notified'&&afterZero.lastNotifiedAt!==null&&wrongNotices.length===1&&sweepZero.j.summary.stockAlertsTriggered===1&&(await db.productVariants.findUnique({where:{id:zero.id}})).stockQuantity===0)
   check('prior actual seller edit restocks exact variant with unchanged aggregate; persisted watch stays active but list fabricates notified without real notice',afterEdit.status==='active'&&afterEdit.lastNotifiedAt===null&&afterEditList.status==='notified'&&afterEditList.stockQuantity===1.25&&afterEditDetail.stockQuantity===5&&(await notices(second.p.id)).length===0)
   const suppressed=await make('actual suppressed base watch',[])
   const supWatch=await watch(suppressed.p)
   assert.equal((await buyer('/api/notifications/preferences',{pushBackInStock:false,emailBackInStock:false},'PATCH')).s,200)
   const stock=await seller('/api/supplier/inventory',{updates:[{productId:suppressed.p.id,delta:1.25}]},'PATCH')
   assert.equal(stock.s,200,JSON.stringify(stock.j))
   const falseStatus=await waitFor(async()=>{const r=await current(supWatch.id);return r.status==='notified'?r:null})
   check('prior ordinary suppressed restock changes actual stored watch to notified despite both existing preference channels off and no persisted notice',!!falseStatus&&falseStatus.lastNotifiedAt!==null&&(await notices(suppressed.p.id)).length===0)
   console.log('BASELINE TALLY',checks.length,'passed')
 }else{
   check('actual exact watched variant list/detail agree zero stock, real override price and original active status despite available sibling',beforeList.stockQuantity===0&&beforeDetail.stockQuantity===0&&beforeList.inStock===false&&beforeDetail.inStock===false&&beforeList.stockEvidence==='exact_variant'&&beforeDetail.stockEvidence==='exact_variant'&&beforeDetail.currentPrice===125&&beforeList.currentPrice===125&&beforeDetail.status==='active')
   check('actual aggregate sibling stock never completes exact zero watch through the explicit evaluator',sweepZero.j.summary.stockAlertsTriggered===0&&afterZero.status==='active'&&afterZero.lastNotifiedAt===null&&wrongNotices.length===0&&(await db.productVariants.findUnique({where:{id:zero.id}})).stockQuantity===0)
   const changed=await waitFor(async()=>{const r=await current(two.id);return r.status==='notified'?r:null})
   const editedNotices=await notices(second.p.id),editList=(await list()).find(r=>r.id===two.id),editDetail=await detail(two.id)
   check('actual same-aggregate seller edit fires exact existing variant watch with one real in-app notice, exact selected stock/price, original inventory revision',!!changed&&editedNotices.length===1&&editedNotices[0].title.includes('Exact zero')&&editedNotices[0].body.includes('1.25 box')&&!editedNotices[0].body.includes('immediate')&&changed.lastNotifiedAt.getTime()===editedNotices[0].createdAt.getTime()&&editList.status==='notified'&&editDetail.status==='notified'&&editList.stockQuantity===1.25&&editDetail.stockQuantity===1.25&&editDetail.currentPrice===125&&actualEdit.inventoryRevision===second.p.inventoryRevision+1)
   let peer=buyer
   const secondary=process.env.QA_STOCK_WATCH_SECONDARY_BASE
   if(secondary){const u=new URL(secondary);assert(u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname)&&u.pathname==='/'&&u.origin!==base.origin&&!u.username&&!u.password&&!u.search&&!u.hash);peer=session(u.origin);assert.equal((await peer('/api/auth/login',{email:buyerEmail,password:pw})).s,200)}
   // The established ordinary inventory hook races two actual explicit
   // evaluator processes. The status/notice receipt exists only once.
   const increased=await seller('/api/supplier/inventory',{updates:[{variantId:zero.id,delta:2.25}]},'PATCH');assert.equal(increased.s,200,JSON.stringify(increased.j))
   const same=await Promise.all([sweep(buyer),sweep(peer)]);assert(same.every(r=>r.s===200))
   const exact=await waitFor(async()=>{const r=await current(one.id);return r.status==='notified'?r:null}),newNotices=await notices(first.p.id)
   check('actual selected variant inventory event plus independent evaluator calls create exactly one receipt/status for real 2.25 restock',!!exact&&newNotices.length===1&&newNotices[0].title.includes('Exact zero')&&newNotices[0].body.includes('2.25 box')&&exact.lastNotifiedAt.getTime()===newNotices[0].createdAt.getTime()&&(await detail(one.id)).stockQuantity===2.25&&(await db.products.findUnique({where:{id:first.p.id}})).stockQuantity===7.25)
   const suppressed=await make('actual opted out base watch',[]),supWatch=await watch(suppressed.p)
   assert.equal((await buyer('/api/notifications/preferences',{pushBackInStock:false,emailBackInStock:false},'PATCH')).s,200)
   const stock=await seller('/api/supplier/inventory',{updates:[{productId:suppressed.p.id,delta:1.25}]},'PATCH');assert.equal(stock.s,200,JSON.stringify(stock.j))
   assert.equal((await sweep()).s,200)
   // Existing stock truth is independent of notice preference. Wait for the
   // postcommit event to finish by observing a later explicit sweep result.
   const noNotice=await current(supWatch.id),activeLine=(await list()).find(r=>r.id===supWatch.id)
   check('actual both restock preferences disabled preserve active not sent status even when exact listing stock is positive',noNotice.status==='active'&&noNotice.lastNotifiedAt===null&&(await notices(suppressed.p.id)).length===0&&activeLine.status==='active'&&activeLine.inStock===true&&activeLine.stockQuantity===1.25&&activeLine.stockEvidence==='listing')
   assert.equal((await buyer('/api/notifications/preferences',{pushBackInStock:true,emailBackInStock:true},'PATCH')).s,200)
   const resumed=await Promise.all([sweep(buyer),sweep(peer)]);assert(resumed.every(r=>r.s===200))
   const sent=await current(supWatch.id),sentNotices=await notices(suppressed.p.id)
   check('actual re-enabled existing preferences allow one true product-level notice from positive listing stock, no duplicate or invented dispatch',sent.status==='notified'&&sentNotices.length===1&&sent.lastNotifiedAt.getTime()===sentNotices[0].createdAt.getTime()&&sentNotices[0].body.includes('1.25 box')&&resumed.reduce((sum,r)=>sum+r.j.summary.stockAlertsTriggered,0)===1)
   const cancelled=await make('actual cancelled base watch',[]),cancelWatch=await watch(cancelled.p)
   assert.equal((await buyer('/api/stock-alerts/'+cancelWatch.id,undefined,'DELETE')).s,200)
   assert.equal((await seller('/api/supplier/inventory',{updates:[{productId:cancelled.p.id,delta:2}]},'PATCH')).s,200)
   assert.equal((await sweep()).s,200)
   check('existing deliberate cancellation stays cancelled under actual positive stock and sweep, no notice', (await current(cancelWatch.id)).status==='cancelled'&&(await notices(cancelled.p.id)).length===0)
   // Model an authentic old-schema SetNull option deletion in the
   // disposable fixture only. Current seller product edit intentionally
   // prevents deleting an in-use SKU; do not reopen that behavior.
   const historical=await makeVar('historical missing variant watch'),oldVariant=target(historical.p),oldWatch=await watch(historical.p,oldVariant)
   await db.productVariants.delete({where:{id:oldVariant.id}})
   const oldStored=await current(oldWatch.id);assert.equal(oldStored.variantId,null);assert(oldStored.variantLabel)
   const oldLine=(await list()).find(r=>r.id===oldWatch.id),oldDetail=await detail(oldWatch.id)
   assert.equal((await sweep()).s,200)
   check('authentic SetNull historical variant watch keeps old option label and unknown evidence; numeric wire fallback is not available sibling stock',oldLine.stockEvidence==='unknown'&&oldDetail.stockEvidence==='unknown'&&oldLine.inStock===false&&oldDetail.inStock===false&&oldLine.variantLabel===oldStored.variantLabel&&(await current(oldWatch.id)).status==='active'&&(await notices(historical.p.id)).length===0)
   check('list/detail stored status and exact current stock with no purchase, payment, refund or transfer created by watch activity',await db.orders.count()===0&&await db.payments.count()===0&&await db.refunds.count()===0&&await db.outboundTransferRecords.count()===0)
   console.log('TALLY',checks.length,'passed')
 }
}catch(error){console.error('EXACT STOCK WATCH STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
