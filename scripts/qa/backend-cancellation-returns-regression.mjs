/** Local synthetic cancellation + return inspection reconciliation, no live money or providers. */
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {realpathSync} from 'node:fs'
import {resolve,dirname,isAbsolute} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {PrismaClient} from '@prisma/client'
import bcrypt from 'bcryptjs'
const configured=process.env.DATABASE_URL??''
if(!configured.startsWith('file:/'))throw Error('Absolute disposable DATABASE_URL required')
const dbPath=realpathSync(configured.slice(5)), root=process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP?realpathSync(process.env.RUNNER_TEMP):'/tmp'
const base=new URL(process.env.QA_BASE??'http://127.0.0.1:3198')
if(process.env.ZYLOD_DISPOSABLE_FINANCE_TEST!=='1'||configured!=='file:'+dbPath||!dbPath.startsWith(root+'/')||
 !isAbsolute(process.env.KYC_PRIVATE_DIR??'')||!resolve(process.env.KYC_PRIVATE_DIR).startsWith(dirname(dbPath)+'/')||
 process.env.PAYMENT_WEBHOOK_SECRET!=='local-fixture-webhook-never-production'||base.protocol!=='http:'||
 !['127.0.0.1','localhost'].includes(base.hostname)||base.pathname!=='/'||base.username||base.password||base.search||base.hash)throw Error('Disposable local fixture only')
const db=new DatabaseSync(dbPath,{readOnly:true}); db.exec('PRAGMA busy_timeout=10000')
const sql=(q,...args)=>db.prepare(q).get(...args)
const prisma=new PrismaClient(),pass=randomUUID()+'-Local-aA1!'
const ref=()=> 'LOCAL-'+randomUUID(),key=()=>({'Idempotency-Key':randomUUID()})
const proof=amount=>({amount,settledAt:new Date().toISOString(),statementLocator:'SYNTHETIC-FIXTURE-'+randomUUID(),beneficiaryConfirmed:true,completedExternally:true})
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2RYAAAAASUVORK5CYII=','base64')
let passes=0
async function req(token,path,body,method=body?'POST':'GET',headers={}){
 const r=await fetch(base.origin+path,{method,headers:{...(body?{'content-type':'application/json'}:{}),...(token?{authorization:'Bearer '+token}:{}),...headers},body:body?JSON.stringify(body):undefined})
 return {status:r.status,body:await r.json()}
}
async function call(token,path,body,method,expected=[200,201],headers={}){
 const r=await req(token,path,body,method,headers)
 assert(expected.includes(r.status),path+' '+r.status+' '+JSON.stringify(r.body))
 passes++; return r.body
}
const productStock=id=>sql('SELECT stockQuantity,soldCount,inventoryRevision FROM products WHERE id=?',id)
try{
 const adminEmail=randomUUID()+'@example.invalid'
 const adminUser=await prisma.users.create({data:{email:adminEmail,userType:'admin',authProvider:'email',passwordHash:await bcrypt.hash(pass,12)}})
 const admin=(await call(null,'/api/auth/login',{email:adminEmail,password:pass})).token
 const cat=(await call(admin,'/api/admin/categories',{name:'Synthetic cancel '+randomUUID(),slug:'cancel-'+randomUUID(),isActive:true})).data
 async function user(userType){
  const r=await call(null,'/api/auth/register',{userType,authProvider:'email',email:randomUUID()+'@example.invalid',password:pass,businessName:'Local inspection fixture',fullName:'Local fixture'})
  return {id:r.user.id,token:r.token}
 }
 async function supplier(){
  const s=await user('supplier')
  s.sid=(await prisma.supplierProfiles.findUniqueOrThrow({where:{userId:s.id}})).id
  for(const type of ['trade_license','tin_certificate','nid_front','bank_statement']){
   const form=new FormData();form.append('type',type);form.append('file',new Blob([png],{type:'image/png'}),'synthetic-cancel.png')
   const up=await fetch(base.origin+'/api/supplier/verification',{method:'POST',headers:{authorization:'Bearer '+s.token},body:form})
   assert.equal(up.status,201);const doc=(await up.json()).data
   await call(admin,'/api/supplier/verification/'+doc.id,{status:'verified'},'PATCH')
  }
  await call(admin,'/api/admin/suppliers',{supplierId:s.sid,action:'approve'},'PATCH')
  return s
 }
 const a=await supplier(),b=await supplier(),buyer=await user('buyer')
 // COD identity flag is an explicitly synthetic disposable database fixture,
 // not an actual OTP-provider verification result.
 await prisma.users.update({where:{id:buyer.id},data:{isEmailVerified:true}})
 buyer.address=(await call(buyer.token,'/api/addresses',{label:'Fixture',addressLine1:'Synthetic',city:'Dhaka',district:'Dhaka',postalCode:'1000'})).data.id
 async function product(s,bundle=false){
  const variantSku='LOCAL-V-'+randomUUID()
  const p=(await call(s.token,'/api/supplier/products',{name:'Local synthetic '+randomUUID(),description:'Disposable reconciliation, not real inventory',categoryId:cat.id,unit:'carton',...(bundle?{bundleSize:4,sku:'LOCAL-P-'+randomUUID()}:{}),moq:1,basePrice:10,stockQuantity:20,weightKg:1,images:[],variants:bundle?[{variantName:'Pack',variantValue:'A',sku:variantSku,stockQuantity:20,priceOverride:10}]:[],priceTiers:[]})).data
  await call(admin,'/api/admin/products',{productId:p.id,action:'approve'},'PATCH')
  const variant=await prisma.productVariants.findFirst({where:{productId:p.id}})
  return {id:p.id,supplier:s,variantId:variant?.id,variantSku:variant?.sku??null}
 }
 async function direct(p,quantity,method='bank_transfer'){
  return (await call(buyer.token,'/api/orders/create-direct',{productId:p.id,...(p.variantId?{variantId:p.variantId}:{}),quantity,paymentMethod:method,shippingAddressId:buyer.address,acceptSeparateShipping:true},'POST',[201],key())).data
 }
 async function payment(id,amount){
  const receipt=(await call(buyer.token,'/api/orders/'+id+'/payment-submit',{method:'bank_transfer',transactionId:ref(),amount})).data
  await call(admin,'/api/admin/payments/'+receipt.paymentId+'/verify',{action:'verify'})
  return receipt.paymentId
 }
 async function deliver(p,id){for(const status of ['confirmed','packed','shipped','delivered'])await call(p.supplier.token,'/api/supplier/orders/'+id,{status,...(status==='shipped'?{trackingNumber:ref()}: {})},'PATCH')}
 const pa=await product(a),pb=await product(b)
 // Two independent partial cancellation requests must not restore stock twice
 // or write the same stale original order total.
 const multi=(await call(buyer.token,'/api/orders',{items:[{productId:pa.id,quantity:2},{productId:pb.id,quantity:3}],paymentMethod:'bank_transfer',shippingAddressId:buyer.address,acceptSeparateShipping:true},'POST',[201],key())).data
 const subs=await prisma.subOrders.findMany({where:{orderId:multi.orderId}})
 const cancelResults=await Promise.all(subs.map(s=>req(buyer.token,'/api/orders/'+multi.orderId+'/cancel',{subOrderIds:[s.id]})))
 for(let i=0;i<subs.length;i++){assert([200,409].includes(cancelResults[i].status));if(cancelResults[i].status===409)await call(buyer.token,'/api/orders/'+multi.orderId+'/cancel',{subOrderIds:[subs[i].id]})}
 assert.equal(sql('SELECT totalAmount FROM orders WHERE id=?',multi.orderId).totalAmount,0)
 assert.equal(sql("SELECT count(*) n FROM subOrders WHERE orderId=? AND status='cancelled'",multi.orderId).n,2)
 assert.equal(productStock(pa.id).stockQuantity,20);assert.equal(productStock(pb.id).stockQuantity,20)
 assert.equal(productStock(pa.id).inventoryRevision,2);assert.equal(productStock(pb.id).inventoryRevision,2)
 // Unknown actual money: pending claimed transfer must not be erased by cancel.
 const unknown=await direct(pa,1)
 const claim=(await call(buyer.token,'/api/orders/'+unknown.orderId+'/payment-submit',{method:'bank_transfer',transactionId:ref(),amount:10})).data
 await call(buyer.token,'/api/orders/'+unknown.orderId+'/cancel',{},'POST',[409])
 await call(admin,'/api/admin/orders/'+unknown.orderId+'/cancel',{},'POST',[409])
 assert.equal(sql('SELECT status FROM payments WHERE id=?',claim.paymentId).status,'pending')
 await call(admin,'/api/admin/payments/'+claim.paymentId+'/verify',{action:'reject'})
 await call(admin,'/api/admin/orders/'+unknown.orderId+'/cancel',{reason:'Synthetic payment claim reviewed and rejected'})
 // A shipped/packed unpaid COD must not become invented restock.
 const cod=await direct(pa,1,'cod')
 for(const status of ['confirmed','packed','shipped'])await call(a.token,'/api/supplier/orders/'+cod.orderId,{status,...(status==='shipped'?{trackingNumber:ref()}: {})},'PATCH')
 const stockBeforeUnsafe=productStock(pa.id)
 await call(admin,'/api/admin/orders/'+cod.orderId+'/cancel',{reason:'Synthetic cancellation after shipment'},'POST',[409])
 assert.deepEqual(productStock(pa.id),stockBeforeUnsafe)
 // A pre-pack partially paid order can be reconciled only against an exact,
 // actually completed operator-attested refund, preserving historic receipts.
 const partial=await direct(pa,5)
 const paidId=await payment(partial.orderId,20)
 const cancelledShipment=sql('SELECT id FROM subOrders WHERE orderId=?',partial.orderId).id
 const cancellationComplaint=(await call(buyer.token,'/api/complaints',{category:'payment',title:'Synthetic cancellation reconciliation issue',description:'Disposable fixture: reconcile a reviewed partial receipt and cancellation refund.',orderId:partial.orderId,subOrderId:cancelledShipment})).data
 await call(admin,'/api/admin/complaints/'+cancellationComplaint.id,{action:'start_review'},'PATCH')
 await call(admin,'/api/admin/orders/'+partial.orderId+'/cancel',{reason:'Synthetic cancellation'},'POST',[409])
 const refundRef=ref()
 await call(admin,'/api/admin/orders/'+partial.orderId+'/cancel',{reason:'Synthetic cancellation',refund:{method:'bank_transfer',reference:refundRef,transferEvidence:proof(19)}},'POST',[422])
 const partialBefore=productStock(pa.id)
 const cancelled=(await call(admin,'/api/admin/orders/'+partial.orderId+'/cancel',{reason:'Synthetic exact refund',refund:{method:'bank_transfer',reference:refundRef,transferEvidence:proof(20)}})).data
 assert.equal(cancelled.refundedAmount,20);assert.equal(cancelled.verifiedReceiptsReconciled,1)
 assert.equal(sql('SELECT paymentStatus FROM orders WHERE id=?',partial.orderId).paymentStatus,'refunded')
 assert.equal(sql('SELECT status FROM payments WHERE id=?',paidId).status,'success')
 assert.equal(productStock(pa.id).stockQuantity,partialBefore.stockQuantity+5)
 assert.equal(productStock(pa.id).inventoryRevision,partialBefore.inventoryRevision+1)
 const statement=(await call(buyer.token,'/api/orders/'+partial.orderId+'/receipt')).data
 assert.equal(statement.verifiedReceived,20);assert.equal(statement.verifiedRefunded,20)
 assert.equal(statement.netReceived,0);assert.equal(statement.balanceDue,0)
 assert.equal(statement.cancellationRefund.reference,refundRef)
 assert.equal(statement.cancellationRefund.statementLocator,undefined)
 const cancellationOptions=(await call(admin,'/api/admin/complaints/'+cancellationComplaint.id)).data
 assert.equal(cancellationOptions.length,1);assert.equal(cancellationOptions[0].rail,'cancellation_refund')
 assert.equal(cancellationOptions[0].reference,refundRef);assert.equal(cancellationOptions[0].statementLocator,undefined)
 await call(buyer.token,'/api/admin/complaints/'+cancellationComplaint.id,undefined,'GET',[401])
 await call(admin,'/api/admin/complaints/'+cancellationComplaint.id,{action:'resolve',resolutionNote:'Attempted unrelated transfer',linkedTransferIds:['not-a-real-refund']},'PATCH',[422])
 const cancelledRemedy=(await call(admin,'/api/admin/complaints/'+cancellationComplaint.id,{action:'resolve',resolutionNote:'Synthetic cancellation refund was recorded and reconciled',linkedTransferIds:[cancellationOptions[0].id]},'PATCH')).data
 assert.equal(cancelledRemedy.remedy.kind,'recorded_external_refunds');assert.equal(cancelledRemedy.remedy.transfers[0].amount,20)
 const buyerDecision=(await call(buyer.token,'/api/complaints/'+cancellationComplaint.id)).data
 assert.equal(buyerDecision.remedy.transfers[0].reference,refundRef);assert.equal(buyerDecision.remedy.transfers[0].statementLocator,undefined)
 await call(a.token,'/api/complaints/'+cancellationComplaint.id,undefined,'GET',[403])
 await call(admin,'/api/admin/orders/'+partial.orderId+'/cancel',{reason:'Synthetic duplicate',refund:{method:'bank_transfer',reference:refundRef,transferEvidence:proof(20)}},'POST',[409])
 assert.equal(sql("SELECT count(*) n FROM outboundTransferRecords WHERE rail='cancellation_refund' AND ledgerEntryId=?",partial.orderId).n,1)
 // Actual bundle variant snapshot, followed by two physical returns of which
 // only one reviewed unit is resellable. Cumulative physical receipt closes
 // the shipment; held proceeds are reduced only by recorded exact refunds.
 const vp=await product(a,true)
 const bo=await direct(vp,2);await payment(bo.orderId,20)
 const bst=(await call(buyer.token,'/api/orders/'+bo.orderId+'/invoice')).data
 assert.equal(bst.items[0].unit,'bundle');assert.equal(bst.items[0].baseUnit,'carton');assert.equal(bst.items[0].bundleSize,4)
 assert.equal(bst.items[0].sku,vp.variantSku);assert.equal(bst.items[0].quantity,2);assert.equal(bst.items[0].unitPrice,10)
 await deliver(vp,bo.orderId)
 const via=sql('SELECT id FROM subOrders WHERE orderId=?',bo.orderId).id
 const item=sql('SELECT id FROM orderItems WHERE subOrderId=?',via).id
 const returnComplaint=(await call(buyer.token,'/api/complaints',{category:'product_quality',title:'Synthetic returned goods quality issue',description:'Disposable fixture: verify physical inspection, refund evidence, and a scoped decision.',orderId:bo.orderId,subOrderId:via})).data
 await call(admin,'/api/admin/complaints/'+returnComplaint.id,{action:'start_review'},'PATCH')
 const afterBuy=productStock(vp.id)
 for(const restockQty of [0,1]){
  const ret=(await call(buyer.token,'/api/orders/'+bo.orderId+'/return',{items:[{itemId:item,quantity:1,reason:'Local inspection'}],shippingMethod:'dropoff'})).data
  await call(admin,'/api/admin/returns/'+ret.id,{action:'approve',refundAmount:10,note:'Synthetic return review'},'PATCH')
  const sellerView=(await call(a.token,'/api/returns/'+ret.id)).data
  assert.equal(sellerView.sellerScoped,true);assert.equal(sellerView.items.length,1);assert.equal(sellerView.estimatedRefund,null)
  assert.deepEqual(sellerView.evidencePhotos,[]);assert.deepEqual(sellerView.refunds,[])
  await call(b.token,'/api/returns/'+ret.id,undefined,'GET',[404])
  const target='/api/seller/returns/'+ret.id+'/confirm-receipt'
  await call(a.token,target,{note:'No inspected quantities'},'POST',[422])
  const body={note:restockQty===0?'Synthetic damaged item excluded from sellable stock':'Synthetic inspected sellable unit',restockItems:[{returnItemId:sellerView.items[0].id,quantity:restockQty}]}
  const pair=await Promise.all([req(a.token,target,body),req(a.token,target,body)])
  assert.deepEqual(pair.map(r=>r.status).sort(),[200,409])
  const received=sql('SELECT restockDetails,itemsRestored FROM returnReceipts WHERE returnRequestId=?',ret.id)
  assert.equal(JSON.parse(received.restockDetails)[0].restockQuantity,restockQty)
  assert.equal(received.itemsRestored,restockQty)
  await call(admin,'/api/admin/returns/'+ret.id+'/refund',{amount:10,method:'bank_transfer',reference:ref(),transferEvidence:proof(10),allocations:[{supplierId:a.sid,source:'held_seller_proceeds',amount:10}],fundingSourceConfirmed:true})
 }
 assert.equal(sql('SELECT status FROM subOrders WHERE id=?',via).status,'returned')
 assert.equal(productStock(vp.id).stockQuantity,afterBuy.stockQuantity+1)
 assert.equal(productStock(vp.id).soldCount,0)
 assert.equal(productStock(vp.id).inventoryRevision,afterBuy.inventoryRevision+2)
 assert.equal(sql('SELECT stockQuantity FROM productVariants WHERE id=?',vp.variantId).stockQuantity,19)
 await call(buyer.token,'/api/orders/'+bo.orderId+'/confirm-receipt',{subOrderId:via},'POST',[409])
 const returnOptions=(await call(admin,'/api/admin/complaints/'+returnComplaint.id)).data
 assert.equal(returnOptions.length,2);assert(returnOptions.every(o=>o.rail==='return_refund'&&o.scopeAmount===10&&o.statementLocator===undefined))
 await call(admin,'/api/admin/complaints/'+returnComplaint.id,{action:'resolve',resolutionNote:'Unrelated order transfer is not a remedy',linkedTransferIds:[cancellationOptions[0].id]},'PATCH',[422])
 await call(admin,'/api/admin/complaints/'+returnComplaint.id,{action:'resolve',resolutionNote:'Both synthetic returned-item refunds already reconciled',linkedTransferIds:returnOptions.map(o=>o.id)},'PATCH')
 const buyerComplaints=(await call(buyer.token,'/api/complaints?status=resolved',undefined,'GET')).data
 assert.equal(buyerComplaints.find(c=>c.id===returnComplaint.id).remedy.transfers.length,2)
 const settlement=(await call(buyer.token,'/api/orders/'+bo.orderId+'/confirm-receipt',{subOrderId:via})).data
 assert.equal(settlement.releasedAmount,0)
 const final=(await call(buyer.token,'/api/orders/'+bo.orderId+'/receipt')).data
 assert.equal(final.verifiedReceived,20);assert.equal(final.verifiedRefunded,20);assert.equal(final.netReceived,0)
 const dashboard=(await call(admin,'/api/admin/dashboard')).data
 assert.equal(dashboard.platformOverview.verifiedGrossOrderReceiptsBDT,40)
 assert.equal(dashboard.platformOverview.recordedRefundsBDT,40)
 assert.equal(dashboard.platformOverview.netRecordedOrderConsiderationBDT,0)
 assert.equal(dashboard.platformOverview.totalRevenueBDT,null)
 assert.equal(dashboard.platformOverview.platformRevenueBDT,null)
 assert.equal(dashboard.platformOverview.activeSuppliers,2)
 assert.equal(dashboard.verifiedReceiptChart.reduce((n,x)=>n+x.value,0),40)
 const analytics=(await call(admin,'/api/admin/analytics')).data.counts
 assert.equal(analytics.verifiedGrossOrderReceiptsBDT,40)
 assert.equal(analytics.recordedRefundsBDT,40)
 assert.equal(analytics.netRecordedOrderConsiderationBDT,0)
 assert.equal(analytics.totalRevenue,null)
 assert.equal(analytics.totalReturnRequests,2)
 assert.equal(analytics.totalDisputes,2)
 await call(buyer.token,'/api/admin/dashboard',undefined,'GET',[403])
 console.log(JSON.stringify({assertions:passes,scopedComplaintRemedy:true,noInventedPlatformRevenue:true,concurrentPartialCancellation:true,pendingClaimProtection:true,shippedGuard:true,paidCancellationEvidence:true,bundleVariantSnapshot:true,inspectedReturnReceipt:true,cumulativeReturn:true,refundReconciliation:true}))
}finally{db.close();await prisma.$disconnect()}
