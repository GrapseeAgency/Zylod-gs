// Ordinary buyer RFQ idempotency across single, catalog and sourcing-basket filing. Disposable only.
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


 const p=await listing(seller,'first RFQ item',[],{unit:'kg'}), q=await listing(seller,'second RFQ item',[],{unit:'kg'})
 const single={title:'Selected product sourcing',description:'Durable original procurement intent',productId:p.id,quantity:2.25,unit:'kg'}
 const basket={title:'Whole-basket sourcing',description:'Two original catalog lines',basketLines:[{productId:p.id,unit:'kg',quantity:2.25},{productId:q.id,unit:'kg',quantity:8}]}
 const sourcing={title:'Competitive sourcing',description:'Two defined procurement needs',sourcingLines:[{productName:'First material',specifications:'Blue finish',unit:'kg',quantity:4.25},{productName:'Second material',specifications:'White finish',unit:'kg',quantity:7}]}
 const submit=(value,key)=>buyer('/api/rfq',value,'POST',key?{'Idempotency-Key':key}:{})
 if(process.env.QA_RFQ_FILING_BASELINE==='1'){
  for(const [mode,body] of [['single',single],['basket',basket],['sourcing',sourcing]]){
   const key=mode+'-'+tag,a=await submit(body,key),b=await submit(body,key)
   check('prior '+mode+' identical retry creates two separate public sourcing requests',a.s===201&&b.s===201&&a.d.id!==b.d.id&&await db.rfqRequests.count({where:{title:body.title}})===2)
  }
 }else if(process.env.QA_PEER_BASE){
  const url=new URL(process.env.QA_PEER_BASE)
  assert(url.protocol==='http:'&&['127.0.0.1','localhost'].includes(url.hostname)&&url.origin!==base.origin&&url.pathname==='/'&&!url.username&&!url.password&&!url.search&&!url.hash)
  const peer=session(url.origin)
  assert.equal((await peer('/api/auth/login',{email:'buyer-buyer-'+tag+'@example.invalid',password:pw})).s,200)
  const key='parallel-'+tag,h={'Idempotency-Key':key}
  const responses=await Promise.all([buyer,peer,buyer,peer].map(ss=>ss('/api/rfq',basket,'POST',h)))
  const accepted=responses.find(r=>r.s===201)
  check('normal repeated submit across independent application processes produces one original request and one filing receipt',
    accepted&&responses.filter(r=>r.s===201).length===1&&responses.every(r=>r.s===201||r.s===200&&r.d.id===accepted.d.id)&&await db.rfqRequests.count({where:{title:basket.title}})===1&&await db.rfqFilingReceipts.count()===1,responses.map(r=>r.s))
  const differentMode=await submit(sourcing,key)
  check('one buyer key cannot be reused for another mode',differentMode.s===409&&differentMode.j.code==='rfq_filing_changed'&&await db.rfqRequests.count()===1)
  const sameOrder=JSON.stringify(Object.fromEntries(Object.entries(basket).reverse())).replace('2.25','2.2500')
  const alias=await submit(sameOrder,key)
  check('object field order and equivalent exact decimal representation do not manufacture a conflict',alias.s===200&&alias.d.id===accepted.d.id)
  await db.rfqRequests.delete({where:{id:accepted.d.id}})
  const gone=await submit(basket,key)
  check('a removed recorded sourcing request cannot be silently reissued under the same historical key',gone.s===409&&gone.j.code==='rfq_filing_unavailable'&&await db.rfqRequests.count()===0)
 }else if(process.env.QA_RFQ_FILING_ARCHIVE==='1'){
  const key='historical-'+tag,first=await submit(basket,key);assert.equal(first.s,201,JSON.stringify(first.j))
  const original=(await db.rfqItems.findMany({where:{rfqId:first.d.id},orderBy:{id:'asc'}})).map(v=>[v.id,v.quantity,v.requestedSkuSnapshot])
  await db.products.update({where:{id:p.id},data:{isActive:false}})
  await db.rfqRequests.update({where:{id:first.d.id},data:{status:'closed'}})
  const again=await submit(basket,key)
  check('retry can recover a historical quote request after closure and listing withdrawal without replacing its original item evidence',again.s===200&&again.j.filingReceipt.status==='open'&&again.d.status==='closed'&&again.d.id===first.d.id&&JSON.stringify((await db.rfqItems.findMany({where:{rfqId:first.d.id},orderBy:{id:'asc'}})).map(v=>[v.id,v.quantity,v.requestedSkuSnapshot]))===JSON.stringify(original))
  const deliberate=await submit({...sourcing,title:'A separate genuine need'},'separate-'+tag)
  const old=await submit(sourcing),old2=await submit(sourcing)
  check('unkeyed historical callers and explicitly separate needs are not content-deduplicated',deliberate.s===201&&old.s===201&&old2.s===201&&old.d.id!==old2.d.id&&!old.j.filingReceipt)
  const h=await buyer('/api/rfq?role=buyer&q='+encodeURIComponent(first.d.id))
  check('the recorded buyer archive contains the original request once',h.s===200&&JSON.stringify(h.j).includes(first.d.id)&&await db.rfqRequests.count({where:{title:basket.title}})===1)
 }else{
  for(const [mode,body] of [['single',single],['basket',basket],['sourcing',sourcing]]){
   const key=mode+'-'+tag,a=await submit(body,key),b=await submit(body,key)
   check('identical '+mode+' retry gives the earlier exact receipt and creates only one sourcing request',a.s===201&&b.s===200&&b.j.replayed&&b.d.id===a.d.id&&JSON.stringify(a.j.filingReceipt)===JSON.stringify(b.j.filingReceipt)&&await db.rfqRequests.count({where:{title:body.title}})===1,[a.s,b.s])
  }
  const changed=await submit({...single,quantity:3.25},'single-'+tag)
  check('same key cannot silently replace quantity, mode or goods',changed.s===409&&await db.rfqRequests.count()===3)
  const changedDigits=await submit(JSON.stringify(single).replace('2.25','2.25000000000000001'),'single-'+tag)
  check('raw digits lost by normal JSON parsing cannot masquerade as a repeat of the original reviewed request',changedDigits.s===409&&await db.rfqRequests.count()===3)
  check('filing a sourcing request does not create orders or reserve inventory',await db.orders.count()===0&&await db.payments.count()===0&&(await db.products.findUniqueOrThrow({where:{id:p.id}})).stockQuantity===20)
 }
 console.log('RFQ issuance checks',checks.length,'passed')
}catch(e){console.error(e);process.exitCode=1}finally{await db.$disconnect()}
