// New optional BDT sourcing targets; preserve earlier records and original receipts. Synthetic loopback only.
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


 const form={title:'Unit-price target',description:'Non-binding buyer ceiling; no seller quote',quantity:5,unit:'kg',targetPrice:12.34,items:[{productName:'Material',unit:'kg',quantity:5,targetPrice:12.34}]}
 const req=(v,key,ss=buyer)=>ss('/api/rfq',v,'POST',key?{'Idempotency-Key':key}:{})
 const raw=(top,line)=>JSON.stringify(form).replace('"targetPrice":12.34','"targetPrice":'+top).replace(/("items":.*?"targetPrice":)12\.34/,(_,prefix)=>prefix+line)
 const count=()=>db.rfqRequests.count()
 if(process.env.QA_RFQ_TARGET_BASELINE==='1'){
  const hidden=await req(raw('12.34000000000000001','-3.25'),'old-'+tag)
  check('former handler silently changed buyer’s raw requested price and also published a negative per-line target',hidden.s===201&&hidden.d.targetPrice===12.34&&hidden.d.items[0].targetPrice===-3.25)
 }else if(process.env.QA_RFQ_TARGET_PRIOR_BASE){
  const u=new URL(process.env.QA_RFQ_TARGET_PRIOR_BASE);assert(u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname)&&u.origin!==base.origin&&u.pathname==='/'&&!u.username&&!u.password&&!u.search&&!u.hash);const old=session(u.origin);assert.equal((await old('/api/auth/login',{email:'buyer-buyer-'+tag+'@example.invalid',password:pw})).s,200)
  const key='recorded-'+tag,earlier=await req(raw('12.345','9.125'),key,old);assert.equal(earlier.s,201)
  const again=await req(raw('12.345','9.125'),key),newAttempt=await req(raw('12.345','9.125'),'new-'+tag)
  check('an earlier keyed request with off-grid targets reopens its exact receipt and stored amounts; new filing using the same unsupported numbers is rejected',again.s===200&&again.d.id===earlier.d.id&&again.d.targetPrice===12.345&&again.d.items[0].targetPrice===9.125&&newAttempt.s===400&&await count()===1)
 }else{
  for(const [top,line] of [['12.34000000000000001','12.34'],['12.34','12.345'],['-1.25','12.34'],['12.34','0']]){
   const rejected=await req(raw(top,line),'bad-'+randomUUID())
   check('invalid original top or item target refused before request or receipt ('+top+', '+line+')',rejected.s===400&&await count()===0&&await db.rfqFilingReceipts.count()===0)
  }
  const exact=await req(raw('12.3400','1234e-2'),'exact-'+tag)
  check('equivalent decimal spellings preserve the exact per-unit financial target on the RFQ and item',exact.s===201&&exact.d.targetPrice===12.34&&exact.d.items[0].targetPrice===12.34)
  const bn=await req({...form,targetPrice:'১,২৩৪.৫০',items:[{...form.items[0],targetPrice:'৪.২৫'}]},'bn-'+tag)
  check('precise Bengali procurement targets are recorded in BDT without rounding or changing the requested quantity and unit',bn.s===201&&bn.d.targetPrice===1234.5&&bn.d.items[0].targetPrice===4.25&&bn.d.quantity===5&&bn.d.unit==='kg')
  const unset=await req({...form,targetPrice:null,items:[{productName:'Material',unit:'kg',quantity:5}]},'none-'+tag)
  check('omitted optional top and line targets remain unknown; no supplier price, award or order is created',unset.s===201&&unset.d.targetPrice===null&&unset.d.items[0].targetPrice===null&&await db.rfqQuotes.count()===0&&await db.orders.count()===0)
 }
 console.log('RFQ optional target checks',checks.length,'passed')
}catch(e){console.error(e);process.exitCode=1}finally{await db.$disconnect()}
