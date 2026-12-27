// Actual existing order-linked commercial complaint notice destination; disposable ordinary decisions.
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

 const commerce=async()=>JSON.stringify({orders:await db.orders.findMany({orderBy:{id:'asc'}}),shipments:await db.subOrders.findMany({orderBy:{id:'asc'}}),lines:await db.orderItems.findMany({orderBy:{id:'asc'}}),products:await db.products.findMany({orderBy:{id:'asc'}}),payments:await db.payments.findMany({orderBy:{id:'asc'}}),refunds:await db.refunds.findMany({orderBy:{id:'asc'}}),transfers:await db.outboundTransferRecords.findMany({orderBy:{id:'asc'}})})
 const beforeCommerce=await commerce()
 const list=ss=>ss('/api/notifications?limit=50')
 const filed=await buyer('/api/complaints',{category:'order_issue',title:'Actual selected shipment concern',description:'Disposable ordinary order concern about the exact selected shipment.',orderId:parent.d.orderId,subOrderId:selected.id})
 assert.equal(filed.s,201);const id=filed.d.id
 const adminNotice=(await list(admin)).d.find(n=>n.relatedId===id&&n.title==='New complaint filed')
 const sellerNotice=(await list(seller)).d.find(n=>n.relatedId===id&&n.title==='Complaint filed on your order')
 assert(adminNotice&&sellerNotice)
 const begin=await admin('/api/admin/complaints/'+id,{action:'start_review'},'PATCH');assert.equal(begin.s,200)
 const reviewNotice=(await list(buyer)).d.find(n=>n.relatedId===id&&n.title==='Your complaint is being reviewed')
 assert(reviewNotice)
 const result=await admin('/api/admin/complaints/'+id,{action:'resolve',resolutionNote:'Actual local review-only outcome.'},'PATCH')
 assert.equal(result.s,200);assert.equal(result.d.remedy.kind,'review_only')
 const buyerNotice=(await list(buyer)).d.find(n=>n.relatedId===id&&n.title==='Complaint resolved')
 const sellerDecision=(await list(seller)).d.find(n=>n.relatedId===id&&n.title==='Complaint decision recorded')
 assert(buyerNotice&&sellerDecision)
 const exactBuyer=await buyer('/api/complaints/'+id),exactAdmin=await admin('/api/complaints/'+id),exactShipment=await seller('/api/supplier/orders/'+parent.d.orderId)
 assert.equal(exactBuyer.s,200);assert.equal(exactAdmin.s,200);assert.equal(exactShipment.s,200)
 assert(exactShipment.d.subOrders.some(r=>r.id===selected.id))
 const wrongBuyer=await buyer('/api/support/tickets/'+id),wrongAdmin=await admin('/api/support/tickets/'+id),wrongSeller=await seller('/api/supplier/support/'+id)
 if(process.env.QA_EXPECT_OLD_COMMERCIAL_COMPLAINT_NOTICE==='1'){
   check('prior actual buyer/admin complaint system notices carry generic related id that opens wrong support thread404 though actual existing complaint detail200',adminNotice.type==='system'&&buyerNotice.type==='system'&&!adminNotice.complaintTarget&&!buyerNotice.complaintTarget&&wrongBuyer.s===404&&wrongAdmin.s===404&&exactBuyer.d.id===id&&exactAdmin.d.id===id)
   check('prior actual legitimate supplier shipment complaint system notices retain exact shipment but generic support target404; actual seller parent detail includes own exact shipment',sellerNotice.type==='system'&&sellerDecision.type==='system'&&!sellerNotice.complaintTarget&&sellerNotice.relatedShipmentId===selected.id&&wrongSeller.s===404&&exactShipment.d.id===parent.d.orderId)
   console.log('BASELINE TALLY',checks.length,'passed')
 }else{
   const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
   const complaintTarget=(n,expectedId=id,evidence='recorded')=>eq(n?.complaintTarget,{kind:'complaint',id:expectedId,evidence})
   const shipmentTarget=(n,evidence='recorded')=>eq(n?.complaintTarget,{kind:'shipment',orderId:parent.d.orderId,shipmentId:selected.id,evidence})
   const noticeOnly=(n,evidence='recorded')=>eq(n?.complaintTarget,{kind:'notice_only',evidence})
   check('actual buyer/admin selected complaint notices link to existing real complaint, no copied private note or shipment guess',complaintTarget(adminNotice)&&complaintTarget(reviewNotice)&&complaintTarget(buyerNotice)&&exactBuyer.d.status==='resolved'&&exactAdmin.d.id===id)
   check('existing selected supplier filing and decision notices carry only exact actual own parent/shipment destination',shipmentTarget(sellerNotice)&&shipmentTarget(sellerDecision)&&eq(Object.keys(sellerNotice.complaintTarget).sort(),['evidence','kind','orderId','shipmentId'].sort())&&exactShipment.d.id===parent.d.orderId&&exactShipment.d.subOrders.some(r=>r.id===selected.id))
   const rows=await db.notifications.findMany({where:{relatedEntityId:id}}),count=await db.notifications.count()
   check('actual number/references of existing selected complaint notices unchanged (one admin, two buyer, two selected supplier)',rows.length===5&&rows.filter(r=>r.userId===adminUser.id&&r.relatedComplaintTargetKind==='complaint').length===1&&rows.filter(r=>r.userId===buyerUser.id&&r.relatedComplaintTargetKind==='complaint').length===2&&rows.filter(r=>r.userId===sellerUser.id&&r.relatedComplaintTargetKind==='shipment'&&r.relatedShipmentId===selected.id&&r.relatedComplaintOrderId===parent.d.orderId).length===2)
   const detail=async(ss,n)=>ss('/api/notifications/'+n.id)
   const detailA=await detail(admin,adminNotice),detailB=await detail(buyer,buyerNotice),detailS=await detail(seller,sellerDecision)
   check('actual detail returns same exact typed destinations and existing mark-read semantics without creating notices',detailA.s===200&&detailB.s===200&&detailS.s===200&&complaintTarget(detailA.d)&&complaintTarget(detailB.d)&&shipmentTarget(detailS.d)&&[detailA,detailB,detailS].every(r=>r.d.isRead===true)&&await db.notifications.count()===count)
   const parentOnly=await buyer('/api/complaints',{category:'delivery',title:'Actual parent-level order concern',description:'Disposable actual issue without selecting a shipment.',orderId:parent.d.orderId})
   assert.equal(parentOnly.s,201)
   const parentA=(await list(admin)).d.find(n=>n.relatedId===parentOnly.d.id)
   const parentS=(await list(seller)).d.find(n=>n.relatedId===parentOnly.d.id)
   const parentOther=(await list(secondSeller)).d.find(n=>n.relatedId===parentOnly.d.id)
   assert(parentA&&parentS&&parentOther)
   const withdraw=await buyer('/api/complaints/'+parentOnly.d.id+'/withdraw',{},'POST')
   assert.equal(withdraw.s,200,JSON.stringify(withdraw.j))
   const withdrawn=(await list(seller)).d.find(n=>n.relatedId===parentOnly.d.id&&n.title==='Complaint withdrawn')
   check('actual parent-only filing and withdrawal preserve existing supplier recipient notices but no invented shipment link',complaintTarget(parentA,parentOnly.d.id)&&noticeOnly(parentS)&&noticeOnly(parentOther)&&noticeOnly(withdrawn)&&withdraw.d.status==='withdrawn')
   const support=await buyer('/api/support/tickets',{category:'general',subject:'Actual unrelated support conversation',description:'Disposable ordinary support clarification.'})
   assert.equal(support.s,201);assert.equal((await admin('/api/support/tickets/'+support.d.id+'/messages',{message:'Actual local support response.'})).s,201)
   const supportNotice=(await list(buyer)).d.find(n=>n.relatedId===support.d.id)
   check('existing actual ordinary support notice remains its true ticket destination without complaint target',supportNotice&&supportNotice.complaintTarget===null&&supportNotice.rfqRevisionTarget===null&&supportNotice.serviceTarget===null&&(await buyer('/api/support/tickets/'+support.d.id)).s===200)
   const previous=process.env.QA_COMMERCIAL_COMPLAINT_NOTICE_PREVIOUS_BASE
   if(previous){
     const u=new URL(previous);assert(u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname)&&u.pathname==='/'&&u.origin!==base.origin&&!u.username&&!u.password&&!u.search&&!u.hash)
     const oldBuyer=session(u.origin),oldAdmin=session(u.origin)
     assert.equal((await oldBuyer('/api/auth/login',{email:buyerUser.email,password:pw})).s,200)
     assert.equal((await oldAdmin('/api/auth/login',{email:adminUser.email,password:pw})).s,200)
     const earlier=await oldBuyer('/api/complaints',{category:'order_issue',title:'Actual earlier selected commercial complaint',description:'Disposable actual earlier filing on the selected shipment.',orderId:parent.d.orderId,subOrderId:selected.id})
     assert.equal(earlier.s,201)
     assert.equal((await oldAdmin('/api/admin/complaints/'+earlier.d.id,{action:'start_review'},'PATCH')).s,200)
     const earlierParent=await oldBuyer('/api/complaints',{category:'order_issue',title:'Actual earlier parent commercial complaint',description:'Disposable actual earlier parent complaint without exact shipment.',orderId:parent.d.orderId})
     assert.equal(earlierParent.s,201)
     const oldRows=()=>db.notifications.findMany({where:{relatedEntityId:{in:[earlier.d.id,earlierParent.d.id]}},orderBy:{id:'asc'}})
     const before=await oldRows()
     const olderA=(await list(admin)).d.find(n=>n.relatedId===earlier.d.id)
     const olderS=(await list(seller)).d.find(n=>n.relatedId===earlier.d.id)
     const olderB=(await list(buyer)).d.find(n=>n.relatedId===earlier.d.id)
     const olderP=(await list(seller)).d.find(n=>n.relatedId===earlierParent.d.id)
     check('authentic previous-handler generic complaint notices recover only actual complaint/recorded shipment, parent-only remains notice-only; history untouched',before.length===6&&before.every(r=>r.relatedComplaintTargetKind===null&&r.relatedComplaintOrderId===null)&&complaintTarget(olderA,earlier.d.id,'legacy_exact_reference')&&complaintTarget(olderB,earlier.d.id,'legacy_exact_reference')&&shipmentTarget(olderS,'legacy_exact_reference')&&noticeOnly(olderP,'legacy_exact_reference')&&eq(before,await oldRows()))
   }
   check('ordinary complaint filing, review-only decision, withdrawal and all notice reads preserve exact commerce',beforeCommerce===await commerce())
   console.log('TALLY',checks.length,'passed')
 }
}catch(error){console.error('COMMERCIAL COMPLAINT NOTICE STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
