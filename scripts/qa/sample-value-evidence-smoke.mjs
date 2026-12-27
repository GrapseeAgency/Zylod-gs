// Ordinary optional sample value declaration evidence; no real dispatch or external payment.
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
function session(origin=base.origin){let token='';return async(path,body,method=body===undefined?'GET':'POST',extra={})=>{const r=await fetch(origin+path,{method,headers:{...extra,...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(95000)});const j=await r.json().catch(()=>({}));if(typeof j.token==='string')token=j.token;return {s:r.status,j,d:j.data??j}}}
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
 const omitted=await requestSample(),none=await ship(omitted,undefined)
 assert.equal(none.s,200,JSON.stringify(none.j))
 const omittedView=await view(omitted);await receive(omitted)
 const zero=await requestSample(),explicitZero=await ship(zero,0)
 assert.equal(explicitZero.s,200);const zeroView=await view(zero);await receive(zero)
 const positive=await requestSample(),explicitPositive=await ship(positive,12.5)
 assert.equal(explicitPositive.s,200);const positiveView=await view(positive);await receive(positive)
 if(process.env.QA_EXPECT_OLD_SAMPLE_VALUE==='1'){
  check('previous ordinary optional ship action stamps an explicitly declared zero price and audit even when supplier submitted no value',none.d.sample.declaredValueStatus==='declared'&&omittedView.buyer.declaredValueStatus==='declared'&&omittedView.seller.declaredValueStatus==='declared'&&omittedView.row.samplePrice===0&&omittedView.row.valueDeclaredAt&&omittedView.audit.declaredSampleValue===0)
  check('prior omitted and genuine explicit zero are indistinguishable in all value evidence fields, despite different actual submitted intents',zeroView.row.samplePrice===omittedView.row.samplePrice&&zeroView.buyer.declaredValueStatus===omittedView.buyer.declaredValueStatus&&Boolean(zeroView.row.valueDeclaredAt)===Boolean(omittedView.row.valueDeclaredAt)&&zeroView.audit.declaredSampleValue===omittedView.audit.declaredSampleValue)
  console.log('BASELINE TALLY',checks.length,'passed')
 }else{
  const views=(v,status,evidence)=>[v.buyer,v.seller].every(r=>r.declaredValueStatus===status&&r.valueDeclarationEvidence===evidence)
  const afterOmitted=await view(omitted),afterZero=await view(zero),afterPositive=await view(positive)
  check('new ordinary optional shipment without price preserves no explicit declaration in both participants and mutation response, even after delivery',none.d.sample.declaredValueStatus==='not_declared'&&none.d.sample.valueDeclarationEvidence==='omitted'&&views(omittedView,'not_declared','omitted')&&views(afterOmitted,'not_declared','omitted')&&afterOmitted.row.valueExplicitlyDeclared===false&&afterOmitted.row.valueDeclaredAt===null&&afterOmitted.row.samplePrice===0&&afterOmitted.audit.valueDeclarationEvidence==='omitted'&&!Object.hasOwn(afterOmitted.audit,'declaredSampleValue'))
  check('genuine explicitly supplied zero is retained as recorded declared value not payment, distinct from absent input',explicitZero.d.sample.valueDeclarationEvidence==='explicit'&&views(zeroView,'declared','explicit')&&views(afterZero,'declared','explicit')&&afterZero.row.valueExplicitlyDeclared===true&&afterZero.row.valueDeclaredAt&&afterZero.row.samplePrice===0&&afterZero.audit.declaredSampleValue===0&&afterZero.audit.valueDeclarationEvidence==='explicit')
  check('nonzero actual declared BDT amount and timestamp survive normal buyer receipt, no charge is inferred',explicitPositive.d.sample.declaredValueStatus==='declared'&&views(positiveView,'declared','explicit')&&views(afterPositive,'declared','explicit')&&afterPositive.row.samplePrice===12.5&&afterPositive.row.valueDeclaredAt.toISOString()===positiveView.row.valueDeclaredAt.toISOString()&&afterPositive.audit.declaredSampleValue===12.5)
  const previous=process.env.QA_SAMPLE_VALUE_PREVIOUS_BASE
  if(previous){
   const u=new URL(previous)
   assert(u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname)&&u.origin!==base.origin&&!u.username&&!u.password&&!u.search&&!u.hash)
   const oldBuyer=session(u.origin),oldSeller=session(u.origin)
   assert.equal((await oldBuyer('/api/auth/login',{email:'buyer-buyer-'+tag+'@example.invalid',password:pw})).s,200)
   assert.equal((await oldSeller('/api/auth/login',{email:'supplier-seller-'+tag+'@example.invalid',password:pw})).s,200)
   for(const price of [undefined,8.25]){
    const oldId=await requestSample(oldBuyer),oldShip=await ship(oldId,price,oldSeller);assert.equal(oldShip.s,200,JSON.stringify(oldShip.j))
    assert.equal(oldShip.d.sample.declaredValueStatus,'declared')
    const oldStored=await db.sampleOrders.findUniqueOrThrow({where:{id:oldId}})
    const newRead=await view(oldId)
    await receive(oldId,oldBuyer)
    const after=await view(oldId)
    check(price===undefined?'actual previous optional omission':'actual previous supplied nonzero value',oldStored.valueExplicitlyDeclared===null&&oldStored.valueDeclaredAt&&views(newRead,'legacy_value','legacy_unknown')&&views(after,'legacy_value','legacy_unknown')&&after.row.samplePrice===(price??0)&&after.row.samplePrice===oldStored.samplePrice&&after.row.valueDeclaredAt.toISOString()===oldStored.valueDeclaredAt.toISOString()&&after.audit.declaredSampleValue===oldStored.samplePrice)
   }
  }
  const final=await db.products.findUniqueOrThrow({where:{id:p.id}})
  check('existing physical status recording remains optional for value and consumes no actual stock/payment or new order',final.stockQuantity===stock.stockQuantity&&final.soldCount===stock.soldCount&&final.inventoryRevision===stock.inventoryRevision&&await db.orders.count()===0&&await db.payments.count()===0&&await db.refunds.count()===0)
  console.log('TALLY',checks.length,'passed',previous?'with actual previous application handler evidence':'')
 }
}catch(error){console.error('SAMPLE VALUE EVIDENCE STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
