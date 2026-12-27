// Exact raw RFQ requested quantities and sourcing pack size, synthetic ordinary local requests.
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
function session(origin=base.origin){let token='';return async(path,body,method=body===undefined?'GET':'POST')=>{const r=await fetch(origin+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:typeof body==='string'?body:JSON.stringify(body),signal:AbortSignal.timeout(95000)});const j=await r.json().catch(()=>({}));if(typeof j.token==='string')token=j.token;return {s:r.status,j,d:j.data??j}}}
const admin=session(),seller=session(),other=session(),buyer=session(),guest=session()
async function register(role,ss,suffix){const email=role+'-'+suffix+'-'+tag+'@example.invalid';const r=await ss('/api/auth/register',{email,password:pw,authProvider:'email',userType:role,fullName:'Disposable '+suffix,businessName:'Disposable QA',...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})});assert.equal(r.s,201,JSON.stringify(r.j));assert.equal((await ss('/api/auth/login',{email,password:pw})).s,200)}
const statuses=(...res)=>res.map(r=>r.s).sort((a,b)=>a-b).join(',')
const quote=(ss,id,body)=>ss(`/api/supplier/rfqs/${id}/quote`,body)
const accept=(id,q,revision=q.revision)=>buyer(`/api/rfq/${id}/quotes/${q.id}`,{action:'accept',expectedRevision:revision},'PATCH')
const detail=async id=>(await buyer(`/api/rfq/${id}`)).d
const createRfq=async body=>{const r=await buyer('/api/rfq',{title:'RFQ '+randomUUID(),description:'Disposable wholesale fixture',...body});assert.equal(r.s,201,JSON.stringify(r.j));return r.d}
const getProduct=async id=>(await guest(`/api/products/${id}`)).d
try{
 for(const [r,ss,label] of [['admin',admin,'admin'],['supplier',seller,'seller'],['supplier',other,'other'],['buyer',buyer,'buyer']])await register(r,ss,label)
 const category=await admin('/api/admin/categories',{name:'RFQ SKU fixture '+tag,isActive:true});assert.equal(category.s,201)
 const address=await buyer('/api/addresses',{label:'Local warehouse',addressLine1:'Disposable QA only',city:'Dhaka',district:'Dhaka',postalCode:'1200',country:'Bangladesh'});assert.equal(address.s,201)
 const convert=id=>buyer(`/api/rfq/${id}/convert-order`,{shippingAddressId:address.d.id,shippingAgreedSeparately:true})
 async function listing(ss,label,variants,extra={}){const r=await ss('/api/supplier/products',{name:'QA '+label+' '+tag,description:'Local synthetic catalog SKU',sku:'QA-'+label+'-'+tag,categoryId:category.d.id,unit:'box',moq:5,basePrice:100,stockQuantity:variants.length?variants.reduce((n,v)=>n+v.stockQuantity,0):20,priceTiers:[],images:[],videos:[],variants,...extra});assert.equal(r.s,201,JSON.stringify(r.j));const ap=await admin('/api/admin/products',{productId:r.d.id,action:'approve',reason:'Local QA'},'PATCH');assert.equal(ap.s,200,JSON.stringify(ap.j));return getProduct(r.d.id)}
 const plain=await listing(seller,'local RFQ exact buyer box',[]),pack=await listing(seller,'local RFQ exact buyer pack',[],{unit:'pcs',bundleSize:25})
 const raw=(body,values={})=>Object.entries(values).reduce((text,[key,value])=>text.replaceAll(JSON.stringify(key),value),JSON.stringify({title:'Exact RFQ '+randomUUID(),description:'Disposable normal exact purchase requirements',...body}))
 const file=(body,values={},ss=buyer)=>ss('/api/rfq',raw(body,values))
 const basketLines=[{productId:plain.id,quantity:'__q__',unit:'box'},{productId:pack.id,quantity:1,unit:'bundle'}]
 const sourcingLines=[{productName:'Actual required box',specifications:'Local explicit box specifications',quantity:'__q__',unit:'box'},{productName:'Actual required pack',specifications:'Actual required 25-piece bundle',quantity:1,unit:'bundle',baseUnit:'pcs',bundleSize:'__pack__'}]
 const fingerprint=async()=>JSON.stringify({requests:await db.rfqRequests.findMany({orderBy:{id:'asc'}}),items:await db.rfqItems.findMany({orderBy:{id:'asc'}}),quotes:await db.rfqQuotes.findMany({orderBy:{id:'asc'}}),audits:await db.auditLogs.findMany({orderBy:{id:'asc'}}),notices:await db.notifications.findMany({orderBy:{id:'asc'}}),products:await db.products.findMany({orderBy:{id:'asc'},include:{variants:true}}),orders:await db.orders.count(),payments:await db.payments.count()})
 const original=await fingerprint()
 const hidden='1.23000000000000001',hiddenPack='25.00000000000000001'
 const header=await file({productId:plain.id,unit:'box',quantity:'__q__'},{'__q__':hidden})
 const item=await file({unit:'box',items:[{productName:'Actual measured line',quantity:'__q__',unit:'box'}]},{'__q__':hidden})
 const basket=await file({basketLines},{'__q__':hidden})
 const sourcingQty=await file({sourcingLines},{'__q__':hidden,'__pack__':'25'})
 const sourcingPack=await file({sourcingLines},{'__q__':'1.25','__pack__':hiddenPack})
 if(process.env.QA_EXPECT_OLD_RFQ_RAW_REQUEST==='1'){
  check('prior actual linked header and derived legacy item quantity silently lose explicitly submitted meaningful hidden precision',header.s===201&&header.d.quantity===1.23&&item.s===201&&item.d.quantity===1.23&&item.d.items[0].quantity===1.23)
  check('prior actual catalog basket line accepts and stores a different rounded requested quantity',basket.s===201&&basket.d.items.find(i=>i.unit==='box').quantity===1.23)
  check('prior actual sourcing basket quantity and exact required pack size silently lose raw original meaningful precision',sourcingQty.s===201&&sourcingQty.d.items.find(i=>i.unit==='box').quantity===1.23&&sourcingPack.s===201&&sourcingPack.d.items.find(i=>i.unit==='bundle').requestedBundleSize===25)
  console.log('BASELINE TALLY',checks.length,'passed')
 }else{
  check('actual linked header and derived legacy item reject hidden meaningful raw precision before writing any RFQ',header.s===400&&item.s===400)
  check('actual catalog basket rejects an imprecise raw request quantity before storing a parent or any item',basket.s===400)
  check('actual sourcing quantity and exact required bundle size reject hidden raw precision with no request/item/quote/audit/notice/stock/order/payment changes',sourcingQty.s===400&&sourcingPack.s===400&&await fingerprint()===original)
  const validHeader=await file({productId:plain.id,unit:'box',quantity:'__q__',targetPrice:1.2345},{'__q__':'125e-2'})
  const validItem=await file({unit:'box',items:[{productName:'Actual measured line',quantity:'__q__',unit:'box'}]},{'__q__':'1.2300'})
  const validBasket=await file({basketLines},{'__q__':'1.2500'})
  const validSource=await file({sourcingLines},{'__q__':'125e-2','__pack__':'25.0000'})
  const inquiry=await file({})
  check('valid equivalent raw exponent and trailing-zero legacy header/line measurements retain actual 1.25/1.23; advisory targetPrice not subject to new policy',validHeader.s===201&&validHeader.d.quantity===1.25&&validHeader.d.targetPrice===1.2345&&validItem.s===201&&validItem.d.quantity===1.23&&validItem.d.items[0].quantity===1.23)
  check('actual valid catalog basket preserves exact per-item quantities, distinct SKU references and actual bundle size with no invented overall quantity',validBasket.s===201&&validBasket.d.requestMode==='basket'&&validBasket.d.quantity===null&&validBasket.d.items.find(i=>i.unit==='box').quantity===1.25&&validBasket.d.items.find(i=>i.unit==='bundle').requestedSku.bundleSize===25)
  check('actual valid sourcing request preserves exact requested quantity and 25-piece pack without guessing a catalog product',validSource.s===201&&validSource.d.requestMode==='sourcing-basket'&&validSource.d.quantity===null&&validSource.d.items.find(i=>i.unit==='box').quantity===1.25&&validSource.d.items.find(i=>i.unit==='bundle').requestedBundleSize===25&&validSource.d.items.every(i=>i.requestedSku===null))
  check('description-only inquiry remains valid with no invented quantity and no actual order/payment creation',inquiry.s===201&&inquiry.d.quantity===null&&inquiry.d.items.length===0&&await db.orders.count()===0&&await db.payments.count()===0)
  const previous=process.env.QA_RFQ_RAW_REQUEST_PREVIOUS_BASE
  if(previous){
   const u=new URL(previous);assert(u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname)&&u.pathname==='/'&&u.origin!==base.origin&&!u.username&&!u.password&&!u.search&&!u.hash)
   const oldBuyer=session(u.origin);assert.equal((await oldBuyer('/api/auth/login',{email:'buyer-buyer-'+tag+'@example.invalid',password:pw})).s,200)
   const oldLegacy=await file({productId:plain.id,quantity:'__q__',unit:'box'},{'__q__':hidden},oldBuyer)
   const oldSource=await file({sourcingLines},{'__q__':'1.25','__pack__':hiddenPack},oldBuyer)
   assert.equal(oldLegacy.s,201);assert.equal(oldSource.s,201)
   const priorFingerprint=await fingerprint(),legacyView=await detail(oldLegacy.d.id),sourceView=await detail(oldSource.d.id)
   check('actual previous-handler persisted request quantities and sourcing pack remain visible as their real recorded historical values; no read rewrite',legacyView.quantity===1.23&&sourceView.items.find(i=>i.unit==='bundle').requestedBundleSize===25&&await fingerprint()===priorFingerprint)
  }
  console.log('TALLY',checks.length,'passed',previous?'with authentic prior handler':'')
 }
}catch(error){console.error('RFQ REQUEST RAW PRECISION STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
