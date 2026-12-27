// Ordinary local in-app support ticket conversations and administrative replies. No external communications.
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
 const bTicket=await buyer('/api/support/tickets',{category:'order_issue',subject:'Actual order-linked local ticket',description:'Disposable buyer procurement question about the actual order.',priority:'high',relatedOrderId:placed.d.orderId})
 const sTicket=await seller('/api/supplier/support',{category:'orders',subject:'Actual seller local support ticket',description:'Disposable seller procurement clarification about fulfillment.',priority:'urgent'})
 assert.equal(bTicket.s,201);assert.equal(sTicket.s,201)
 const bid=bTicket.d.id,sid=sTicket.d.id
 const second=process.env.QA_SUPPORT_REPLY_SECONDARY_BASE
 let buyerPeer=buyer,sellerPeer=seller,adminPeer=admin
 if(second){
  const u=new URL(second);assert(u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname)&&u.pathname==='/'&&u.origin!==base.origin&&!u.username&&!u.password&&!u.search&&!u.hash)
  buyerPeer=session(u.origin);sellerPeer=session(u.origin);adminPeer=session(u.origin)
  for(const [ss,user] of [[buyerPeer,buyerUser],[sellerPeer,sellerUser],[adminPeer,adminUser]])assert.equal((await ss('/api/auth/login',{email:user.email,password:pw})).s,200)
 }
 const bPath='/api/support/tickets/'+bid+'/messages',sPath='/api/supplier/support/'+sid
 const bNote={message:'Buyer adds a specific ordinary order clarification.',attachments:['/local-qa-note-reference']},sNote={message:'Seller adds the actual accompanying shipment question.'}
 const bAdmin={message:'Local admin recorded a buyer support reply.'},sAdmin={message:'Local admin recorded a seller support reply.'}
 const bKey=randomUUID(),sKey=randomUUID(),baKey=randomUUID(),saKey=randomUUID()
 const reply=(ss,path,intent,key)=>ss(path,intent,'POST',key?{'Idempotency-Key':key}:{})
 const ownB=await Promise.all([reply(buyer,bPath,bNote,bKey),reply(buyerPeer,bPath,bNote,bKey)])
 const ownS=await Promise.all([reply(seller,sPath,sNote,sKey),reply(sellerPeer,sPath,sNote,sKey)])
 const bRows=()=>db.supportTicketMessages.findMany({where:{ticketId:bid},orderBy:[{createdAt:'asc'},{id:'asc'}]})
 const sRows=()=>db.sellerSupportMessages.findMany({where:{ticketId:sid},orderBy:[{createdAt:'asc'},{id:'asc'}]})
 const bState=()=>db.supportTickets.findUniqueOrThrow({where:{id:bid}}),sState=()=>db.sellerSupportTickets.findUniqueOrThrow({where:{id:sid}})
 const bOwnState=await bState(),sOwnState=await sState()
 const ownBRows=await bRows(),ownSRows=await sRows()
 const adminB=await Promise.all([reply(admin,bPath,bAdmin,baKey),reply(adminPeer,bPath,bAdmin,baKey)])
 const adminS=await Promise.all([reply(admin,sPath,sAdmin,saKey),reply(adminPeer,sPath,sAdmin,saKey)])
 // Prior versions enqueue notices after the successful reply. Observe only
 // actual local persisted notice rows, not external delivery claims.
 const notices=()=>db.notifications.findMany({where:{relatedEntityId:{in:[bid,sid]}},orderBy:{id:'asc'}})
 for(let n=0;n<12&&(await notices()).length<(process.env.QA_EXPECT_OLD_SUPPORT_REPLIES==='1'?4:2);n++)await new Promise(r=>setTimeout(r,100))
 const afterAdminB=await bState(),afterAdminS=await sState(),adminNotices=await notices()
 const rb=await admin('/api/support/tickets/'+bid,{status:'resolved'},'PATCH'),rs=await admin(sPath,{status:'resolved'},'PATCH')
 assert.equal(rb.s,200);assert.equal(rs.s,200)
 const resolvedB=await bState(),resolvedS=await sState()
 const old=process.env.QA_EXPECT_OLD_SUPPORT_REPLIES==='1'
 for(let n=0;n<12&&(await notices()).length<(old?5:3);n++)await new Promise(r=>setTimeout(r,100))
 const stateFingerprint=async()=>JSON.stringify({buyer:await bState(),seller:await sState(),bMessages:await bRows(),sMessages:await sRows(),notices:await notices(),audit:await db.auditLogs.findMany({orderBy:{id:'asc'}}),commerce:await commerce()})
 const beforeDelayed=await stateFingerprint()
 const repeatedAdminB=await reply(adminPeer,bPath,bAdmin,baKey),repeatedAdminS=await reply(adminPeer,sPath,sAdmin,saKey)
 const laterB=await bState(),laterS=await sState()
 if(old){
  check('prior explicit same-intent normal buyer and seller reply retries create duplicate stored message IDs',ownB.every(r=>r.s===201)&&ownS.every(r=>r.s===201)&&ownBRows.length===2&&ownSRows.length===2&&new Set(ownBRows.map(r=>r.id)).size===2&&new Set(ownSRows.map(r=>r.id)).size===2)
  check('prior own seller ordinary replies do not update thread timestamp despite actual newer persisted messages; buyer thread timestamp advances',sOwnState.updatedAt.toISOString()===sTicket.d.updatedAt&&ownSRows.some(m=>m.createdAt>sOwnState.updatedAt)&&bOwnState.updatedAt.toISOString()!==bTicket.d.updatedAt)
  check('prior exact same explicit admin reply creates duplicate actual messages and notices on each thread',adminB.every(r=>r.s===201)&&adminS.every(r=>r.s===201)&&adminNotices.filter(n=>n.relatedEntityId===bid).length===2&&adminNotices.filter(n=>n.relatedEntityId===sid).length===2&&afterAdminB.status==='in_progress'&&afterAdminS.status==='in_progress')
  check('prior delayed explicit same reply retried after real local resolution creates another message and reopens both resolved tickets',repeatedAdminB.s===201&&repeatedAdminS.s===201&&repeatedAdminB.d.id!==adminB[0].d.id&&repeatedAdminS.d.id!==adminS[0].d.id&&laterB.status==='open'&&laterS.status==='open'&&resolvedB.status==='resolved'&&resolvedS.status==='resolved')
  console.log('BASELINE TALLY',checks.length,'passed')
 }else{
  const pair=(responses,status)=>{const fresh=responses.find(r=>r.s===201),replay=responses.find(r=>r.s===200&&r.j.replayed);return fresh&&replay&&fresh.d.id===replay.d.id&&fresh.j.replayed===false&&fresh.j.replyReceipt.status===status&&JSON.stringify(fresh.j.replyReceipt)===JSON.stringify(replay.j.replyReceipt)&&fresh.j.replyReceipt.id===fresh.d.id&&fresh.j.replyReceipt.createdAt===fresh.d.createdAt}
  check('normal buyer and seller two-process explicit same-intent replies create one actual message per thread with immutable reply receipts',pair(ownB,'open')&&pair(ownS,'open')&&ownBRows.length===1&&ownSRows.length===1&&ownBRows[0].senderId===buyerUser.id&&ownSRows[0].senderId===sellerUser.id&&ownBRows[0].attachments===JSON.stringify(bNote.attachments),[ownB.map(r=>r.s),ownS.map(r=>r.s)])
  check('actual seller own reply updates thread activity to its stored message timestamp, same as existing buyer status semantics',sOwnState.updatedAt.toISOString()===ownSRows[0].createdAt.toISOString()&&sOwnState.updatedAt.toISOString()!==sTicket.d.updatedAt&&bOwnState.updatedAt.toISOString()===ownBRows[0].createdAt.toISOString()&&sOwnState.status==='open'&&bOwnState.status==='open')
  const bFresh=adminB.find(r=>r.s===201),sFresh=adminS.find(r=>r.s===201)
  check('normal same-intent admin retries create exactly one actual reply and durable existing notice on each rail, assigned/status policy preserved',pair(adminB,'in_progress')&&pair(adminS,'in_progress')&&adminNotices.filter(n=>n.relatedEntityId===bid&&n.userId===buyerUser.id&&n.body===bAdmin.message).length===1&&adminNotices.filter(n=>n.relatedEntityId===sid&&n.userId===sellerUser.id&&n.body===sAdmin.message).length===1&&adminNotices.length===2&&afterAdminB.assignedTo===adminUser.id&&afterAdminB.status==='in_progress'&&afterAdminS.status==='in_progress')
  check('delayed exact keyed admin reply after actual local resolution returns real prior message and original in_progress receipt plus current resolved ticket state, no reopen or timestamp/audit/notice changes',repeatedAdminB.s===200&&repeatedAdminB.j.replayed&&repeatedAdminB.d.id===bFresh.d.id&&JSON.stringify(repeatedAdminB.j.replyReceipt)===JSON.stringify(bFresh.j.replyReceipt)&&repeatedAdminB.j.ticketState.status==='resolved'&&repeatedAdminS.s===200&&repeatedAdminS.j.replayed&&repeatedAdminS.d.id===sFresh.d.id&&JSON.stringify(repeatedAdminS.j.replyReceipt)===JSON.stringify(sFresh.j.replyReceipt)&&repeatedAdminS.j.ticketState.status==='resolved'&&laterB.status==='resolved'&&laterS.status==='resolved'&&await stateFingerprint()===beforeDelayed)
  const changedB=await reply(buyerPeer,bPath,{...bNote,attachments:['/local-different-reference']},bKey),changedS=await reply(sellerPeer,sPath,{message:'Different actual seller reply.'},sKey)
  check('changed bound actual attachment or message text under the same key is a 409 with actual original message ID and no side effect',changedB.s===409&&changedB.j.existingMessageId===ownBRows[0].id&&changedS.s===409&&changedS.j.existingMessageId===ownSRows[0].id&&await stateFingerprint()===beforeDelayed)
  const newB=await reply(admin,bPath,bAdmin,randomUUID()),newS=await reply(admin,sPath,sAdmin,randomUUID())
  check('deliberate new reply key with identical content remains a real distinct admin reply and follows existing actual reopen policy',newB.s===201&&newS.s===201&&newB.d.id!==bFresh.d.id&&newS.d.id!==sFresh.d.id&&newB.j.ticketState.status==='open'&&newS.j.ticketState.status==='open'&&(await bState()).status==='open'&&(await sState()).status==='open')
  const unkeyedB=await reply(buyer,bPath,bNote,null),unkeyedS=await reply(seller,sPath,sNote,null)
  check('deliberate unkeyed same-content messages remain distinct actual records; no automatic content deduplication',unkeyedB.s===201&&unkeyedS.s===201&&unkeyedB.d.id!==ownBRows[0].id&&unkeyedS.d.id!==ownSRows[0].id&&(await bRows()).length===4&&(await sRows()).length===4&&!unkeyedB.j.replyReceipt&&!unkeyedS.j.replyReceipt)
  const bDetail=await buyer('/api/support/tickets/'+bid),sDetail=await seller(sPath),bList=await buyer('/api/support/tickets'),sList=await seller('/api/supplier/support')
  const bStored=await bRows(),sStored=await sRows(),audits=await db.auditLogs.findMany({where:{action:{in:['buyer_support_reply_created','seller_support_reply_created']}}})
  check('actual conversation and existing list projections retain exact message IDs, sender, timestamps/count and original linked order; receipt audit does not duplicate body/attachment; commerce unchanged',bDetail.s===200&&sDetail.s===200&&bDetail.d.relatedOrderId===placed.d.orderId&&bDetail.d.messages.length===4&&sDetail.d.messages.length===4&&bList.d.find(t=>t.id===bid)._count.messages===4&&sList.d.find(t=>t.id===sid).messageCount===4&&sList.d.find(t=>t.id===sid).lastMessage.message===sNote.message&&bDetail.d.messages.every(m=>bStored.some(x=>x.id===m.id&&x.senderType===m.senderType&&x.createdAt.toISOString()===m.createdAt))&&sDetail.d.messages.every(m=>sStored.some(x=>x.id===m.id&&x.senderRole===m.senderRole&&x.createdAt.toISOString()===m.createdAt))&&audits.length===6&&audits.every(a=>{const m=JSON.parse(a.metadata);return !Object.hasOwn(m,'message')&&!Object.hasOwn(m,'attachments')&&m.replyReceipt.id===a.entityId})&&await commerce()===originalCommerce)
  console.log('TALLY',checks.length,'passed')
 }
}catch(error){console.error('SUPPORT REPLY RETRY STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
