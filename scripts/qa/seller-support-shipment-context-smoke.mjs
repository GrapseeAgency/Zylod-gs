// Optional exact existing seller shipment context on ordinary order-category support filings.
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







 const p=await listing(seller,'actual seller order support product',[],{unit:'box',moq:1,stockQuantity:20})
 const q=await listing(secondSeller,'actual second supplier parent shipment',[],{unit:'box',moq:1,stockQuantity:20})
 const orderBody={shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true}
 const parent=await buyer('/api/orders',{...orderBody,items:[{productId:p.id,quantity:1},{productId:q.id,quantity:1}]})
 assert.equal(parent.s,201,JSON.stringify(parent.j))
 const single=await buyer('/api/orders/create-direct',{...orderBody,productId:p.id,quantity:1});assert.equal(single.s,201,JSON.stringify(single.j))
 const splitRows=await db.subOrders.findMany({where:{orderId:parent.d.orderId}})
 assert.equal(splitRows.length,2)
 const ownSplit=splitRows.find(r=>r.supplierId===p.supplierId),ownSingle=await db.subOrders.findFirstOrThrow({where:{orderId:single.d.orderId,supplierId:p.supplierId}})
 assert(ownSplit)
 const picker=await seller('/api/supplier/orders?limit=10&q='+encodeURIComponent(ownSplit.id)),picker2=await seller('/api/supplier/orders?limit=10&q='+encodeURIComponent(ownSingle.id))
 assert.equal(picker.s,200);assert.equal(picker2.s,200)
 const choice=picker.j.orders[0],choice2=picker2.j.orders[0]
 assert(choice&&choice2&&choice.id===ownSplit.id&&choice.orderId===parent.d.orderId&&choice2.id===ownSingle.id)
 const commerce=async()=>JSON.stringify({orders:await db.orders.findMany({orderBy:{id:'asc'}}),shipments:await db.subOrders.findMany({orderBy:{id:'asc'}}),lines:await db.orderItems.findMany({orderBy:{id:'asc'}}),payments:await db.payments.findMany({orderBy:{id:'asc'}}),refunds:await db.refunds.findMany({orderBy:{id:'asc'}}),products:await db.products.findMany({orderBy:{id:'asc'}})})
 const beforeCommerce=await commerce()
 const intent={category:'orders',subject:'Actual selected order shipment clarification',description:'Disposable ordinary seller support question about the selected shipment.',priority:'high'}
 const key=randomUUID(),file=(selected,requestKey=key,ss=seller)=>ss('/api/supplier/support',{...intent,...(selected?{relatedShipmentId:selected}: {})},'POST',requestKey?{'Idempotency-Key':requestKey}:{})
 const linked=await file(choice.id);assert.equal(linked.s,201,JSON.stringify(linked.j))
 const retry=await file(choice.id),changed=await file(choice2.id)
 const ticketId=linked.d.id,detail=await seller('/api/supplier/support/'+ticketId),adminDetail=await admin('/api/supplier/support/'+ticketId),adminList=await admin('/api/supplier/support?ticketId='+ticketId)
 if(process.env.QA_EXPECT_OLD_SELLER_SUPPORT_CONTEXT==='1'){
  check('prior existing actual own seller shipment picker exposes exact reference of selected split shipment and parent, but seller order-category support ignores optional explicit shipment selection and records text only',choice.id===ownSplit.id&&choice.orderId===parent.d.orderId&&choice.orderNumber&&choice.paymentStatus==='unpaid'&&linked.s===201&&!linked.d.relatedShipmentId&&!linked.j.filingReceipt.relatedShipmentId&&!detail.d.relatedShipmentId&&!adminDetail.d.relatedShipmentId&&!adminList.d[0].relatedShipmentId)
  check('prior exact keyed retry changed to a different real own shipment still returns the same text-only filing instead of binding the selected reference',retry.s===200&&changed.s===200&&retry.d.id===ticketId&&changed.d.id===ticketId&&(await db.sellerSupportTickets.findMany({where:{supplierId:p.supplierId}})).length===1&&await commerce()===beforeCommerce)
  console.log('BASELINE TALLY',checks.length,'passed')
 }else{
  const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
  const context=(row,pick)=>Boolean(row&&row.relatedShipmentId===pick.id&&row.relatedOrderId===pick.orderId&&row.relatedOrderNumber===pick.orderNumber)
  const linkedRows=()=>db.sellerSupportTickets.findMany({where:{supplierId:p.supplierId},orderBy:{id:'asc'}})
  check('actual existing seller picker selects one real own pending/unpaid shipment in a split parent; filed row and immutable receipt record that exact shipment and derived actual parent reference',choice.id===ownSplit.id&&choice.orderId===parent.d.orderId&&choice.paymentStatus==='unpaid'&&splitRows.length===2&&linked.s===201&&context(linked.d,choice)&&context(linked.j.filingReceipt,choice)&&linked.j.filingReceipt.status==='open'&&context((await linkedRows())[0],choice))
  check('same explicit selected shipment retry returns actual same ticket and immutable linked receipt; changing key-bound selected own shipment is 409, not reused or silently guessed',retry.s===200&&retry.j.replayed&&retry.d.id===ticketId&&equal(retry.j.filingReceipt,linked.j.filingReceipt)&&context(retry.d,choice)&&changed.s===409&&changed.j.existingTicketId===ticketId&&(await linkedRows()).length===1)
  const byShipment=await seller('/api/supplier/support?relatedShipmentId='+encodeURIComponent(choice.id)),byParent=await admin('/api/supplier/support?relatedOrderId='+encodeURIComponent(choice.orderId))
  check('existing seller and admin list/detail and new exact shipment/parent history lookup show actual persisted reference and filer identity, no live inferred terms',detail.s===200&&adminDetail.s===200&&adminList.s===200&&context(detail.d,choice)&&context(adminDetail.d,choice)&&context(adminList.d[0],choice)&&adminList.d[0].supplier?.id===p.supplierId&&byShipment.d.length===1&&byShipment.d[0].id===ticketId&&byParent.d.length===1&&byParent.d[0].id===ticketId)
  const resolved=await admin('/api/supplier/support/'+ticketId,{status:'resolved'},'PATCH')
  assert.equal(resolved.s,200,JSON.stringify(resolved.j))
  const replayResolved=await file(choice.id)
  check('actual later admin resolution preserves linked original evidence; keyed retry recovers current resolved ticket plus original open filing receipt with no order/dispatch action',replayResolved.s===200&&replayResolved.j.replayed&&replayResolved.d.status==='resolved'&&context(replayResolved.d,choice)&&equal(replayResolved.j.filingReceipt,linked.j.filingReceipt)&&(await linkedRows()).length===1)
  const deliberate=await file(choice2.id,randomUUID())
  check('deliberate separate ticket for a different actual own shipment has distinct exact parent and ticket ID',deliberate.s===201&&deliberate.d.id!==ticketId&&context(deliberate.d,choice2)&&context(deliberate.j.filingReceipt,choice2)&&choice2.orderId!==choice.orderId)
  const textOnly=await seller('/api/supplier/support',{...intent,description:'Local text-only clarification that mentions order '+choice.orderNumber+' without explicitly selecting it.'})
  const beforeInvalid=await linkedRows(),invalid=await seller('/api/supplier/support',{...intent,category:'technical',relatedShipmentId:choice.id})
  check('text-only existing filing does not infer an order from prose; stale selected shipment on a different normal ticket category asks correction rather than silently linking',textOnly.s===201&&textOnly.d.relatedShipmentId===null&&textOnly.d.relatedOrderId===null&&textOnly.d.relatedOrderNumber===null&&invalid.s===400&&(await linkedRows()).length===beforeInvalid.length)
  const previous=process.env.QA_SELLER_SUPPORT_CONTEXT_PREVIOUS_BASE
  if(previous){
   const u=new URL(previous);assert(u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname)&&u.pathname==='/'&&u.origin!==base.origin&&!u.username&&!u.password&&!u.search&&!u.hash)
   const oldSeller=session(u.origin);assert.equal((await oldSeller('/api/auth/login',{email:'supplier-seller-'+tag+'@example.invalid',password:pw})).s,200)
   const legacyKey=randomUUID(),old=await file(null,legacyKey,oldSeller)
   assert.equal(old.s,201,JSON.stringify(old.j))
   const earlier=await db.sellerSupportTickets.findUniqueOrThrow({where:{id:old.d.id}}),oldRetry=await file(null,legacyKey),oldChanged=await file(choice.id,legacyKey)
   check('authentic previous-handler unlinked keyed receipt replays exactly under additive schema; no guessed historical link, explicitly changing that key to a shipment conflicts',oldRetry.s===200&&oldRetry.j.replayed&&oldRetry.d.id===old.d.id&&oldRetry.d.relatedShipmentId===null&&oldRetry.d.relatedOrderId===null&&oldRetry.d.relatedOrderNumber===null&&equal(oldRetry.j.filingReceipt,old.j.filingReceipt)&&!Object.hasOwn(oldRetry.j.filingReceipt,'relatedShipmentId')&&oldChanged.s===409&&oldChanged.j.existingTicketId===old.d.id&&equal(await db.sellerSupportTickets.findUniqueOrThrow({where:{id:old.d.id}}),earlier))
  }
  const actualAudit=await db.auditLogs.findFirstOrThrow({where:{action:'seller_support_ticket_created',entityId:ticketId}})
  check('actual linked filing audit contains exact original shipment correlation and receipt; no commerce, stock, payment, dispatch or fulfillment changes from support requests',context(JSON.parse(actualAudit.metadata),choice)&&context(JSON.parse(actualAudit.metadata).filingReceipt,choice)&&await commerce()===beforeCommerce)
  console.log('TALLY',checks.length,'passed',previous?'with authentic prior handler':'')
 }
}catch(error){console.error('SELLER SUPPORT SHIPMENT CONTEXT STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
