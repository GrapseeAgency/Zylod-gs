// Prior genuinely supported local catalog repack and current order stock restoration; no live orders, payments or return logistics.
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



 const oldOrigin=new URL(process.env.QA_PREVIOUS_PACK_BASE??'')
 assert(oldOrigin.protocol==='http:'&&['127.0.0.1','localhost'].includes(oldOrigin.hostname)&&oldOrigin.pathname==='/'&&!oldOrigin.username&&!oldOrigin.password&&!oldOrigin.search&&!oldOrigin.hash&&oldOrigin.origin!==base.origin,'actual prior-version fixture required')
 const oldSeller=session(oldOrigin.origin)
 assert.equal((await oldSeller('/api/auth/login',{email:'supplier-seller-'+tag+'@example.invalid',password:pw})).s,200)
 const body={shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true}
 const purchase=(p)=>buyer('/api/orders/create-direct',{...body,productId:p.id,quantity:2})
 const cancel=id=>buyer('/api/orders/'+id+'/cancel',{})
 const pack=(label)=>listing(seller,label,[],{unit:'pcs',bundleSize:25,moq:1,stockQuantity:10})
 const repackBody=async(p)=>{const current=await db.products.findUniqueOrThrow({where:{id:p.id}})
  return {name:current.name,sku:current.sku,description:current.description,categoryId:category.d.id,unit:current.unit,bundleSize:50,moq:current.moq,basePrice:current.basePrice,stockQuantity:current.stockQuantity,images:[],videos:[],variants:[],priceTiers:[]}}
 const repack=async(p)=>{
  const edit=await repackBody(p)
  const current=await seller('/api/supplier/products/'+p.id,edit,'PATCH')
  assert.equal(current.s,409,JSON.stringify(current.j))
  const old=await oldSeller('/api/supplier/products/'+p.id,edit,'PATCH')
  assert.equal(old.s,200,JSON.stringify(old.j))
  const r=await db.products.findUniqueOrThrow({where:{id:p.id}})
  assert.equal(r.bundleSize,50);return r
 }
 const pp=await pack('historical cancel carton'),ord=await purchase(pp);assert.equal(ord.s,201,JSON.stringify(ord.j))
 const order=await db.orders.findUniqueOrThrow({where:{id:ord.d.orderId},include:{subOrders:{include:{items:true}}}})
 const item=JSON.parse(order.financialSnapshot).shipments[0].items[0]
 assert.equal(item.bundleSize,25);assert.equal(item.quantity,2);assert.equal(item.unit,'bundle')
 const changed=await repack(pp);assert.equal(changed.stockQuantity,8)
 const cancelled=await cancel(order.id),newStock=await db.products.findUniqueOrThrow({where:{id:pp.id}})
 const ap=await pack('historical admin carton'),ao=await purchase(ap);assert.equal(ao.s,201,JSON.stringify(ao.j));await repack(ap)
 const adminCancelled=await admin('/api/admin/orders/'+ao.d.orderId+'/cancel',{reason:'Disposable local reconciliation fixture'})
 const adminStock=await db.products.findUniqueOrThrow({where:{id:ap.id}})
 const rp=await pack('historical returned carton'),ro=await purchase(rp);assert.equal(ro.s,201,JSON.stringify(ro.j))
 const payment=await buyer('/api/orders/'+ro.d.orderId+'/payment-submit',{method:'bank_transfer',transactionId:'QA-'+randomUUID(),amount:ro.d.totalAmount});assert.equal(payment.s,201,JSON.stringify(payment.j))
 const verify=await admin('/api/admin/payments/'+payment.d.paymentId+'/verify',{action:'verify'});assert.equal(verify.s,200,JSON.stringify(verify.j))
 for(const status of ['confirmed','packed','shipped','delivered']){
  const progressed=await seller('/api/supplier/orders/'+ro.d.orderId,{status,...(status==='shipped'?{trackingNumber:'QA-'+randomUUID()}: {})},'PATCH')
  assert.equal(progressed.s,200,JSON.stringify(progressed.j))
 }
 const line=await db.orderItems.findFirstOrThrow({where:{subOrder:{orderId:ro.d.orderId}}})
 const request=await buyer('/api/orders/'+ro.d.orderId+'/return',{items:[{itemId:line.id,quantity:1,reason:'Disposable return inspection of original 25-piece pack'}],shippingMethod:'dropoff'})
 assert.equal(request.s,200,JSON.stringify(request.j))
 const retId=request.d.id
 const approval=await admin('/api/admin/returns/'+retId,{action:'approve',refundAmount:100,note:'Disposable fixture review only'},'PATCH');assert.equal(approval.s,200,JSON.stringify(approval.j))
 const ri=await db.returnRequestItems.findFirstOrThrow({where:{returnRequestId:retId}})
 await repack(rp)
 const receive=await seller('/api/seller/returns/'+retId+'/confirm-receipt',{note:'Local physically received original pack; this is not a real shipment.',restockItems:[{returnItemId:ri.id,quantity:1}]})
 const returnStock=await db.products.findUniqueOrThrow({where:{id:rp.id}})
 const conflict=r=>r.s===409&&/original purchase basis.*reconcile/i.test(r.j.error??'')
 const intact=async id=>db.orders.findUniqueOrThrow({where:{id},include:{subOrders:true,payments:true}})
 const bc=await intact(order.id),ac=await intact(ao.d.orderId),rd=await intact(ro.d.orderId)
 check('buyer cancellation explicitly refuses the known historical pack mismatch and preserves the original pending obligation and count',conflict(cancelled)&&newStock.stockQuantity===8&&newStock.soldCount===2&&newStock.bundleSize===50&&newStock.inventoryRevision===changed.inventoryRevision&&bc.totalAmount===200&&bc.paymentStatus==='unpaid'&&bc.subOrders[0].status==='pending'&&bc.payments.every(p=>p.status==='pending')&&await db.auditLogs.count({where:{entityId:order.id,action:'order_cancelled'}})===0,cancelled.j.error)
 check('admin cancellation also refuses incompatible pack without creating cancellation or refund evidence',conflict(adminCancelled)&&adminStock.stockQuantity===8&&adminStock.soldCount===2&&ac.totalAmount===200&&ac.paymentStatus==='unpaid'&&ac.subOrders[0].status==='pending'&&ac.payments.every(p=>p.status==='pending')&&await db.refunds.count({where:{orderId:ao.d.orderId}})===0,adminCancelled.j.error)
 check('actual approved return receipt cannot credit an old one-25-pack arrival as a current 50-pack or invent a receipt/refund',conflict(receive)&&returnStock.stockQuantity===8&&returnStock.soldCount===2&&rd.subOrders[0].status==='delivered'&&rd.paymentStatus==='paid'&&await db.returnReceipts.count({where:{returnRequestId:retId}})===0&&(await db.returnRequests.findUniqueOrThrow({where:{id:retId}})).status==='approved'&&await db.refunds.count({where:{orderId:ro.d.orderId}})===0,receive.j.error)
 const normal=await pack('same basis matching direct'),proper=await purchase(normal);assert.equal(proper.s,201)
 const same=await cancel(proper.d.orderId),sameStock=await db.products.findUniqueOrThrow({where:{id:normal.id}})
 check('ordinary unchanged original pack still cancels and restores the actual two original bundles',same.s===200&&sameStock.stockQuantity===10&&sameStock.soldCount===0)
 const legacy=await pack('legacy matching actual basis'),oldOrder=await purchase(legacy);assert.equal(oldOrder.s,201)
 await db.orders.update({where:{id:oldOrder.d.orderId},data:{financialSnapshot:null}})
 const legacyCancel=await cancel(oldOrder.d.orderId)
 check('an earlier order with no known precise pack snapshot is not falsely declared incompatible; existing same-basis path remains',legacyCancel.s===200&&(await db.products.findUniqueOrThrow({where:{id:legacy.id}})).stockQuantity===10)
 const basketPack=await pack('original negotiated 25 pack'),carton=await listing(seller,'negotiated divider',[],{unit:'box',moq:1,stockQuantity:10})
 const create=await buyer('/api/rfq',{title:'Disposable exact negotiated basket',description:'Original two purchasing lines',basketLines:[{productId:basketPack.id,quantity:2,unit:'bundle'},{productId:carton.id,quantity:1,unit:'box'}]})
 assert.equal(create.s,201,JSON.stringify(create.j))
 const quote=await seller('/api/supplier/rfqs/'+create.d.id+'/quote',{lines:create.d.items.map(it=>({requestItemId:it.id,pricePerUnit:85}))});assert.equal(quote.s,201,JSON.stringify(quote.j))
 assert.equal((await buyer('/api/rfq/'+create.d.id+'/quotes/'+quote.d.id,{action:'accept',expectedRevision:quote.d.revision},'PATCH')).s,200)
 const negotiated=await buyer('/api/rfq/'+create.d.id+'/convert-order',{shippingAddressId:address.d.id,shippingAgreedSeparately:true});assert.equal(negotiated.s,201,JSON.stringify(negotiated.j))
 const basketChanged=await repack(basketPack),cartonBefore=await db.products.findUniqueOrThrow({where:{id:carton.id}})
 const noBasket=await cancel(negotiated.d.orderId),cartonAfter=await db.products.findUniqueOrThrow({where:{id:carton.id}})
 check('negotiated whole-basket cancellation refuses one incompatible original purchasing line without restoring any other exact item',conflict(noBasket)&&cartonAfter.stockQuantity===cartonBefore.stockQuantity&&cartonAfter.inventoryRevision===cartonBefore.inventoryRevision&&(await db.products.findUniqueOrThrow({where:{id:basketPack.id}})).inventoryRevision===basketChanged.inventoryRevision&&(await intact(negotiated.d.orderId)).subOrders.every(so=>so.status==='pending'))
 const eligible=await pack('same basis admin restore'),eo=await purchase(eligible);assert.equal(eo.s,201)
 const acceptedAdmin=await admin('/api/admin/orders/'+eo.d.orderId+'/cancel',{reason:'Synthetic same basis cancellation'})
 check('the existing admin unpaid cancellation works for exact same basis without new financial behavior',acceptedAdmin.s===200&&(await db.products.findUniqueOrThrow({where:{id:eligible.id}})).stockQuantity===10&&await db.refunds.count({where:{orderId:eo.d.orderId}})===0)
 const sameReturn=await pack('matching original returned pack'),retOrder=await purchase(sameReturn);assert.equal(retOrder.s,201)
 const pending=await buyer('/api/orders/'+retOrder.d.orderId+'/payment-submit',{method:'bank_transfer',transactionId:'QA-'+randomUUID(),amount:retOrder.d.totalAmount});assert.equal(pending.s,201)
 assert.equal((await admin('/api/admin/payments/'+pending.d.paymentId+'/verify',{action:'verify'})).s,200)
 for(const status of ['confirmed','packed','shipped','delivered'])assert.equal((await seller('/api/supplier/orders/'+retOrder.d.orderId,{status,...(status==='shipped'?{trackingNumber:'QA-'+randomUUID()}: {})},'PATCH')).s,200)
 const retLine=await db.orderItems.findFirstOrThrow({where:{subOrder:{orderId:retOrder.d.orderId}}})
 const filed=await buyer('/api/orders/'+retOrder.d.orderId+'/return',{items:[{itemId:retLine.id,quantity:1,reason:'Synthetic same basis return'}],shippingMethod:'dropoff'});assert.equal(filed.s,200)
 assert.equal((await admin('/api/admin/returns/'+filed.d.id,{action:'approve',refundAmount:100,note:'Synthetic ordinary return approval'},'PATCH')).s,200)
 const receivedLine=await db.returnRequestItems.findFirstOrThrow({where:{returnRequestId:filed.d.id}})
 const got=await seller('/api/seller/returns/'+filed.d.id+'/confirm-receipt',{note:'Synthetic original pack inspected',restockItems:[{returnItemId:receivedLine.id,quantity:1}]})
 const gotStock=await db.products.findUniqueOrThrow({where:{id:sameReturn.id}})
 check('same-basis approved receipt continues to record the physically returned original quantity and no refund transaction',got.s===200&&gotStock.stockQuantity===9&&gotStock.soldCount===1&&await db.returnReceipts.count({where:{returnRequestId:filed.d.id}})===1&&await db.refunds.count({where:{orderId:retOrder.d.orderId}})===0)
 console.log('TALLY',checks.length,'passed against actual prior-version seller editor')

}catch(error){console.error('HISTORICAL PACK RESTORATION STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
