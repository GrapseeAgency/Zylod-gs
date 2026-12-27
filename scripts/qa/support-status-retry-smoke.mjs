// Ordinary support status recording/retry after actual newer decisions, disposable in-app only.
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
 const bTicket=await buyer('/api/support/tickets',{category:'order_issue',subject:'Actual linked order state question',description:'Local disposable support status clarification.',priority:'high',relatedOrderId:placed.d.orderId})
 const sTicket=await seller('/api/supplier/support',{category:'orders',subject:'Actual supplier support state question',description:'Local disposable support status clarification.',priority:'urgent'})
 assert.equal(bTicket.s,201);assert.equal(sTicket.s,201)
 const bid=bTicket.d.id,sid=sTicket.d.id,bPath='/api/support/tickets/'+bid,sPath='/api/supplier/support/'+sid
 const bKey=randomUUID(),sKey=randomUUID()
 const change=(ss,path,status,key)=>ss(path,{status},'PATCH',key?{'Idempotency-Key':key}:{})
 const stateB=()=>db.supportTickets.findUniqueOrThrow({where:{id:bid}}),stateS=()=>db.sellerSupportTickets.findUniqueOrThrow({where:{id:sid}})
 const notices=()=>db.notifications.findMany({where:{relatedEntityId:{in:[bid,sid]}},orderBy:{id:'asc'}})
 async function awaitNotices(n){for(let i=0;i<12&&(await notices()).length<n;i++)await new Promise(r=>setTimeout(r,100))}
 const old=process.env.QA_EXPECT_OLD_SUPPORT_STATUS==='1'
 let peer=admin
 const second=process.env.QA_SUPPORT_STATUS_SECONDARY_BASE
 if(second&&!old){
  const u=new URL(second);assert(u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname)&&u.pathname==='/'&&u.origin!==base.origin&&!u.username&&!u.password&&!u.search&&!u.hash)
  peer=session(u.origin);assert.equal((await peer('/api/auth/login',{email:'admin-admin-'+tag+'@example.invalid',password:pw})).s,200)
 }
 const pairB=old?[await change(admin,bPath,'resolved',bKey)]:await Promise.all([change(admin,bPath,'resolved',bKey),change(peer,bPath,'resolved',bKey)])
 const pairS=old?[await change(admin,sPath,'resolved',sKey)]:await Promise.all([change(admin,sPath,'resolved',sKey),change(peer,sPath,'resolved',sKey)])
 const bFirst=old?pairB[0]:pairB.find(r=>r.s===200&&r.j.replayed===false),sFirst=old?pairS[0]:pairS.find(r=>r.s===200&&r.j.replayed===false)
 assert(bFirst&&sFirst,JSON.stringify({buyer:pairB.map(r=>r.s),seller:pairS.map(r=>r.s)}))

 assert.equal(bFirst.s,200);assert.equal(sFirst.s,200);await awaitNotices(1)
 const firstB=await stateB(),firstS=await stateS(),firstNotices=await notices()
 await new Promise(r=>setTimeout(r,30))
 const bSame=await change(peer,bPath,'resolved',bKey),sSame=await change(peer,sPath,'resolved',sKey)
 assert.equal(bSame.s,200);assert.equal(sSame.s,200);await awaitNotices(old?2:1)
 const sameB=await stateB(),sameS=await stateS(),sameNotices=await notices()
 const auditRows=()=>db.auditLogs.findMany({where:{action:{in:['buyer_support_status_recorded','seller_support_status_recorded']}},orderBy:{id:'asc'}})
 const beforeNoopAudits=await auditRows()
 let bUnkeyed,sUnkeyed,bNoop,sNoop,afterUnkeyedAudits,afterNoopAudits
 if(!old){
  bUnkeyed=await change(admin,bPath,'resolved',null);sUnkeyed=await change(admin,sPath,'resolved',null)
  afterUnkeyedAudits=await auditRows()
  bNoop=await change(admin,bPath,'resolved',randomUUID());sNoop=await change(admin,sPath,'resolved',randomUUID())
  afterNoopAudits=await auditRows()
 }
 const reopenedB=await change(buyer,bPath,'open',randomUUID()),reopenedS=await change(admin,sPath,'open',randomUUID())
 assert.equal(reopenedB.s,200);assert.equal(reopenedS.s,200);await awaitNotices(old?3:2)
 const openB=await stateB(),openS=await stateS(),openNotices=await notices()
 const noMutation=async()=>JSON.stringify({b:await stateB(),s:await stateS(),notices:await notices(),audits:await db.auditLogs.findMany({orderBy:{id:'asc'}}),commerce:await commerce()})
 const beforeDelayed=await noMutation()
 const bDelayed=await change(admin,bPath,'resolved',bKey),sDelayed=await change(admin,sPath,'resolved',sKey)
 assert.equal(bDelayed.s,200);assert.equal(sDelayed.s,200);await awaitNotices(old?4:2)
 const delayedB=await stateB(),delayedS=await stateS()
 if(old){
  check('prior ordinary same explicit resolution re-records seller resolvedAt and duplicates actual status notice, and buyer unchanged status updates activity timestamp',firstB.status==='resolved'&&firstS.status==='resolved'&&firstNotices.length===1&&sameB.updatedAt>firstB.updatedAt&&sameS.resolvedAt>firstS.resolvedAt&&sameNotices.length===2&&sameNotices.every(n=>n.relatedEntityId===sid))
  check('prior delayed same explicit resolution after real later buyer/admin reopen overwrites both newer actual open states and creates another seller decision notice',openB.status==='open'&&openS.status==='open'&&openNotices.length===3&&delayedB.status==='resolved'&&delayedS.status==='resolved'&&delayedS.resolvedAt>sameS.resolvedAt&&(await notices()).length===4)
  console.log('BASELINE TALLY',checks.length,'passed')
 }else{
  const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
  check('actual two-process same-intent resolutions produce one real original transition receipt each, seller true recorded resolution timestamp and exactly existing seller state notice, no buyer notice',pairB.find(r=>r.s===200&&r.j.replayed&&equal(r.j.statusReceipt,bFirst.j.statusReceipt))&&pairS.find(r=>r.s===200&&r.j.replayed&&equal(r.j.statusReceipt,sFirst.j.statusReceipt))&&bFirst.j.replayed===false&&sFirst.j.replayed===false&&bFirst.j.statusReceipt.fromStatus==='open'&&sFirst.j.statusReceipt.fromStatus==='open'&&bFirst.j.statusReceipt.status==='resolved'&&sFirst.j.statusReceipt.status==='resolved'&&bFirst.j.statusReceipt.changed===true&&sFirst.j.statusReceipt.changed===true&&sFirst.j.statusReceipt.resolvedAt===firstS.resolvedAt.toISOString()&&firstNotices.length===1&&firstNotices[0].relatedEntityId===sid)
  check('exact repeated same key status resolution recovers original immutable receipt and actual rows unchanged; no timestamp reset or new notice',bSame.j.replayed===true&&sSame.j.replayed===true&&equal(bSame.j.statusReceipt,bFirst.j.statusReceipt)&&equal(sSame.j.statusReceipt,sFirst.j.statusReceipt)&&equal(firstB,sameB)&&equal(firstS,sameS)&&sameNotices.length===1&&beforeNoopAudits.length===2)
  check('same-state unkeyed action is true no-op without audit/notice; deliberately new keyed same-state receipt truthfully records changed false without timestamp reset',bUnkeyed.s===200&&sUnkeyed.s===200&&equal(bUnkeyed.d,bFirst.d)&&equal(sUnkeyed.d,sFirst.d)&&!bUnkeyed.j.statusReceipt&&!sUnkeyed.j.statusReceipt&&afterUnkeyedAudits.length===2&&bNoop.s===200&&sNoop.s===200&&bNoop.j.statusReceipt.changed===false&&sNoop.j.statusReceipt.changed===false&&equal(bNoop.d,bFirst.d)&&equal(sNoop.d,sFirst.d)&&afterNoopAudits.length===4)
  check('actual deliberate buyer/admin reopen is still supported, seller last actual resolution timestamp remains original historical evidence and only actual seller transition notice is added',openB.status==='open'&&openS.status==='open'&&openS.resolvedAt.toISOString()===firstS.resolvedAt.toISOString()&&reopenedB.j.statusReceipt.changed===true&&reopenedS.j.statusReceipt.changed===true&&openNotices.length===2&&openNotices.every(n=>n.relatedEntityId===sid))
  check('delayed explicit earlier resolution after actual later reopen returns current open state and immutable old resolved receipt, no overwrite/audit/notice/timestamp change',bDelayed.j.replayed===true&&sDelayed.j.replayed===true&&bDelayed.d.status==='open'&&sDelayed.d.status==='open'&&equal(bDelayed.j.statusReceipt,bFirst.j.statusReceipt)&&equal(sDelayed.j.statusReceipt,sFirst.j.statusReceipt)&&equal(delayedB,openB)&&equal(delayedS,openS)&&await noMutation()===beforeDelayed)
  const changedB=await change(admin,bPath,'closed',bKey),changedS=await change(admin,sPath,'closed',sKey)
  check('changed status under same recorded key conflicts with actual original ticket ID and no writes',changedB.s===409&&changedB.j.existingTicketId===bid&&changedS.s===409&&changedS.j.existingTicketId===sid&&await noMutation()===beforeDelayed)
  await new Promise(r=>setTimeout(r,30))
  const deliberateB=await change(admin,bPath,'resolved',randomUUID()),deliberateS=await change(admin,sPath,'resolved',randomUUID())
  const finalB=await stateB(),finalS=await stateS(),finalNotices=await notices(),finalAudits=await auditRows()
  check('deliberate new real resolution after reopen remains valid, creates actual new resolution timestamp and one additional existing seller-only notice',deliberateB.s===200&&deliberateS.s===200&&deliberateB.j.statusReceipt.changed===true&&deliberateS.j.statusReceipt.changed===true&&finalB.status==='resolved'&&finalS.status==='resolved'&&finalS.resolvedAt>firstS.resolvedAt&&deliberateS.j.statusReceipt.resolvedAt===finalS.resolvedAt.toISOString()&&finalNotices.length===3&&finalNotices.every(n=>n.relatedEntityId===sid))
  check('actual status receipt history records all real changes and explicit no-op receipts with original order and no reply/payment/order/stock effects',finalAudits.length===8&&finalAudits.map(a=>JSON.parse(a.metadata)).filter(a=>a.changed===false).length===2&&finalAudits.map(a=>JSON.parse(a.metadata)).filter(a=>a.changed===true).length===6&&finalB.relatedOrderId===placed.d.orderId&&await db.supportTicketMessages.count()===0&&await db.sellerSupportMessages.count()===0&&await commerce()===originalCommerce)
  console.log('TALLY',checks.length,'passed')
 }
}catch(error){console.error('SUPPORT STATUS RETRY STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
