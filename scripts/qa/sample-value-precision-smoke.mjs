// Exact raw supplier declared sample value; ordinary local status records only, no real dispatch or payment.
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
 const address=await buyer('/api/addresses',{label:'Local warehouse',addressLine1:'Disposable QA only',city:'Dhaka',district:'Dhaka',postalCode:'1200',country:'Bangladesh'});assert.equal(address.s,201)
 async function listing(ss,label,variants,extra={}){const r=await ss('/api/supplier/products',{name:'QA '+label+' '+tag,description:'Local synthetic catalog SKU',sku:'QA-'+label+'-'+tag,categoryId:category.d.id,unit:'box',moq:5,basePrice:100,stockQuantity:variants.length?variants.reduce((n,v)=>n+v.stockQuantity,0):20,priceTiers:[],images:[],videos:[],variants,...extra});assert.equal(r.s,201,JSON.stringify(r.j));const ap=await admin('/api/admin/products',{productId:r.d.id,action:'approve',reason:'Local QA'},'PATCH');assert.equal(ap.s,200,JSON.stringify(ap.j));return getProduct(r.d.id)}


 const p=await listing(seller,'actual optional sample value',[],{unit:'kg',moq:5,stockQuantity:20})
 const stock=await db.products.findUniqueOrThrow({where:{id:p.id}})
 async function requestSample(ss=buyer){
  const r=await ss('/api/samples',{productId:p.id,quantity:1.25,shippingAddressId:address.d.id});assert.equal(r.s,201,JSON.stringify(r.j));assert.equal(r.d.declaredValueStatus,'not_declared');return r.d.sampleId
 }
 const ship=(id,price,ss=seller)=>ss('/api/samples/'+id,{action:'ship',...(price===undefined?{}:{samplePrice:price})},'PATCH')
 const receive=async(id,ss=buyer)=>{const r=await ss('/api/samples/'+id,{action:'deliver'},'PATCH');assert.equal(r.s,200,JSON.stringify(r.j));return r.d.sample}
 const view=async(id)=>{
  const b=await buyer('/api/samples'),s=await seller('/api/supplier/samples');assert.equal(b.s,200);assert.equal(s.s,200)
  const row=await db.sampleOrders.findUniqueOrThrow({where:{id}}),audit=await db.auditLogs.findFirstOrThrow({where:{entityId:id,action:'sample_shipped'}})
  return {buyer:b.d.samples.find(x=>x.id===id),seller:s.d.samples.find(x=>x.id===id),row,audit:JSON.parse(audit.metadata)}
 }
 const shipRaw=(id,value)=>seller('/api/samples/'+id,'{"action":"ship","samplePrice":'+value+'}','PATCH')
 if(process.env.QA_EXPECT_OLD_SAMPLE_VALUE_PRECISION==='1'){
  const id=await requestSample(),rounded=await shipRaw(id,'1.23000000000000001')
  assert.equal(rounded.s,200,JSON.stringify(rounded.j));const roundedView=await view(id);await receive(id)
  check('prior actual unsupported explicitly submitted sample value rounds to another recorded BDT amount and marks shipment',roundedView.row.status==='shipped'&&roundedView.row.samplePrice===1.23&&roundedView.row.valueExplicitlyDeclared===true&&roundedView.audit.declaredSampleValue===1.23)
  const tinyId=await requestSample(),tiny=await shipRaw(tinyId,'1e-400')
  assert.equal(tiny.s,200,JSON.stringify(tiny.j));const tinyView=await view(tinyId)
  check('prior actual tiny positive sample value underflows to explicitly declared zero instead of rejecting unsupported input',tinyView.row.status==='shipped'&&tinyView.row.samplePrice===0&&tinyView.row.valueExplicitlyDeclared===true&&tinyView.audit.declaredSampleValue===0)
  console.log('BASELINE TALLY',checks.length,'passed')
 }else{
  const id=await requestSample()
  const fingerprint=async()=>JSON.stringify({sample:await db.sampleOrders.findUniqueOrThrow({where:{id}}),audit:await db.auditLogs.findMany({where:{entityId:id},orderBy:{id:'asc'}}),notices:await db.notifications.findMany({where:{relatedEntityId:id},orderBy:{id:'asc'}}),product:await db.products.findUniqueOrThrow({where:{id:p.id}}),orders:await db.orders.count(),payments:await db.payments.count(),refunds:await db.refunds.count()})
  const original=await fingerprint(),rounded=await shipRaw(id,'1.23000000000000001')
  check('actual explicit unsupported decimal token cannot silently become 1.23; status, audit, notice, stock and commerce unchanged',rounded.s===400&&await fingerprint()===original)
  const tiny=await shipRaw(id,'1e-400'),negativeTiny=await shipRaw(id,'-1e-400')
  check('tiny nonzero raw value cannot falsely become explicit zero even under JS underflow; no state or evidence mutation',tiny.s===400&&negativeTiny.s===400&&await fingerprint()===original)
  const over=await shipRaw(id,'100000.000000000000001'),three=await shipRaw(id,'12.345')
  check('raw over-cap precision and ordinary third decimal remain invalid before any shipment record',over.s===400&&three.s===400&&await fingerprint()===original)
  const exact=await shipRaw(id,'1.2300');assert.equal(exact.s,200,JSON.stringify(exact.j));const accepted=await view(id);await receive(id)
  check('lossless genuine decimal with insignificant trailing zeros records exact 1.23 and existing declared value evidence in both histories',accepted.row.samplePrice===1.23&&accepted.row.valueExplicitlyDeclared===true&&accepted.audit.declaredSampleValue===1.23&&accepted.buyer.declaredValueStatus==='declared'&&accepted.seller.declaredValueStatus==='declared')
  const zeroId=await requestSample(),zero=await shipRaw(zeroId,'0e-400');assert.equal(zero.s,200,JSON.stringify(zero.j));const actualZero=await view(zeroId);await receive(zeroId)
  check('actual mathematically exact zero remains an explicit zero declaration and real timestamp, not a payment or omission',actualZero.row.samplePrice===0&&actualZero.row.valueExplicitlyDeclared===true&&actualZero.row.valueDeclaredAt&&actualZero.audit.declaredSampleValue===0&&actualZero.buyer.valueDeclarationEvidence==='explicit')
  const omittedId=await requestSample(),omitted=await ship(omittedId,undefined);assert.equal(omitted.s,200);const actualOmitted=await view(omittedId);await receive(omittedId)
  check('genuinely omitted value keeps recorded omission rather than declared zero',actualOmitted.row.valueExplicitlyDeclared===false&&actualOmitted.row.valueDeclaredAt===null&&!Object.hasOwn(actualOmitted.audit,'declaredSampleValue')&&actualOmitted.seller.valueDeclarationEvidence==='omitted')
  const exactExpId=await requestSample(),exactExp=await shipRaw(exactExpId,'123e-2');assert.equal(exactExp.s,200);const exponentView=await view(exactExpId);await receive(exactExpId)
  const boundaryId=await requestSample(),boundary=await shipRaw(boundaryId,'100000');assert.equal(boundary.s,200);const boundaryView=await view(boundaryId)
  check('exact existing valid exponent and inclusive value cap remain supported without stock/finance mutation',exponentView.row.samplePrice===1.23&&boundaryView.row.samplePrice===100000&&boundaryView.audit.declaredSampleValue===100000&&await db.orders.count()===0&&await db.payments.count()===0&&await db.refunds.count()===0&&JSON.stringify(await db.products.findUniqueOrThrow({where:{id:p.id}}))===JSON.stringify(stock))
  console.log('TALLY',checks.length,'passed')
 }
}catch(error){console.error('SAMPLE VALUE PRECISION STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
