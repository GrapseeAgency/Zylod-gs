// Actual receipt line measurements from the existing buyer/seller/admin return histories; disposable loopback only.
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





 const body={shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true}
 const p=await listing(seller,'return history weighted option',[{variantName:'Grade',variantValue:'Blue',sku:'QA-RETURN-BLUE',stockQuantity:5}],{unit:'kg',moq:0.1,stockQuantity:5})
 const v=p.variants[0],order=await buyer('/api/orders/create-direct',{...body,productId:p.id,variantId:v.id,quantity:1.25});assert.equal(order.s,201)
 const payment=await buyer('/api/orders/'+order.d.orderId+'/payment-submit',{method:'bank_transfer',transactionId:'QA-'+randomUUID(),amount:order.d.totalAmount});assert.equal(payment.s,201)
 assert.equal((await admin('/api/admin/payments/'+payment.d.paymentId+'/verify',{action:'verify'})).s,200)
 for(const status of ['confirmed','packed','shipped','delivered']) assert.equal((await seller('/api/supplier/orders/'+order.d.orderId,{status,...(status==='shipped'?{trackingNumber:'QA-'+randomUUID()}: {})},'PATCH')).s,200)
 const item=await db.orderItems.findFirstOrThrow({where:{subOrder:{orderId:order.d.orderId}}})
 const filed=await buyer('/api/orders/'+order.d.orderId+'/return',{items:[{itemId:item.id,quantity:1.25,reason:'Synthetic actual return inspection'}],shippingMethod:'dropoff'});assert.equal(filed.s,200)
 assert.equal((await admin('/api/admin/returns/'+filed.d.id,{action:'approve',refundAmount:order.d.totalAmount,note:'Synthetic ordinary approved return'},'PATCH')).s,200)
 const line=await db.returnRequestItems.findFirstOrThrow({where:{returnRequestId:filed.d.id}})
 const received=await seller('/api/seller/returns/'+filed.d.id+'/confirm-receipt',{note:'Synthetic actual inspected resellable fraction',restockItems:[{returnItemId:line.id,quantity:0.12}]});assert.equal(received.s,200,JSON.stringify(received.j))
 const id=filed.d.id
 const reads=async()=>{
  const bl=await buyer('/api/returns'),bd=await buyer('/api/returns/'+id),sl=await seller('/api/seller/returns'),sd=await seller('/api/returns/'+id),al=await admin('/api/admin/returns')
  assert([bl,bd,sl,sd,al].every(r=>r.s===200),JSON.stringify([bl.s,bd.s,sl.s,sd.s,al.s]))
  return {buyerList:bl.d.find(r=>r.id===id).receipts[0],buyerDetail:bd.d.receipts[0],sellerList:sl.d.find(r=>r.id===id).myReceipt,sellerDetail:sd.d.receipts[0],adminList:al.d.returns.find(r=>r.id===id).receipts[0]}
 }
 const facts=await reads(),stored=await db.returnReceipts.findFirstOrThrow({where:{returnRequestId:id}})
 assert.equal(JSON.parse(stored.restockDetails)[0].receivedQuantity,1.25);assert.equal(JSON.parse(stored.restockDetails)[0].restockQuantity,0.12)
 const has=(fact,received,resellable,unit,bundleSize,returnId)=>fact?.measurementEvidence==='recorded'&&Array.isArray(fact.lineMeasurements)&&fact.lineMeasurements.some(l=>l.returnItemId===returnId&&l.receivedQuantity===received&&l.resellableQuantity===resellable&&l.purchaseBasis?.unit===unit&&l.purchaseBasis.bundleSize===bundleSize)
 const originalSnapshot=await db.orders.findUniqueOrThrow({where:{id:order.d.orderId},select:{financialSnapshot:true}})
 check('all five actual participant views expose the same recorded 1.25kg physically received, 0.12kg resellable and original weight basis, not one whole line as quantity',Object.values(facts).every(r=>has(r,1.25,0.12,'kg',null,line.id)&&r.itemsRestored===1&&r.lineMeasurements[0].orderItemId===item.id))
 await db.products.update({where:{id:p.id},data:{name:'Changed legacy listing label',unit:'pcs',bundleSize:50,inventoryRevision:{increment:1}}})
 const afterRename=await reads()
 check('original purchasing basis comes from the actual recorded order rather than a later historical catalog relabel/repack',Object.values(afterRename).every(r=>has(r,1.25,0.12,'kg',null,line.id)))
 await db.orders.update({where:{id:order.d.orderId},data:{financialSnapshot:null}})
 const prior=await reads()
 check('historical receipt with missing order basis retains its exact recorded physical measurements but never invents a purchase unit',Object.values(prior).every(r=>r.measurementEvidence==='recorded'&&r.lineMeasurements[0].receivedQuantity===1.25&&r.lineMeasurements[0].resellableQuantity===0.12&&r.lineMeasurements[0].purchaseBasis===null))
 await db.orders.update({where:{id:order.d.orderId},data:{financialSnapshot:originalSnapshot.financialSnapshot}})
 await db.returnReceipts.update({where:{id:stored.id},data:{restockDetails:null}})
 const legacy=await reads()
 check('older receipt with no line declaration remains explicit unknown rather than assuming all goods were sellable from its line count/value',Object.values(legacy).every(r=>r.measurementEvidence==='unknown'&&r.lineMeasurements===null&&r.itemsRestored===1))
 await db.returnReceipts.update({where:{id:stored.id},data:{restockDetails:JSON.stringify([{...JSON.parse(stored.restockDetails)[0],restockQuantity:2}])}})
 const inconsistent=await reads()
 check('an inconsistent persisted historical declaration cannot claim resellable quantity above actual received',Object.values(inconsistent).every(r=>r.measurementEvidence==='unknown'&&r.lineMeasurements===null))
 await db.returnReceipts.update({where:{id:stored.id},data:{restockDetails:stored.restockDetails}})
 const pa=await listing(seller,'original 25-piece receipt pack',[],{unit:'pcs',bundleSize:25,moq:1,stockQuantity:10}),pb=await listing(secondSeller,'separate measured goods',[],{unit:'kg',moq:0.1,stockQuantity:10})
 const multi=await buyer('/api/orders',{...body,items:[{productId:pa.id,quantity:2},{productId:pb.id,quantity:1}]});assert.equal(multi.s,201,JSON.stringify(multi.j))
 const localPayment=await buyer('/api/orders/'+multi.d.orderId+'/payment-submit',{method:'bank_transfer',transactionId:'QA-'+randomUUID(),amount:multi.d.totalAmount});assert.equal(localPayment.s,201)
 assert.equal((await admin('/api/admin/payments/'+localPayment.d.paymentId+'/verify',{action:'verify'})).s,200)
 for(const ss of [seller,secondSeller])for(const status of ['confirmed','packed','shipped','delivered'])assert.equal((await ss('/api/supplier/orders/'+multi.d.orderId,{status,...(status==='shipped'?{trackingNumber:'QA-'+randomUUID()}: {})},'PATCH')).s,200)
 const orderItems=await db.orderItems.findMany({where:{subOrder:{orderId:multi.d.orderId}}})
 const both=await buyer('/api/orders/'+multi.d.orderId+'/return',{items:orderItems.map(i=>({itemId:i.id,quantity:1,reason:'Synthetic separate supplier goods'})),shippingMethod:'dropoff'});assert.equal(both.s,200)
 assert.equal((await admin('/api/admin/returns/'+both.d.id,{action:'approve',refundAmount:200,note:'Synthetic two-supplier return review'},'PATCH')).s,200)
 const lines=await db.returnRequestItems.findMany({where:{returnRequestId:both.d.id}})
 const alpha=lines.find(l=>l.orderItemId===orderItems.find(i=>i.productId===pa.id).id),beta=lines.find(l=>l.orderItemId===orderItems.find(i=>i.productId===pb.id).id)
 const one=await seller('/api/seller/returns/'+both.d.id+'/confirm-receipt',{note:'Synthetic whole original bundle inspected',restockItems:[{returnItemId:alpha.id,quantity:0}]})
 const two=await secondSeller('/api/seller/returns/'+both.d.id+'/confirm-receipt',{note:'Synthetic separate resellable weighted portion',restockItems:[{returnItemId:beta.id,quantity:0.3}]})
 assert.equal(one.s,200,JSON.stringify(one.j));assert.equal(two.s,200,JSON.stringify(two.j))
 const all=await buyer('/api/returns/'+both.d.id),firstSeller=await seller('/api/returns/'+both.d.id),second=await secondSeller('/api/returns/'+both.d.id),adminAll=await admin('/api/admin/returns')
 const af=all.d.receipts.find(r=>r.supplierId===pa.supplierId),bf=all.d.receipts.find(r=>r.supplierId===pb.supplierId)
 check('two independently received supplier lines retain their own physical and resellable quantities and distinct original units, even explicit zero',has(af,1,0,'bundle',25,alpha.id)&&af.lineMeasurements[0].purchaseBasis.baseUnit==='pcs'&&has(bf,1,0.3,'kg',null,beta.id)&&all.d.receipts.length===2&&adminAll.d.returns.find(r=>r.id===both.d.id).receipts.every(r=>r.measurementEvidence==='recorded'))
 check('each ordinary seller return detail presents only its own actual receipt measurement from the shared buyer return',firstSeller.d.receipts.length===1&&has(firstSeller.d.receipts[0],1,0,'bundle',25,alpha.id)&&second.d.receipts.length===1&&has(second.d.receipts[0],1,0.3,'kg',null,beta.id))
 const snapshot=async()=>JSON.stringify({receipts:await db.returnReceipts.findMany({orderBy:{id:'asc'},select:{id:true,restockDetails:true,itemsRestored:true,createdAt:true}}),orders:await db.orders.findMany({orderBy:{id:'asc'},select:{id:true,paymentStatus:true,totalAmount:true}}),refunds:await db.refunds.count(),products:await db.products.findMany({orderBy:{id:'asc'},select:{id:true,stockQuantity:true,inventoryRevision:true}})})
 const before=await snapshot();await reads();await buyer('/api/returns/'+both.d.id);await admin('/api/admin/returns')
 check('physical receipt reads never create a payment/refund or alter actual saved receipt, purchase amount or inventory',await snapshot()===before&&await db.refunds.count()===0)
 console.log('TALLY',checks.length,'passed')

}catch(error){console.error('RETURN RECEIPT FACTS STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
