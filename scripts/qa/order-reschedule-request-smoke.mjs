// Ordinary nonbinding delivery reschedule request calendar and single-pending lifecycle; disposable loopback.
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







 const a=await listing(seller,'local reschedule goods alpha',[],{unit:'box',moq:1,stockQuantity:20})
 const b=await listing(secondSeller,'local reschedule goods beta',[],{unit:'kg',moq:0.1,stockQuantity:20})
 const checkout={shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true}
 async function place(mixed=false){
  const order=await buyer('/api/orders',{...checkout,items:[{productId:a.id,quantity:1},...(mixed?[{productId:b.id,quantity:1}]:[])]})
  assert.equal(order.s,201,JSON.stringify(order.j));return order.d.orderId
 }
 const year=new Date().getFullYear()+1,invalidDate=year+'-02-30',future=year+'-03-15',another=year+'-03-16'
 const intent={requestedDate:future,window:'morning',instructions:'Synthetic buyer availability note'}
 const request=(id,value=intent,ss=buyer)=>ss('/api/orders/'+id+'/reschedule',value)
 const history=(id,ss=buyer)=>ss('/api/orders/'+id+'/reschedule')
 const recorded=async id=>db.orderReschedules.findMany({where:{orderId:id},orderBy:{id:'asc'}})
 const notices=async id=>db.notifications.findMany({where:{relatedEntityId:id,title:{startsWith:'Reschedule request'}},orderBy:{id:'asc'}})
 const audits=async id=>db.auditLogs.findMany({where:{entityType:'orderReschedules',action:'delivery_reschedule_requested',entityId:{in:(await recorded(id)).map(r=>r.id)}}})
 const state=async id=>JSON.stringify({order:await db.orders.findUniqueOrThrow({where:{id},select:{totalAmount:true,paymentStatus:true,shippingAddressSnapshot:true,financialSnapshot:true}}),shipments:await db.subOrders.findMany({where:{orderId:id},orderBy:{id:'asc'},select:{id:true,status:true,estimatedDelivery:true,trackingNumber:true}}),stocks:await db.products.findMany({where:{id:{in:[a.id,b.id]}},orderBy:{id:'asc'},select:{id:true,stockQuantity:true,soldCount:true,inventoryRevision:true}}),refunds:await db.refunds.count()})
 const second=process.env.QA_RESCHEDULE_SECONDARY_BASE
 let peer=buyer
 if(second){
  const u=new URL(second);assert(u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname)&&u.origin!==base.origin&&!u.username&&!u.password&&!u.search&&!u.hash)
  peer=session(u.origin);assert.equal((await peer('/api/auth/login',{email:'buyer-buyer-'+tag+'@example.invalid',password:pw})).s,200)
 }
 if(process.env.QA_RESCHEDULE_HISTORICAL_ONLY==='1'){
  assert(second,'Actual previous independent handler required for historical evidence')
  const historicOrder=await place(),before=await state(historicOrder)
  const old=await request(historicOrder,{...intent,requestedDate:invalidDate},peer);assert.equal(old.s,201,JSON.stringify(old.j))
  const row=(await recorded(historicOrder))[0],oldAudit=(await audits(historicOrder))[0],read=await history(historicOrder)
  assert.equal(read.s,200)
  check('genuine previous-handler normalized impossible input stays original historical evidence, not reconstructed as a valid requested calendar day',read.d[0].calendarDateEvidence==='invalid_historical'&&read.d[0].submittedCalendarInput===invalidDate&&read.d[0].requestedCalendarDate===null&&read.d[0].requestedDate===row.requestedDate.toISOString()&&JSON.parse(oldAudit.metadata).requestedDate===invalidDate)
  const norm=row.requestedDate,normalizedDate=[String(norm.getFullYear()).padStart(4,'0'),String(norm.getMonth()+1).padStart(2,'0'),String(norm.getDate()).padStart(2,'0')].join('-')
  const retry=await request(historicOrder,{...intent,requestedDate:normalizedDate})
  check('valid date matching historical normalized timestamp is not falsely asserted as same original intent; existing pending and original audit untouched',retry.s===409&&retry.j.sameIntent===false&&retry.j.existingRequestId===row.id&&(await recorded(historicOrder)).length===1&&await state(historicOrder)===before)
  const noEvidence=await place(),ref=await db.orders.findUniqueOrThrow({where:{id:noEvidence}})
  const legacy=await db.orderReschedules.create({data:{orderId:noEvidence,buyerId:ref.buyerId,requestedDate:new Date(future+'T00:00:00'),window:'morning',status:'pending'}})
  const unknown=await history(noEvidence)
  check('explicit isolated older row without a creation audit retains its stored requested timestamp but original calendar input is honestly unknown',unknown.s===200&&unknown.d[0].id===legacy.id&&unknown.d[0].requestedCalendarDate===null&&unknown.d[0].submittedCalendarInput===null&&unknown.d[0].calendarDateEvidence==='legacy_unknown')
  console.log('HISTORICAL TALLY',checks.length,'passed')
 }else{
 const invalidOrder=await place(),invalidState=await state(invalidOrder)
 const impossible=await request(invalidOrder,{...intent,requestedDate:invalidDate})
 const invalidUnchanged=await state(invalidOrder)===invalidState
 const duplicateOrder=await place(true),snapshot=await state(duplicateOrder)
 const twice=await Promise.all([request(duplicateOrder,intent,buyer),request(duplicateOrder,intent,peer)])
 const duplicateRows=await recorded(duplicateOrder),duplicateAudits=await audits(duplicateOrder),duplicateNotices=await notices(duplicateOrder)
 const duplicateUnchanged=await state(duplicateOrder)===snapshot
 if(process.env.QA_EXPECT_OLD_RESCHEDULE==='1'){
  const invalidRows=await recorded(invalidOrder),invalidAudits=await audits(invalidOrder)
  check('old actual ordinary request accepts impossible February 30, persists normalized different date and original impossible audit input',impossible.s===201&&invalidRows.length===1&&invalidRows[0].requestedDate.getMonth()===2&&JSON.parse(invalidAudits[0].metadata).requestedDate===invalidDate)
  const attempts=[{statuses:twice.map(r=>r.s),rows:duplicateRows.length,audits:duplicateAudits.length,notices:duplicateNotices.length}]
  for(let n=0;n<2&&!attempts.some(r=>r.rows>1||r.statuses.includes(500));n++){
   const anotherOrder=await place(true)
   const pair=await Promise.all([request(anotherOrder,intent,buyer),request(anotherOrder,intent,peer)])
   attempts.push({statuses:pair.map(r=>r.s),rows:(await recorded(anotherOrder)).length,audits:(await audits(anotherOrder)).length,notices:(await notices(anotherOrder)).length})
  }
  const race=attempts.some(r=>r.rows>1||r.statuses.includes(500))
  console.log('OBSERVED PRIOR CONCURRENCY',JSON.stringify({race,attempts}))
  check('actual prior same-intent two-tab requests exercise existing one-pending path and durable supplier notices',attempts.every(r=>r.statuses.includes(201)&&r.rows>=1&&r.audits===r.rows&&r.notices===r.rows*2))
  check('baseline requests are nonbinding records; original shipment/financial state not changed',duplicateUnchanged&&invalidUnchanged)
  console.log('BASELINE TALLY',checks.length,'passed')
 }else{
  check('impossible February30 returns clear400 before any request/audit/notice or delivery/financial state mutation',impossible.s===400&&/calendar/i.test(impossible.j.error??'')&&(await recorded(invalidOrder)).length===0&&(await notices(invalidOrder)).length===0&&invalidUnchanged)
  assert.equal(duplicateRows.length,1)
  const winner=twice.find(r=>r.s===201),conflict=twice.find(r=>r.s===409)
  check('two ordinary same-intent requests across independent processes commit exactly one pending row, one audit, one durable notice per actual supplier',winner&&conflict&&conflict.j.sameIntent===true&&conflict.j.existingRequestId===winner.d.id&&duplicateRows[0].id===winner.d.id&&duplicateAudits.length===1&&duplicateNotices.length===2&&new Set(duplicateNotices.map(n=>n.userId)).size===2&&duplicateNotices.every(n=>n.body.includes('pending request, not a confirmed delivery date'))&&winner.j.noticeCount===2&&duplicateUnchanged,twice.map(r=>r.s))
  const exact=await request(duplicateOrder,intent,peer),different=await request(duplicateOrder,{...intent,requestedDate:another,window:'afternoon'},peer)
  check('existing 409 pending contract preserved: exact ordinary retry names actual prior pending ID, changed request is not treated as same or applied',exact.s===409&&exact.j.sameIntent===true&&exact.j.data.status==='pending'&&exact.j.existingRequestId===winner.d.id&&different.s===409&&different.j.sameIntent===false&&different.j.existingRequestId===winner.d.id&&(await recorded(duplicateOrder)).length===1&&(await notices(duplicateOrder)).length===2&&(await audits(duplicateOrder)).length===1)
  const buyerView=await history(duplicateOrder),adminView=await history(duplicateOrder,admin)
  check('actual fresh requested calendar day and pending unconfirmed status agree across POST acknowledgment, buyer and admin request history, no invented applied date',[winner.d,buyerView.d[0],adminView.d[0]].every(row=>row.requestedCalendarDate===future&&row.submittedCalendarInput===future&&row.calendarDateEvidence==='recorded'&&row.status==='pending'&&row.confirmationStatus==='not_confirmed')&&winner.j.message.includes('has not been changed or confirmed')&&JSON.parse(duplicateAudits[0].metadata).requestedDate===future&&await state(duplicateOrder)===snapshot)
  const prior=await state(invalidOrder),valid=await request(invalidOrder,intent)
  check('a genuine valid future calendar request after typo remains allowed, with one durable notice and no delivery change',valid.s===201&&valid.d.requestedCalendarDate===future&&valid.d.status==='pending'&&valid.j.noticeCount===1&&(await recorded(invalidOrder)).length===1&&(await notices(invalidOrder)).length===1&&await state(invalidOrder)===prior)
  const closed=await place(),closedRow=await db.orders.findUniqueOrThrow({where:{id:closed}})
  const payment=await buyer('/api/orders/'+closed+'/payment-submit',{method:'bank_transfer',transactionId:'QA-'+randomUUID(),amount:closedRow.totalAmount});assert.equal(payment.s,201)
  assert.equal((await admin('/api/admin/payments/'+payment.d.paymentId+'/verify',{action:'verify'})).s,200)
  for(const status of ['confirmed','packed','shipped','delivered'])assert.equal((await seller('/api/supplier/orders/'+closed,{status,...(status==='shipped'?{trackingNumber:'QA-'+randomUUID()}: {})},'PATCH')).s,200)
  const closedBefore=await state(closed),final=await request(closed,intent)
  check('existing actual fully delivered shipment cannot be rescheduled; no new request or notice',final.s===409&&/delivered\/closed/.test(final.j.error??'')&&(await recorded(closed)).length===0&&(await notices(closed)).length===0&&await state(closed)===closedBefore)
  const today=new Date(),day=[String(today.getFullYear()).padStart(4,'0'),String(today.getMonth()+1).padStart(2,'0'),String(today.getDate()).padStart(2,'0')].join('-')
  const pending=await place(),todayResponse=await request(pending,{...intent,requestedDate:day},peer)
  check('existing future-day cutoff retained, today is not silently accepted as reschedule',todayResponse.s===400&&/future date/.test(todayResponse.j.error??'')&&(await recorded(pending)).length===0)
  console.log('TALLY',checks.length,'passed')
 }
 }
}catch(error){console.error('ORDER RESCHEDULE REQUEST STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
