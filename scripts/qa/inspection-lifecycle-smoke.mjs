// Actual local inspection creation, booking, report and finding records (no real provider).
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



 const p=await listing(seller,'inspection lot',[],{unit:'kg',moq:1,stockQuantity:30})
 const order=await buyer('/api/orders/create-direct',{productId:p.id,quantity:2,shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true})
 assert.equal(order.s,201,JSON.stringify(order.j));const orderId=order.d.orderId
 const request=(note,inspectorType='self')=>buyer('/api/inspections',{orderId,inspectorType,note})
 const req=await request('Buyer asks to measure packaging and moisture.','third_party');assert.equal(req.s,201,JSON.stringify(req.j))
 const id=req.d.inspectionId,act=(body)=>admin('/api/inspections/'+id,body,'PATCH')
 const buyerRead=async id=>(await buyer('/api/inspections')).d.inspections.find(r=>r.id===id)
 const adminRead=async id=>(await admin('/api/admin/inspections')).d.inspections.find(r=>r.id===id)
 const b=await buyerRead(id),a=await adminRead(id)
 check('the actual buyer request and inspection intent appears verbatim on both existing histories before booking',b.requestNote==='Buyer asks to measure packaging and moisture.'&&a.requestNote===b.requestNote&&b.status==='pending'&&b.inspectorType==='third_party'&&b.scheduledAt===null)
 const nullTime=await act({action:'schedule',scheduledAt:null})
 const invalid=await act({action:'schedule',scheduledAt:'not a datetime'})
 check('null or invalid booking time cannot create an epoch or fabricated slot',nullTime.s===400&&invalid.s===400&&(await buyerRead(id)).status==='pending'&&(await buyerRead(id)).scheduledAt===null)
 const when=new Date(Date.now()+86400000).toISOString()
 const scheduled=await act({action:'schedule',scheduledAt:when,note:'Admin recorded the proposed sample check slot.'})
 assert.equal(scheduled.s,200,JSON.stringify(scheduled.j))
 check('actual recorded datetime and scheduling note survive both participant reads without claiming an external agency',scheduled.d.inspection.scheduledAt===when&&(await buyerRead(id)).scheduleNote==='Admin recorded the proposed sample check slot.'&&(await adminRead(id)).scheduledAt===when)
 const noReport=await act({action:'complete'})
 check('a report-less completion does not claim inspection success',noReport.s===400&&(await buyerRead(id)).status==='scheduled')
 const report='https://reports.example.invalid/disposable-sample-report.pdf'
 const c=await act({action:'complete',reportUrl:report,note:'Recorded observations; no mandatory quality conclusion.'});assert.equal(c.s,200)
 const done=await buyerRead(id),notices=await db.notifications.findMany({where:{relatedEntityId:id}})
 check('report registration preserves location, completion timestamp and observations but never invents a passed quality verdict',done.status==='completed'&&done.reportUrl===report&&done.completedAt&&done.completionNote==='Recorded observations; no mandatory quality conclusion.'&&notices.some(n=>n.title.startsWith('Inspection completed'))&&!notices.some(n=>n.title.startsWith('Inspection passed')))
 const failed=await request('Inspect a different agreed lot.');assert.equal(failed.s,201)
 const failId=failed.d.inspectionId,failAct=body=>admin('/api/inspections/'+failId,body,'PATCH')
 assert.equal((await failAct({action:'schedule',scheduledAt:when})).s,200)
 check('failed outcome requires an actual finding', (await failAct({action:'fail',note:'  '})).s===400&&(await buyerRead(failId)).status==='scheduled')
 const finding='Sample dimensions exceeded the agreed tolerance.'
 const fail=await failAct({action:'fail',note:finding});assert.equal(fail.s,200,JSON.stringify(fail.j))
 check('an actual failed inspection retains its own finding in buyer and admin history, not solely in a notification',(await buyerRead(failId)).failureReason===finding&&(await adminRead(failId)).failureReason===finding&&(await buyerRead(failId)).completedAt&&!(await buyerRead(failId)).reportUrl)
 // Reproduce the historical audit-only format from real existing events (disposable fixture).
 await db.inspectionRequests.update({where:{id},data:{requestNote:null,scheduleNote:null,completionNote:null}})
 await db.inspectionRequests.update({where:{id:failId},data:{failureReason:null}})
 check('older audit-only notes are recoverable from unique real matching stage events without changing rows',(await buyerRead(id)).requestNote===b.requestNote&&(await adminRead(id)).scheduleNote==='Admin recorded the proposed sample check slot.'&&(await buyerRead(id)).completionNote===done.completionNote&&(await buyerRead(failId)).failureReason===finding&&(await db.inspectionRequests.findUniqueOrThrow({where:{id}})).requestNote===null)
 const secondary=process.env.QA_INSPECTION_SECONDARY_BASE
 let peer=buyer,peerAdmin=admin
 if(secondary){
  const u=new URL(secondary);assert(u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname)&&u.pathname==='/'&&!u.username&&!u.password&&!u.search&&!u.hash&&u.origin!==base.origin)
  peer=session(u.origin);peerAdmin=session(u.origin)
  assert.equal((await peer('/api/auth/login',{email:'buyer-buyer-'+tag+'@example.invalid',password:pw})).s,200)
  assert.equal((await peerAdmin('/api/auth/login',{email:'admin-admin-'+tag+'@example.invalid',password:pw})).s,200)
 }
 const race=await Promise.all([buyer,peer,buyer,peer].map(ss=>ss('/api/inspections',{orderId,inspectorType:'self',note:'Ordinary retry for the same order'})))
 const created=race.filter(r=>r.s===201),active=await db.inspectionRequests.findMany({where:{orderId,status:{in:['pending','scheduled']}}})
 check('one active inspection survives simultaneous ordinary duplicate requests even after earlier terminal records',created.length===1&&active.length===1&&race.every(r=>r.s===201||(r.s===409&&r.j.inspectionId===active[0].id))&&await db.auditLogs.count({where:{entityId:active[0].id,action:'inspection_requested'}})===1,race.map(r=>r.s))
 const rid=active[0].id
 const slots=await Promise.all([admin,peerAdmin].map(ss=>ss('/api/inspections/'+rid,{action:'schedule',scheduledAt:when},'PATCH')))
 check('two admin recordings of the same booking produce one status change and audit',slots.filter(r=>r.s===200).length===1&&slots.some(r=>r.s===409)&&await db.auditLogs.count({where:{entityId:rid,action:'inspection_scheduled'}})===1,slots.map(r=>r.s))
 const decisions=await Promise.all([admin('/api/inspections/'+rid,{action:'complete',reportUrl:report},'PATCH'),peerAdmin('/api/inspections/'+rid,{action:'fail',note:finding},'PATCH')])
 const final=await buyerRead(rid)
 check('competing report and fail recordings commit one terminal state/audit; no contradiction between report and finding',decisions.filter(r=>r.s===200).length===1&&decisions.some(r=>r.s===409)&&await db.auditLogs.count({where:{entityId:rid,action:{in:['inspection_completed','inspection_failed']}}})===1&&(final.status==='completed'?final.reportUrl===report&&final.failureReason===null:final.status==='failed'&&final.failureReason===finding&&final.reportUrl===null),decisions.map(r=>r.s))
 const placed=await db.orders.findUniqueOrThrow({where:{id:orderId},include:{subOrders:true,payments:true}})
 check('inspection request/booking/report is separate from the existing order; no fulfillment, payment or reservation side effect',placed.paymentStatus==='unpaid'&&placed.subOrders.every(r=>r.status==='pending')&&placed.payments.every(r=>r.status==='pending')&&await db.orders.count()===1&&(await db.products.findUniqueOrThrow({where:{id:p.id}})).stockQuantity===28)
 console.log('TALLY',checks.length,'passed',secondary?'with independent application processes':'(single app process)')
}catch(error){console.error('INSPECTION LIFECYCLE STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
