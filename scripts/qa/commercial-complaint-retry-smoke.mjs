// Ordinary order-linked commercial complaint filing retry; disposable local review-only decisions.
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







 const p=await listing(seller,'actual complaint order product',[],{unit:'box',moq:1,stockQuantity:20}),q=await listing(secondSeller,'actual second shipment product',[],{unit:'box',moq:1,stockQuantity:20})
 const parent=await buyer('/api/orders',{shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true,items:[{productId:p.id,quantity:1},{productId:q.id,quantity:1}]})
 assert.equal(parent.s,201,JSON.stringify(parent.j))
 const split=await db.subOrders.findMany({where:{orderId:parent.d.orderId}}),selected=split.find(r=>r.supplierId===p.supplierId),other=split.find(r=>r.supplierId===q.supplierId)
 assert.equal(split.length,2);assert(selected&&other)
 const buyerUser=await db.users.findUniqueOrThrow({where:{email:'buyer-buyer-'+tag+'@example.invalid'}}),sellerUser=await db.users.findUniqueOrThrow({where:{email:'supplier-seller-'+tag+'@example.invalid'}}),adminUser=await db.users.findUniqueOrThrow({where:{email:'admin-admin-'+tag+'@example.invalid'}})
 let peer=buyer
 const secondary=process.env.QA_COMPLAINT_RETRY_SECONDARY_BASE
 if(secondary){const u=new URL(secondary);assert(u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname)&&u.pathname==='/'&&u.origin!==base.origin&&!u.username&&!u.password&&!u.search&&!u.hash);peer=session(u.origin);assert.equal((await peer('/api/auth/login',{email:buyerUser.email,password:pw})).s,200)}
 const commerce=async()=>JSON.stringify({orders:await db.orders.findMany({orderBy:{id:'asc'}}),shipments:await db.subOrders.findMany({orderBy:{id:'asc'}}),lines:await db.orderItems.findMany({orderBy:{id:'asc'}}),payments:await db.payments.findMany({orderBy:{id:'asc'}}),refunds:await db.refunds.findMany({orderBy:{id:'asc'}}),products:await db.products.findMany({orderBy:{id:'asc'}}),transfers:await db.outboundTransferRecords.count()})
 const originalCommerce=await commerce()
 const intent={category:'order_issue',title:'Actual selected shipment commercial complaint',description:'Disposable ordinary order issue about the exact selected shipment only.',orderId:parent.d.orderId,subOrderId:selected.id}
 const key=randomUUID(),file=(ss=buyer,body=intent,requestKey=key)=>ss('/api/complaints',body,'POST',requestKey?{'Idempotency-Key':requestKey}:{})
 const pair=await Promise.all([file(),file(peer)])
 const rows=()=>db.complaints.findMany({where:{buyerId:buyerUser.id},orderBy:{id:'asc'}})
 const afterPair=await rows(),noticeRows=await db.notifications.findMany({where:{relatedEntityId:{in:afterPair.map(r=>r.id)}},orderBy:{id:'asc'}})
 const first=pair.find(r=>r.s===201);assert(first)
 const id=first.d.id
 const begin=await admin('/api/admin/complaints/'+id,{action:'start_review'},'PATCH')
 assert.equal(begin.s,200,JSON.stringify(begin.j))
 const resolved=await admin('/api/admin/complaints/'+id,{action:'resolve',resolutionNote:'Actual local review only, no financial transfer.'},'PATCH')
 assert.equal(resolved.s,200,JSON.stringify(resolved.j))
 const afterResolution=await rows()
 const allNotices=()=>db.notifications.findMany({where:{relatedEntityId:{in:afterResolution.map(r=>r.id)}},orderBy:{id:'asc'}})
 const beforeLateNotices=await allNotices()
 const delayed=await file(peer)
 if(process.env.QA_EXPECT_OLD_COMMERCIAL_COMPLAINT_RETRY==='1'){
  check('prior normal same explicit-key order-linked selected-shipment complaints create two actual open rows and repeat existing reviewer/seller notices',pair.every(r=>r.s===201)&&afterPair.length===2&&afterPair.every(r=>r.orderId===parent.d.orderId&&r.subOrderId===selected.id&&r.status==='open')&&noticeRows.filter(n=>n.userId===adminUser.id).length===2&&noticeRows.filter(n=>n.userId===sellerUser.id&&n.relatedShipmentId===selected.id).length===2)
  check('prior delayed same key after actual review-only resolution creates another open complaint; existing remedy remains real review-only and commerce rows unchanged',delayed.s===201&&delayed.d.id!==id&&(await rows()).length===3&&resolved.d.status==='resolved'&&resolved.d.remedy?.kind==='review_only'&&await commerce()===originalCommerce)
  console.log('BASELINE TALLY',checks.length,'passed')
 }else{
  const replay=pair.find(r=>r.s===200)
  check('two actual processes same explicit intent return 201 and 200 with one complaint and exact selected parent/shipment',!!replay&&afterPair.length===1&&first.d.id===replay.d.id&&first.d.orderId===parent.d.orderId&&first.d.subOrderId===selected.id&&replay.j.replayed===true&&first.j.replayed===false)
  const receipt=first.j.filingReceipt
  check('exact immutable original filing receipt contains real open reference/context/time',receipt?.id===id&&receipt.orderId===parent.d.orderId&&receipt.subOrderId===selected.id&&receipt.category===intent.category&&receipt.status==='open'&&receipt.createdAt===afterPair[0].createdAt.toISOString()&&JSON.stringify(receipt)===JSON.stringify(replay.j.filingReceipt))
  check('existing reviewer and selected supplier filing notice each occur once',noticeRows.filter(n=>n.userId===adminUser.id).length===1&&noticeRows.filter(n=>n.userId===sellerUser.id&&n.relatedShipmentId===selected.id).length===1)
  check('late same-key recovery after actual review-only resolution keeps current resolved state and original open receipt',delayed.s===200&&delayed.d.id===id&&delayed.d.status==='resolved'&&delayed.d.remedy?.kind==='review_only'&&resolved.d.status==='resolved'&&JSON.stringify(delayed.j.filingReceipt)===JSON.stringify(receipt)&&JSON.stringify(await rows())===JSON.stringify(afterResolution)&&JSON.stringify(await allNotices())===JSON.stringify(beforeLateNotices))
  const changed=await file(buyer,{...intent,subOrderId:other.id})
  check('same key with a deliberately different actual sibling shipment returns exact earlier reference without filing',changed.s===409&&changed.j.existingComplaintId===id&&JSON.stringify(await rows())===JSON.stringify(afterResolution)&&JSON.stringify(await allNotices())===JSON.stringify(beforeLateNotices))
  const logs=await db.auditLogs.findMany({where:{actorId:buyerUser.id,action:'commercial_complaint_filed',entityType:'complaints',entityId:id}})
  check('one durable receipt audit uses exact filing facts without duplicating complaint narrative',logs.length===1&&JSON.stringify(JSON.parse(logs[0].metadata).filingReceipt)===JSON.stringify(receipt)&&!logs[0].metadata.includes(intent.description)&&!logs[0].metadata.includes(intent.title))
  const different=await file(buyer,intent,randomUUID()),unkeyed=await file(buyer,intent,null)
  check('deliberate new key and unkeyed legacy filing remain distinct real open complaints',different.s===201&&unkeyed.s===201&&new Set([id,different.d.id,unkeyed.d.id]).size===3&&different.d.status==='open'&&unkeyed.d.status==='open'&&unkeyed.j.filingReceipt===undefined&&(await rows()).length===3)
  check('all ordinary filing/recovery/actual review-only operations preserve exact commerce rows',await commerce()===originalCommerce)
  console.log('TALLY',checks.length,'passed')
 }
}catch(error){console.error('COMMERCIAL COMPLAINT RETRY STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
