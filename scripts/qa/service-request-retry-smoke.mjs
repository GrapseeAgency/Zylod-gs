// Ordinary sample/inspection exact initial request retry after actual recorded terminal decisions; no real dispatch or provider call.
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
const admin=session(),seller=session(),secondSeller=session(),buyer=session(),guest=session()
async function register(role,ss,suffix){const email=role+'-'+suffix+'-'+tag+'@example.invalid';const r=await ss('/api/auth/register',{email,password:pw,authProvider:'email',userType:role,fullName:'Disposable '+suffix,businessName:'Disposable QA',...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})});assert.equal(r.s,201,JSON.stringify(r.j));assert.equal((await ss('/api/auth/login',{email,password:pw})).s,200)}
const getProduct=async id=>(await guest(`/api/products/${id}`)).d
try{
 for(const [r,ss,label] of [['admin',admin,'admin'],['supplier',seller,'seller'],['supplier',secondSeller,'other'],['buyer',buyer,'buyer']])await register(r,ss,label)
 const category=await admin('/api/admin/categories',{name:'RFQ SKU fixture '+tag,isActive:true});assert.equal(category.s,201)
 const address=await buyer('/api/addresses',{label:'Local warehouse',addressLine1:'Disposable QA only',city:'Dhaka',district:'Dhaka',postalCode:'1200',country:'Bangladesh'});assert.equal(address.s,201)
 async function listing(ss,label,variants,extra={}){const r=await ss('/api/supplier/products',{name:'QA '+label+' '+tag,description:'Local synthetic catalog SKU',sku:'QA-'+label+'-'+tag,categoryId:category.d.id,unit:'box',moq:5,basePrice:100,stockQuantity:variants.length?variants.reduce((n,v)=>n+v.stockQuantity,0):20,priceTiers:[],images:[],videos:[],variants,...extra});assert.equal(r.s,201,JSON.stringify(r.j));const ap=await admin('/api/admin/products',{productId:r.d.id,action:'approve',reason:'Local QA'},'PATCH');assert.equal(ap.s,200,JSON.stringify(ap.j));return getProduct(r.d.id)}







 const p=await listing(seller,'actual linked order support product',[],{unit:'box',moq:1,stockQuantity:20})
 const placed=await buyer('/api/orders/create-direct',{productId:p.id,quantity:1,shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true});assert.equal(placed.s,201)
 const commerce=async()=>JSON.stringify({orders:await db.orders.findMany({orderBy:{id:'asc'}}),payments:await db.payments.findMany({orderBy:{id:'asc'}}),refunds:await db.refunds.findMany({orderBy:{id:'asc'}}),stock:await db.products.findMany({orderBy:{id:'asc'},select:{id:true,stockQuantity:true,inventoryRevision:true}})})
 const originalCommerce=await commerce()
 const sampleProduct=await listing(seller,'variant sample request exact pack',[{variantName:'Color',variantValue:'Blue',sku:'LOCAL-BLUE-'+tag,stockQuantity:10},{variantName:'Color',variantValue:'Red',sku:'LOCAL-RED-'+tag,stockQuantity:10}],{unit:'pcs',bundleSize:25})
 const variant=sampleProduct.variants.find(v=>v.variantValue==='Blue')
 const sampleAddress=await buyer('/api/addresses',{label:'Separate sample address',addressLine1:'Disposable QA only',city:'Dhaka',district:'Dhaka',postalCode:'1200',country:'Bangladesh'});assert.equal(sampleAddress.s,201)
 const sampleIntent={productId:sampleProduct.id,variantId:variant.id,quantity:1.25,shippingAddressId:sampleAddress.d.id}
 const inspectionIntent={orderId:placed.d.orderId,inspectorType:'self',note:'Local buyer requested original order item checking.'}
 const sKey=randomUUID(),iKey=randomUUID()
 const requestSample=(ss=buyer,intent=sampleIntent,key=sKey)=>ss('/api/samples',intent,'POST',key?{'Idempotency-Key':key}:{})
 const requestInspection=(ss=buyer,intent=inspectionIntent,key=iKey)=>ss('/api/inspections',intent,'POST',key?{'Idempotency-Key':key}:{})
 const old=process.env.QA_EXPECT_OLD_SERVICE_RETRY==='1'
 let peer=buyer
 const secondary=process.env.QA_SERVICE_SECONDARY_BASE
 if(secondary&&!old){
  const u=new URL(secondary);assert(u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname)&&u.pathname==='/'&&u.origin!==base.origin&&!u.username&&!u.password&&!u.search&&!u.hash)
  peer=session(u.origin);assert.equal((await peer('/api/auth/login',{email:'buyer-buyer-'+tag+'@example.invalid',password:pw})).s,200)
 }
 const serviceCommerce=await commerce()
 const pairS=old?[await requestSample()]:await Promise.all([requestSample(),requestSample(peer)])
 const pairI=old?[await requestInspection()]:await Promise.all([requestInspection(),requestInspection(peer)])
 const firstS=pairS.find(r=>r.s===201),firstI=pairI.find(r=>r.s===201)
 assert(firstS&&firstI,JSON.stringify({sample:pairS.map(r=>r.s),inspection:pairI.map(r=>r.s)}))
 assert.equal(firstS.s,201,JSON.stringify(firstS.j));assert.equal(firstI.s,201,JSON.stringify(firstI.j))
 const sId=firstS.d.sampleId,iId=firstI.d.inspectionId
 const activeS=await requestSample(),activeI=await requestInspection()
 const cancelled=await buyer('/api/samples/'+sId,{action:'cancel'},'PATCH');assert.equal(cancelled.s,200,JSON.stringify(cancelled.j))
 const scheduled=await admin('/api/inspections/'+iId,{action:'schedule',scheduledAt:'2030-05-10T09:00:00+06:00',note:'Disposable locally recorded slot.'},'PATCH');assert.equal(scheduled.s,200,JSON.stringify(scheduled.j))
 const failed=await admin('/api/inspections/'+iId,{action:'fail',note:'Local synthetic recorded finding, no provider visited.'},'PATCH');assert.equal(failed.s,200,JSON.stringify(failed.j))
 const sampleRows=()=>db.sampleOrders.findMany({where:{productId:sampleProduct.id},orderBy:{id:'asc'}})
 const inspectionRows=()=>db.inspectionRequests.findMany({where:{orderId:placed.d.orderId},orderBy:{id:'asc'}})
 if(!old){
  const edited=await buyer('/api/addresses/'+sampleAddress.d.id,{label:'Later address entry',addressLine1:'Changed after original sample request',city:'Dhaka',district:'Dhaka',postalCode:'1200',country:'Bangladesh'},'PUT')
  assert.equal(edited.s,200,JSON.stringify(edited.j))
  const removed=await buyer('/api/addresses/'+sampleAddress.d.id,undefined,'DELETE');assert.equal(removed.s,200,JSON.stringify(removed.j))
 }
 const serviceState=async()=>JSON.stringify({sample:await sampleRows(),inspection:await inspectionRows(),audits:await db.auditLogs.findMany({orderBy:{id:'asc'}}),notices:await db.notifications.findMany({orderBy:{id:'asc'}}),commerce:await commerce()})
 const beforeRetries=await serviceState()
 const sampleTerminal=await requestSample(peer),inspectionTerminal=await requestInspection(peer)
 if(old){
  const sr=await sampleRows(),ir=await inspectionRows()
  check('prior same explicit sample retry after actual cancellation creates another request for same original quantity/variant/address',activeS.s===409&&activeS.j.sampleId===sId&&sampleTerminal.s===201&&sampleTerminal.d.sampleId!==sId&&sr.length===2&&sr.some(r=>r.id===sId&&r.status==='cancelled')&&sr.some(r=>r.id===sampleTerminal.d.sampleId&&r.status==='requested'&&r.quantity===1.25&&JSON.parse(r.requestedItemSnapshot).variantId===variant.id))
  check('prior same explicit inspection retry after real local failed record creates another pending request on the same order and note',activeI.s===409&&activeI.j.inspectionId===iId&&inspectionTerminal.s===201&&inspectionTerminal.d.inspectionId!==iId&&ir.length===2&&ir.some(r=>r.id===iId&&r.status==='failed')&&ir.some(r=>r.id===inspectionTerminal.d.inspectionId&&r.status==='pending'&&r.requestNote===inspectionIntent.note))
  console.log('BASELINE TALLY',checks.length,'passed')
 }else{
  const equalReceipt=(current,initial)=>JSON.stringify(current.j.filingReceipt)===JSON.stringify(initial.j.filingReceipt)
  const sReplay=pairS.find(r=>r.s===200&&r.j.replayed),iReplay=pairI.find(r=>r.s===200&&r.j.replayed)
  check('two normal same-intent sample POSTs result in 201/200, same active actual ID and original immutable requested receipt; active retry is exact',sReplay&&firstS.j.replayed===false&&sReplay.d.sampleId===sId&&sReplay.d.status==='requested'&&activeS.s===200&&activeS.j.replayed&&activeS.d.sampleId===sId&&equalReceipt(sReplay,firstS)&&equalReceipt(activeS,firstS)&&firstS.j.filingReceipt.id===sId&&firstS.j.filingReceipt.status==='requested',pairS.map(r=>r.s))
  check('two normal same-intent inspection POSTs result in 201/200, actual same pending ID and receipt; active retry is exact',iReplay&&firstI.j.replayed===false&&iReplay.d.inspectionId===iId&&iReplay.d.status==='pending'&&activeI.s===200&&activeI.j.replayed&&activeI.d.inspectionId===iId&&equalReceipt(iReplay,firstI)&&equalReceipt(activeI,firstI)&&firstI.j.filingReceipt.id===iId&&firstI.j.filingReceipt.status==='pending',pairI.map(r=>r.s))
  const actualSample=(await buyer('/api/samples')).d.samples.find(r=>r.id===sId),actualInspection=(await buyer('/api/inspections')).d.inspections.find(r=>r.id===iId)
  check('exact after actual sample cancellation and changed/deleted address recovers current cancelled state, immutable receipt and actual original variant/bundle/quantity/address evidence',sampleTerminal.s===200&&sampleTerminal.j.replayed&&sampleTerminal.d.sampleId===sId&&sampleTerminal.d.status==='cancelled'&&equalReceipt(sampleTerminal,firstS)&&sampleTerminal.d.requestedItem.variantId===variant.id&&sampleTerminal.d.requestedItem.bundleSize===25&&sampleTerminal.d.valueDeclarationEvidence==='not_declared'&&actualSample.quantity===1.25&&actualSample.requestedItem.variantId===variant.id&&actualSample.shippingAddress.addressLine1==='Disposable QA only'&&actualSample.addressEvidence==='request_snapshot'&&(await sampleRows()).length===1&&(await sampleRows())[0].shippingAddressId===null)
  check('exact after actual scheduled and failed inspection recovers same current failed request and original pending acknowledgment, original order/type/note and failure reason remain actual',inspectionTerminal.s===200&&inspectionTerminal.j.replayed&&inspectionTerminal.d.inspectionId===iId&&inspectionTerminal.d.status==='failed'&&equalReceipt(inspectionTerminal,firstI)&&actualInspection.orderId===placed.d.orderId&&actualInspection.inspectorType==='self'&&actualInspection.requestNote===inspectionIntent.note&&actualInspection.failureReason==='Local synthetic recorded finding, no provider visited.'&&(await inspectionRows()).length===1)
  const diffS=await requestSample(peer,{...sampleIntent,quantity:2}),diffI=await requestInspection(peer,{...inspectionIntent,note:'Deliberately different request content.'})
  check('same key with changed original quantity or inspection note is honest409 with actual existing ID and no request/audit/notice/commerce mutation',diffS.s===409&&diffS.j.sampleId===sId&&diffI.s===409&&diffI.j.inspectionId===iId&&await serviceState()===beforeRetries)
  check('one durable original creation audit per actual request, original intent receipt/key digest recorded, no inferred value or provider report',await db.auditLogs.count({where:{entityId:sId,action:'sample_requested'}})===1&&await db.auditLogs.count({where:{entityId:iId,action:'inspection_requested'}})===1&&actualSample.samplePrice===0&&!actualSample.valueDeclaredAt&&actualInspection.reportUrl===null)
  const newSIntent={productId:sampleProduct.id,variantId:variant.id,quantity:1.25}
  const newS=await requestSample(buyer,newSIntent,randomUUID()),newI=await requestInspection(buyer,inspectionIntent,randomUUID())
  check('deliberate new key after real terminal state preserves valid fresh sample and inspection requests; sample optional address still allowed',newS.s===201&&newI.s===201&&newS.d.sampleId!==sId&&newI.d.inspectionId!==iId&&(await sampleRows()).length===2&&(await inspectionRows()).length===2&&(await sampleRows()).find(r=>r.id===newS.d.sampleId)?.shippingAddressSnapshot===null)
  const noKeyS=await requestSample(buyer,newSIntent,null),noKeyI=await requestInspection(buyer,inspectionIntent,null)
  const earlierS=await requestSample(peer),earlierI=await requestInspection(peer)
  check('existing unkeyed active-request policy still returns actual current active conflict; exact earlier key recovers original terminal even when a different legitimate active request exists',noKeyS.s===409&&noKeyS.j.sampleId===newS.d.sampleId&&noKeyI.s===409&&noKeyI.j.inspectionId===newI.d.inspectionId&&earlierS.s===200&&earlierS.d.sampleId===sId&&earlierS.d.status==='cancelled'&&earlierI.s===200&&earlierI.d.inspectionId===iId&&earlierI.d.status==='failed'&&(await sampleRows()).length===2&&(await inspectionRows()).length===2&&await commerce()===serviceCommerce)
  console.log('TALLY',checks.length,'passed')
 }
}catch(error){console.error('SERVICE REQUEST RETRY STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
