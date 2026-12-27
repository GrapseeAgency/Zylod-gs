// Ordinary existing buyer/seller support ticket filing with exact optional retry; no real messages or reports.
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
 const buyerUser=await db.users.findUniqueOrThrow({where:{email:'buyer-buyer-'+tag+'@example.invalid'}}),sellerUser=await db.users.findUniqueOrThrow({where:{email:'supplier-seller-'+tag+'@example.invalid'}})
 const second=process.env.QA_SUPPORT_SECONDARY_BASE
 let buyerPeer=buyer,sellerPeer=seller
 if(second){
  const u=new URL(second);assert(u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname)&&u.origin!==base.origin&&!u.username&&!u.password&&!u.search&&!u.hash)
  buyerPeer=session(u.origin);sellerPeer=session(u.origin)
  assert.equal((await buyerPeer('/api/auth/login',{email:buyerUser.email,password:pw})).s,200)
  assert.equal((await sellerPeer('/api/auth/login',{email:sellerUser.email,password:pw})).s,200)
 }
 const bIntent={category:'order_issue',subject:'Actual linked order support question',description:'Synthetic local buyer asks for actual order delivery clarification.',priority:'high',relatedOrderId:placed.d.orderId}
 const sIntent={category:'orders',subject:'Actual supplier fulfillment support',description:'Synthetic local supplier asks for guidance on this order.',priority:'urgent'}
 const bKey=randomUUID(),sKey=randomUUID()
 const bFile=(ss,intent=bIntent,key=bKey)=>ss('/api/support/tickets',intent,'POST',key?{'Idempotency-Key':key}:{})
 const sFile=(ss,intent=sIntent,key=sKey)=>ss('/api/supplier/support',intent,'POST',key?{'Idempotency-Key':key}:{})
 const buyerPair=await Promise.all([bFile(buyer),bFile(buyerPeer)])
 const sellerPair=await Promise.all([sFile(seller),sFile(sellerPeer)])
 const buyerRows=()=>db.supportTickets.findMany({where:{userId:buyerUser.id},orderBy:{id:'asc'}})
 const sellerRows=()=>db.sellerSupportTickets.findMany({where:{supplierId:p.supplierId},orderBy:{id:'asc'}})
 const sellerAudits=()=>db.auditLogs.findMany({where:{actorId:sellerUser.id,action:'seller_support_ticket_created',entityType:'sellerSupportTickets'},orderBy:{id:'asc'}})
 const br=await buyerRows(),sr=await sellerRows(),sa=await sellerAudits()
 if(process.env.QA_EXPECT_OLD_SUPPORT_RETRY==='1'){
  check('prior ordinary same explicit-key buyer order support retry creates duplicate actual linked open tickets',buyerPair.every(r=>r.s===201)&&br.length===2&&br.every(r=>r.relatedOrderId===placed.d.orderId&&r.priority==='high'&&r.status==='open')&&buyerPair[0].d.id!==buyerPair[1].d.id)
  check('prior ordinary same explicit-key seller fulfillment support retry creates duplicate open tickets and duplicate existing audits',sellerPair.every(r=>r.s===201)&&sr.length===2&&sa.length===2&&sr.every(r=>r.priority==='urgent'&&r.status==='open')&&sellerPair[0].d.id!==sellerPair[1].d.id)
  console.log('BASELINE TALLY',checks.length,'passed')
 }else{
  const freshB=buyerPair.find(r=>r.s===201),replayedB=buyerPair.find(r=>r.s===200&&r.j.replayed)
  const freshS=sellerPair.find(r=>r.s===201),replayedS=sellerPair.find(r=>r.s===200&&r.j.replayed)
  const buyerAudits=()=>db.auditLogs.findMany({where:{actorId:buyerUser.id,action:'buyer_support_ticket_created',entityType:'supportTickets'},orderBy:{id:'asc'}})
  const ba=await buyerAudits()
  check('two ordinary same-intent keyed buyer requests create one actual open linked order ticket and immutable filing receipt, exact retry returns actual same ID',freshB&&replayedB&&br.length===1&&ba.length===1&&ba[0].entityId===br[0].id&&freshB.d.id===replayedB.d.id&&freshB.d.id===br[0].id&&freshB.d.relatedOrderId===placed.d.orderId&&JSON.stringify(freshB.j.filingReceipt)===JSON.stringify(replayedB.j.filingReceipt)&&freshB.j.filingReceipt.relatedOrderId===placed.d.orderId&&freshB.j.filingReceipt.status==='open'&&freshB.j.filingReceipt.priority==='high',buyerPair.map(r=>r.s))
  check('two ordinary same-intent keyed seller requests create one actual fulfillment ticket and one existing atomic audit; exact retry same actual ticket and filing receipt',freshS&&replayedS&&sr.length===1&&sa.length===1&&sa[0].entityId===sr[0].id&&freshS.d.id===replayedS.d.id&&freshS.d.id===sr[0].id&&freshS.d.supplierId===p.supplierId&&JSON.stringify(freshS.j.filingReceipt)===JSON.stringify(replayedS.j.filingReceipt)&&freshS.j.filingReceipt.status==='open'&&freshS.j.filingReceipt.priority==='urgent'&&JSON.parse(sa[0].metadata).supplierId===p.supplierId,sellerPair.map(r=>r.s))
  const changedB=await bFile(buyerPeer,{...bIntent,priority:'low'}),changedS=await sFile(sellerPeer,{...sIntent,description:'Synthetic different seller issue requested.'})
  check('changed bound actual context/priority/description with same key is honest409 and actual existing ticket reference, no new records or audits',changedB.s===409&&changedB.j.existingTicketId===freshB.d.id&&changedS.s===409&&changedS.j.existingTicketId===freshS.d.id&&(await buyerRows()).length===1&&(await sellerRows()).length===1&&(await buyerAudits()).length===1&&(await sellerAudits()).length===1)
  const bResolved=await admin('/api/support/tickets/'+freshB.d.id,{status:'resolved'},'PATCH'),sResolved=await admin('/api/supplier/support/'+freshS.d.id,{status:'resolved'},'PATCH')
  assert.equal(bResolved.s,200,JSON.stringify(bResolved.j));assert.equal(sResolved.s,200,JSON.stringify(sResolved.j))
  const afterB=await bFile(buyerPeer),afterS=await sFile(sellerPeer)
  check('exact retry after real local admin resolution retrieves current actual resolved status plus original immutable open filing acknowledgment; never reopens or invents another ticket',afterB.s===200&&afterB.j.replayed&&afterB.d.id===freshB.d.id&&afterB.d.status==='resolved'&&JSON.stringify(afterB.j.filingReceipt)===JSON.stringify(freshB.j.filingReceipt)&&afterS.s===200&&afterS.j.replayed&&afterS.d.id===freshS.d.id&&afterS.d.status==='resolved'&&JSON.stringify(afterS.j.filingReceipt)===JSON.stringify(freshS.j.filingReceipt)&&(await buyerRows()).length===1&&(await sellerRows()).length===1)
  const bUnkeyed=await bFile(buyer,bIntent,null),sUnkeyed=await sFile(seller,sIntent,null),bNew=await bFile(buyer,bIntent,randomUUID()),sNew=await sFile(seller,sIntent,randomUUID())
  check('deliberate unkeyed and new-key same-content support requests remain distinct valid open tickets; preserved original references and existing seller audit per creation',[bUnkeyed,bNew,sUnkeyed,sNew].every(r=>r.s===201&&r.d.status==='open')&&new Set([freshB.d.id,bUnkeyed.d.id,bNew.d.id]).size===3&&new Set([freshS.d.id,sUnkeyed.d.id,sNew.d.id]).size===3&&(await buyerRows()).length===3&&(await sellerRows()).length===3&&(await buyerAudits()).length===2&&(await sellerAudits()).length===3&&(await buyerRows()).every(r=>r.relatedOrderId===placed.d.orderId))
  const audits=[...(await buyerAudits()),...(await sellerAudits())].map(r=>JSON.parse(r.metadata))
  check('filing audit stores actual receipt/key digest, no unnecessary private description or subject duplicate; current immutable original order and no payment/refund/external messages',audits.every(x=>!Object.hasOwn(x,'description')&&!Object.hasOwn(x,'subject'))&&await commerce()===originalCommerce&&await db.supportTicketMessages.count()===0&&await db.sellerSupportMessages.count()===0)
  console.log('TALLY',checks.length,'passed')
 }
}catch(error){console.error('SUPPORT TICKET RETRY STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
