// Actual existing sample/inspection in-app notices and exact service destinations; disposable no physical dispatch/provider/payment.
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
 const buyerUser=await db.users.findUniqueOrThrow({where:{email:'buyer-buyer-'+tag+'@example.invalid'}}),sellerUser=await db.users.findUniqueOrThrow({where:{email:'supplier-seller-'+tag+'@example.invalid'}}),adminUser=await db.users.findUniqueOrThrow({where:{email:'admin-admin-'+tag+'@example.invalid'}})
 const sample=await buyer('/api/samples',{productId:p.id,quantity:1,shippingAddressId:address.d.id});assert.equal(sample.s,201)
 const sampleId=sample.d.sampleId
 assert.equal((await seller('/api/samples/'+sampleId,{action:'ship'},'PATCH')).s,200)
 const inspection=await buyer('/api/inspections',{orderId:placed.d.orderId,inspectorType:'self',note:'Local inspection request only.'});assert.equal(inspection.s,201)
 const inspectionId=inspection.d.inspectionId
 assert.equal((await admin('/api/inspections/'+inspectionId,{action:'schedule',scheduledAt:'2030-05-10T09:00:00+06:00',note:'Local record only, no provider.'},'PATCH')).s,200)
 const pay=await buyer('/api/orders/'+placed.d.orderId+'/payment-submit',{method:'bank_transfer',transactionId:'QA-'+randomUUID(),amount:placed.d.totalAmount});assert.equal(pay.s,201,JSON.stringify(pay.j))
 // Existing actual payment reference submission stays pending, no funds.
 for(let n=0;n<12&&!await db.notifications.findFirst({where:{relatedPaymentId:pay.d.paymentId}});n++)await new Promise(r=>setTimeout(r,100))
 const lists=async()=>{const bl=await buyer('/api/notifications?limit=50'),sl=await seller('/api/notifications?limit=50'),al=await admin('/api/notifications?limit=50');assert.equal(bl.s,200);assert.equal(sl.s,200);assert.equal(al.s,200);return {bl:bl.d,sl:sl.d,al:al.d}}
 const commerceAfterPayment=await commerce()
 const {bl,sl,al}=await lists(),bSample=bl.find(n=>n.relatedId===sampleId),sSample=sl.find(n=>n.relatedId===sampleId),bInspect=bl.find(n=>n.relatedId===inspectionId),aInspect=al.find(n=>n.relatedId===inspectionId)
 assert(bSample&&sSample&&bInspect&&aInspect)
 const ordinaryOrder=bl.find(n=>n.type==='order'&&n.relatedId===placed.d.orderId),ordinaryPayment=bl.find(n=>n.relatedPaymentId===pay.d.paymentId)
 assert(ordinaryOrder&&ordinaryPayment)
 const serviceWrongSample=await buyer('/api/orders/'+sampleId),serviceWrongInspection=await buyer('/api/orders/'+inspectionId),realOrder=await buyer('/api/orders/'+placed.d.orderId)
 if(process.env.QA_EXPECT_OLD_SERVICE_NOTICE==='1'){
  // The existing web order-notification branch uses relatedId directly as
  // orderId; reproduce those actual resulting order-detail handler paths.
  check('prior actual sample request/shipment notices carry type order and service ID with no service destination, causing actual buyer order-detail path to fail while sample history exists',bSample.type==='order'&&sSample.type==='order'&&!bSample.serviceTarget&&!sSample.serviceTarget&&serviceWrongSample.s===404&&(await buyer('/api/samples?sampleId='+sampleId)).d.samples.some(r=>r.id===sampleId)&&(await seller('/api/supplier/samples?sampleId='+sampleId)).d.samples.some(r=>r.id===sampleId))
  check('prior actual inspection filing/schedule notices carry service ID treated as order ID; real order-detail path is 200 for actual parent but service ID path404; actual admin inspection history exists',bInspect.type==='order'&&aInspect.type==='order'&&!bInspect.serviceTarget&&!aInspect.serviceTarget&&serviceWrongInspection.s===404&&realOrder.s===200&&(await admin('/api/admin/inspections?inspectionId='+inspectionId)).d.inspections.some(r=>r.id===inspectionId&&r.orderId===placed.d.orderId))
  console.log('BASELINE TALLY',checks.length,'passed')
 }else{
  const target=(row,kind,id,orderId,evidence='recorded')=>row?.serviceTarget?.kind===kind&&row.serviceTarget.id===id&&row.serviceTarget.evidence===evidence&&(kind==='sample'?!row.serviceTarget.orderId:row.serviceTarget.orderId===orderId)
  const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
  check('actual current sample request and local shipment notices keep existing order-type/relatedId but explicit typed sample destination opens real sample history for buyer/seller instead of wrong 404 order ID',bSample.type==='order'&&sSample.type==='order'&&target(bSample,'sample',sampleId)&&target(sSample,'sample',sampleId)&&serviceWrongSample.s===404&&(await buyer('/api/samples?sampleId='+sampleId)).d.samples[0].id===sampleId&&(await seller('/api/supplier/samples?sampleId='+sampleId)).d.samples[0].id===sampleId)
  check('actual current inspection request and scheduling notices carry explicit inspection and actual parent order destination; proper buyer parent and admin history resolve real records',bInspect.type==='order'&&aInspect.type==='order'&&target(bInspect,'inspection',inspectionId,placed.d.orderId)&&target(aInspect,'inspection',inspectionId,placed.d.orderId)&&serviceWrongInspection.s===404&&realOrder.s===200&&(await buyer('/api/inspections?inspectionId='+inspectionId)).d.inspections[0].id===inspectionId&&(await admin('/api/admin/inspections?inspectionId='+inspectionId)).d.inspections[0].orderId===placed.d.orderId)
  const actual=await db.notifications.findMany({where:{relatedEntityId:{in:[sampleId,inspectionId]}},orderBy:{id:'asc'}})
  check('actual existing service notice rows retain exactly their original rail count (two each) and only explicit typed destination evidence; no new notices',actual.length===4&&actual.filter(n=>n.relatedEntityId===sampleId).every(n=>n.relatedServiceKind==='sample'&&n.relatedServiceOrderId===null)&&actual.filter(n=>n.relatedEntityId===inspectionId).every(n=>n.relatedServiceKind==='inspection'&&n.relatedServiceOrderId===placed.d.orderId))
  const beforeDetailCount=await db.notifications.count(),detailB=await buyer('/api/notifications/'+bSample.id),detailS=await seller('/api/notifications/'+sSample.id),detailI=await buyer('/api/notifications/'+bInspect.id),detailA=await admin('/api/notifications/'+aInspect.id)
  check('actual notification detail returns same exact service destination and existing mark-read behavior without a new record',target(detailB.d,'sample',sampleId)&&target(detailS.d,'sample',sampleId)&&target(detailI.d,'inspection',inspectionId,placed.d.orderId)&&target(detailA.d,'inspection',inspectionId,placed.d.orderId)&&[detailB,detailS,detailI,detailA].every(r=>r.s===200&&r.d.isRead===true)&&await db.notifications.count()===beforeDetailCount)
  const orderDetail=await buyer('/api/notifications/'+ordinaryOrder.id),paymentDetail=await buyer('/api/notifications/'+ordinaryPayment.id)
  check('existing real order and recorded pending payment notices retain actual parent/payment targets, no service misclassification or changed notice type',ordinaryOrder.serviceTarget===null&&ordinaryPayment.serviceTarget===null&&ordinaryOrder.relatedId===placed.d.orderId&&ordinaryPayment.relatedPaymentId===pay.d.paymentId&&orderDetail.d.serviceTarget===null&&paymentDetail.d.serviceTarget===null&&paymentDetail.d.relatedId===placed.d.orderId&&paymentDetail.d.relatedPaymentId===pay.d.paymentId)
  assert.equal((await buyer('/api/samples/'+sampleId,{action:'deliver'},'PATCH')).s,200)
  assert.equal((await admin('/api/inspections/'+inspectionId,{action:'fail',note:'Disposable local recorded finding.'},'PATCH')).s,200)
  const terminal=await lists()
  check('existing ordinary later sample receipt and inspection failure notice also retain typed exact service destination, no fabricated provider or change to commerce',terminal.sl.filter(n=>n.relatedId===sampleId).some(n=>n.title.startsWith('Sample delivered:')&&target(n,'sample',sampleId))&&terminal.bl.filter(n=>n.relatedId===inspectionId).some(n=>n.title.startsWith('Inspection failed')&&target(n,'inspection',inspectionId,placed.d.orderId))&&await commerce()===commerceAfterPayment)
  const previous=process.env.QA_SERVICE_NOTICE_PREVIOUS_BASE
  if(previous){
   const u=new URL(previous);assert(u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname)&&u.pathname==='/'&&u.origin!==base.origin&&!u.username&&!u.password&&!u.search&&!u.hash)
   const oldBuyer=session(u.origin),oldSeller=session(u.origin),oldAdmin=session(u.origin)
   for(const [ss,user] of [[oldBuyer,buyerUser],[oldSeller,sellerUser],[oldAdmin,adminUser]])assert.equal((await ss('/api/auth/login',{email:user.email,password:pw})).s,200)
   const oldSample=await oldBuyer('/api/samples',{productId:p.id,quantity:1})
   assert.equal(oldSample.s,201,JSON.stringify(oldSample.j));const oldS=oldSample.d.sampleId
   assert.equal((await oldSeller('/api/samples/'+oldS,{action:'ship'},'PATCH')).s,200)
   const oldInspection=await oldBuyer('/api/inspections',{orderId:placed.d.orderId,inspectorType:'self',note:'Authentic prior-handler record.'})
   assert.equal(oldInspection.s,201);const oldI=oldInspection.d.inspectionId
   assert.equal((await oldAdmin('/api/inspections/'+oldI,{action:'schedule',scheduledAt:'2030-05-11T09:00:00+06:00'},'PATCH')).s,200)
   const oldRows=()=>db.notifications.findMany({where:{relatedEntityId:{in:[oldS,oldI]}},orderBy:{id:'asc'}})
   const beforeOld=await oldRows(),count=await db.notifications.count(),views=await lists()
   const oldB=views.bl.find(n=>n.relatedId===oldS),oldSellerNotice=views.sl.find(n=>n.relatedId===oldS),oldIB=views.bl.find(n=>n.relatedId===oldI),oldIA=views.al.find(n=>n.relatedId===oldI)
   check('authentic prior-handler untyped legacy notices resolve only from actual unique stored sample/inspection ids and existing recipient evidence, no rewrite or extra notice',beforeOld.length===4&&beforeOld.every(n=>n.relatedServiceKind===null&&n.relatedServiceOrderId===null)&&target(oldB,'sample',oldS,undefined,'legacy_exact_reference')&&target(oldSellerNotice,'sample',oldS,undefined,'legacy_exact_reference')&&target(oldIB,'inspection',oldI,placed.d.orderId,'legacy_exact_reference')&&target(oldIA,'inspection',oldI,placed.d.orderId,'legacy_exact_reference')&&equal(await oldRows(),beforeOld)&&await db.notifications.count()===count)
  }
  const unknown=await db.notifications.create({data:{userId:buyerUser.id,type:'order',relatedEntityId:'local-historical-unknown-'+tag,title:'Historical local record without target evidence',body:'Disposable legacy reference.'}})
  const unknownView=(await lists()).bl.find(n=>n.id===unknown.id)
  check('unmatched historical record is not guessed from title or notice type, raw reference and actual notice preserved, no new commerce',unknownView&&unknownView.serviceTarget===null&&unknownView.relatedId===unknown.relatedEntityId&&await commerce()===commerceAfterPayment)
  console.log('TALLY',checks.length,'passed',previous?'with authentic prior handler':'')
 }
}catch(error){console.error('SERVICE NOTICE DESTINATION STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
