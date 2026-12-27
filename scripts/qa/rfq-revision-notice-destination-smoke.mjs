// Actual private RFQ revision notice destination for existing quote and request lifecycle, disposable local.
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
 const p=await listing(seller,'actual revision target box',[],{unit:'box'}),pack=await listing(seller,'actual revision target bundle',[],{unit:'pcs',bundleSize:25})
 const basketLines=[{productId:p.id,quantity:2,unit:'box'},{productId:pack.id,quantity:2,unit:'bundle'}]
 async function quoted(){const request=await createRfq({basketLines});const prices=request.items.map(i=>({requestItemId:i.id,pricePerUnit:i.unit==='box'?10:20}));const proposal=await quote(seller,request.id,{lines:prices});assert.equal(proposal.s,201,JSON.stringify(proposal.j));return {request,q:proposal.d,packId:request.items.find(i=>i.unit==='bundle').id}}
 const {request,q,packId}=await quoted()
 const url=(offer)=>'/api/rfq/'+request.id+'/quotes/'+offer.id+'/revision-request'
 const buyerUser=await db.users.findUniqueOrThrow({where:{email:'buyer-buyer-'+tag+'@example.invalid'}}),sellerUser=await db.users.findUniqueOrThrow({where:{email:'supplier-seller-'+tag+'@example.invalid'}})
 const originalCommerce=JSON.stringify({products:await db.products.findMany({orderBy:{id:'asc'}}),orders:await db.orders.count(),payments:await db.payments.count(),escrow:await db.escrowAccounts.count()})
 const first=await buyer(url(q),{expectedRevision:q.revision,note:'Actual private revision note.',targets:[{requestItemId:packId,targetPricePerUnit:12.34}]})
 assert.equal(first.s,201,JSON.stringify(first.j))
 const sellerList=await seller('/api/notifications?limit=50'),requested=sellerList.d.find(n=>n.relatedId===request.id&&n.title==='Buyer requested a quote revision')
 assert(requested)
 const wrongSeller=await seller('/api/supplier/support/'+request.id),rightSeller=await seller('/api/supplier/rfqs/'+request.id)
 const decline=await seller(url(q),{action:'decline',expectedRevision:q.revision,note:'Actual private reply.'},'PATCH');assert.equal(decline.s,200)
 const buyerDecline=await buyer('/api/notifications?limit=50'),declined=buyerDecline.d.find(n=>n.relatedId===request.id&&n.title==='Supplier declined your revision request');assert(declined)
 const wrongBuyer=await buyer('/api/support/tickets/'+request.id),rightBuyer=await buyer('/api/rfq/'+request.id)
 const rev2=await quote(seller,request.id,{expectedRevision:q.revision,lines:q.lines.map(l=>({requestItemId:l.requestItemId,pricePerUnit:l.pricePerUnit+1}))})
 assert.equal(rev2.s,201,JSON.stringify(rev2.j))
 const follow=await buyer(url(rev2.d),{expectedRevision:rev2.d.revision,note:'Actual later private note.'});assert.equal(follow.s,201)
 const answer=await quote(seller,request.id,{expectedRevision:rev2.d.revision,lines:rev2.d.lines.map(l=>({requestItemId:l.requestItemId,pricePerUnit:l.pricePerUnit+1}))})
 assert.equal(answer.s,201,JSON.stringify(answer.j))
 const buyerAnswer=await buyer('/api/notifications?limit=50'),revised=buyerAnswer.d.find(n=>n.relatedId===request.id&&n.title==='Supplier revised your quote');assert(revised)
 const actualRows=()=>db.notifications.findMany({where:{relatedEntityId:request.id},orderBy:{id:'asc'}})
 if(process.env.QA_EXPECT_OLD_RFQ_REVISION_NOTICE==='1'){
  check('prior actual private revision-request notice for the normal quoting seller carries only RFQ id as system target; existing generic support detail 404 while real own RFQ detail200 and actual revision request exists',requested.type==='system'&&!requested.rfqRevisionTarget&&!requested.rfqOutcome&&wrongSeller.s===404&&rightSeller.s===200&&rightSeller.d.myQuote.revisionRequest.id===first.d.id)
  check('prior actual buyer decline and revised-sheet notices likewise carry RFQ id as generic system target, wrong ticket detail404 while real own RFQ detail200 and actual exact response revision exists',declined.type==='system'&&revised.type==='system'&&!declined.rfqRevisionTarget&&!revised.rfqRevisionTarget&&wrongBuyer.s===404&&rightBuyer.s===200&&(await detail(request.id)).quotes[0].revision===answer.d.revision)
  console.log('BASELINE TALLY',checks.length,'passed')
 }else{
  const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
  const target=(row,event,offer,revisionId)=>row?.rfqRevisionTarget?.evidence==='recorded'&&row.rfqRevisionTarget.rfqId===request.id&&row.rfqRevisionTarget.quoteId===offer.id&&row.rfqRevisionTarget.revision===offer.revision&&row.rfqRevisionTarget.revisionRequestId===revisionId&&row.rfqRevisionTarget.event===event
  const rawRows=await actualRows()
  check('actual current buyer revision request notice gives legitimate quoting seller exact RFQ, quote, revision and request identity; existing own RFQ detail resolves instead of wrong support detail',target(requested,'requested',q,first.d.id)&&requested.type==='system'&&wrongSeller.s===404&&rightSeller.s===200&&rightSeller.d.myQuote.revisionRequest.id===first.d.id&&!requested.rfqOutcome)
  check('actual current decline and later revised complete quote notice give buyer exact corresponding quote/revision/request and event; actual buyer RFQ detail resolves',target(declined,'declined',q,first.d.id)&&target(revised,'revised',answer.d,follow.d.id)&&wrongBuyer.s===404&&rightBuyer.s===200&&(await detail(request.id)).quotes[0].revision===answer.d.revision)
  const laterSeller=(await seller('/api/notifications?limit=50')).d.find(n=>n.relatedId===request.id&&n.rfqRevisionTarget?.revisionRequestId===follow.d.id)
  check('actual repeated later distinct buyer revision request records its own exact original reviewed revision; all four original notices retain same recipients/count and no private target prices or notes are exposed',target(laterSeller,'requested',rev2.d,follow.d.id)&&rawRows.length===4&&rawRows.filter(r=>r.userId===sellerUser.id).length===2&&rawRows.filter(r=>r.userId===buyerUser.id).length===2&&rawRows.every(r=>r.relatedRfqRevisionRequestId&&r.relatedQuoteId===q.id&&r.relatedQuoteDecision===null)&&[requested,declined,revised,laterSeller].every(n=>equal(Object.keys(n.rfqRevisionTarget).sort(),['event','evidence','quoteId','revision','revisionRequestId','rfqId'].sort())&&!n.message.includes('Actual private revision note')&&!n.message.includes('Actual private reply')&&!n.message.includes('12.34')))
  const countBefore=await db.notifications.count(),requestedDetail=await seller('/api/notifications/'+requested.id),declinedDetail=await buyer('/api/notifications/'+declined.id),revisedDetail=await buyer('/api/notifications/'+revised.id)
  check('actual notification detail has the same exact recorded context and existing mark-read behavior, no new notices',target(requestedDetail.d,'requested',q,first.d.id)&&target(declinedDetail.d,'declined',q,first.d.id)&&target(revisedDetail.d,'revised',answer.d,follow.d.id)&&[requestedDetail,declinedDetail,revisedDetail].every(r=>r.s===200&&r.d.isRead===true)&&await db.notifications.count()===countBefore)
  const award=await accept(request.id,answer.d);assert.equal(award.s,200,JSON.stringify(award.j))
  const awardNotice=(await seller('/api/notifications?limit=50')).d.find(n=>n.relatedId===request.id&&n.rfqOutcome?.reason==='accepted')
  check('existing actual RFQ outcome remains separately exact with same quote/revision and does not become a revision notice; no new order',awardNotice&&awardNotice.rfqOutcome.quoteId===answer.d.id&&awardNotice.rfqOutcome.revision===answer.d.revision&&awardNotice.rfqRevisionTarget===null&&await db.orders.count()===0)
  const support=await buyer('/api/support/tickets',{category:'general',subject:'Actual unrelated support conversation',description:'Disposable ordinary support clarification.'})
  assert.equal(support.s,201);assert.equal((await admin('/api/support/tickets/'+support.d.id+'/messages',{message:'Actual local support response.'})).s,201)
  const supportNotice=(await buyer('/api/notifications?limit=50')).d.find(n=>n.relatedId===support.d.id)
  check('existing normal support system notice remains actual ticket destination, not misclassified RFQ or service target',supportNotice&&supportNotice.rfqRevisionTarget===null&&supportNotice.serviceTarget===null&&(await buyer('/api/support/tickets/'+support.d.id)).s===200)
  const previous=process.env.QA_RFQ_REVISION_NOTICE_PREVIOUS_BASE
  if(previous){
   const u=new URL(previous);assert(u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname)&&u.pathname==='/'&&u.origin!==base.origin&&!u.username&&!u.password&&!u.search&&!u.hash)
   const oldBuyer=session(u.origin),oldSeller=session(u.origin)
   assert.equal((await oldBuyer('/api/auth/login',{email:buyerUser.email,password:pw})).s,200)
   assert.equal((await oldSeller('/api/auth/login',{email:sellerUser.email,password:pw})).s,200)
   const earlier=await quoted(),legacyPath='/api/rfq/'+earlier.request.id+'/quotes/'+earlier.q.id+'/revision-request'
   assert.equal((await oldBuyer(legacyPath,{expectedRevision:earlier.q.revision,note:'Authentic earlier private revision.'})).s,201)
   assert.equal((await oldSeller(legacyPath,{action:'decline',expectedRevision:earlier.q.revision},'PATCH')).s,200)
   const oldRows=()=>db.notifications.findMany({where:{relatedEntityId:earlier.request.id},orderBy:{id:'asc'}}),beforeLegacy=await oldRows(),oldCount=await db.notifications.count()
   const oldS=(await seller('/api/notifications?limit=50')).d.find(n=>n.relatedId===earlier.request.id),oldB=(await buyer('/api/notifications?limit=50')).d.find(n=>n.relatedId===earlier.request.id)
   check('actual previous-handler untyped notices recover only unique actual participant RFQ request reference from existing revision evidence, no guessed exact historical quote/event/revision and no rewrite',beforeLegacy.length===2&&beforeLegacy.every(n=>n.relatedQuoteId===null&&n.relatedRfqRevisionRequestId===null&&n.relatedRfqRevisionEvent===null)&&equal(oldS.rfqRevisionTarget,{rfqId:earlier.request.id,evidence:'legacy_exact_request'})&&equal(oldB.rfqRevisionTarget,{rfqId:earlier.request.id,evidence:'legacy_exact_request'})&&equal(await oldRows(),beforeLegacy)&&await db.notifications.count()===oldCount)
  }
  const unknown=await db.notifications.create({data:{userId:buyerUser.id,type:'system',relatedEntityId:'local-historical-unknown-rfq-'+tag,title:'Buyer requested a quote revision',body:'Disposable historical record with no actual RFQ.'}})
  const unknownView=(await buyer('/api/notifications?limit=50')).d.find(n=>n.id===unknown.id)
  check('unmatched historical system notice is not guessed from title, no order, stock, payment or escrow movement by revision notification targeting',unknownView&&unknownView.rfqRevisionTarget===null&&unknownView.relatedId===unknown.relatedEntityId&&JSON.stringify({products:await db.products.findMany({orderBy:{id:'asc'}}),orders:await db.orders.count(),payments:await db.payments.count(),escrow:await db.escrowAccounts.count()})===originalCommerce)
  console.log('TALLY',checks.length,'passed',previous?'with authentic prior handler':'')
 }
}catch(error){console.error('RFQ REVISION NOTICE DESTINATION STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
