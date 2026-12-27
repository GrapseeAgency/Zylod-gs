// Ordinary administrator and returned-goods stock conservation on wholesale hundredths; disposable loopback only.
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
const admin=session(),seller=session(),buyer=session(),guest=session()
async function register(role,ss,suffix){const email=role+'-'+suffix+'-'+tag+'@example.invalid';const r=await ss('/api/auth/register',{email,password:pw,authProvider:'email',userType:role,fullName:'Disposable '+suffix,businessName:'Disposable QA',...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})});assert.equal(r.s,201,JSON.stringify(r.j));assert.equal((await ss('/api/auth/login',{email,password:pw})).s,200)}
const getProduct=async id=>(await guest(`/api/products/${id}`)).d
try{
 for(const [r,ss,label] of [['admin',admin,'admin'],['supplier',seller,'seller'],['buyer',buyer,'buyer']])await register(r,ss,label)
 const category=await admin('/api/admin/categories',{name:'RFQ SKU fixture '+tag,isActive:true});assert.equal(category.s,201)
 const address=await buyer('/api/addresses',{label:'Local warehouse',addressLine1:'Disposable QA only',city:'Dhaka',district:'Dhaka',postalCode:'1200',country:'Bangladesh'});assert.equal(address.s,201)
 async function listing(ss,label,variants,extra={}){const r=await ss('/api/supplier/products',{name:'QA '+label+' '+tag,description:'Local synthetic catalog SKU',sku:'QA-'+label+'-'+tag,categoryId:category.d.id,unit:'box',moq:5,basePrice:100,stockQuantity:variants.length?variants.reduce((n,v)=>n+v.stockQuantity,0):20,priceTiers:[],images:[],videos:[],variants,...extra});assert.equal(r.s,201,JSON.stringify(r.j));const ap=await admin('/api/admin/products',{productId:r.d.id,action:'approve',reason:'Local QA'},'PATCH');assert.equal(ap.s,200,JSON.stringify(ap.j));return getProduct(r.d.id)}




 const body={shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true}
 const kg=(label,stock,variants=[])=>listing(seller,label,variants,{unit:'kg',moq:0.1,stockQuantity:stock})
 const direct=(p,quantity,v)=>buyer('/api/orders/create-direct',{...body,productId:p.id,quantity,...(v?{variantId:v.id}:{})})
 const reserve=async(p,quantity,v)=>{
  const r=await buyer('/api/rfq',{title:'Synthetic negotiated weight',description:'Disposable actual weighted RFQ',productId:p.id,quantity,unit:'kg',...(v?{variantId:v.id}:{})});assert.equal(r.s,201,JSON.stringify(r.j))
  const q=await seller('/api/supplier/rfqs/'+r.d.id+'/quote',{offeredProductId:p.id,...(v?{offeredVariantId:v.id}:{}),pricePerUnit:100});assert.equal(q.s,201,JSON.stringify(q.j))
  assert.equal((await buyer('/api/rfq/'+r.d.id+'/quotes/'+q.d.id,{action:'accept',expectedRevision:q.d.revision},'PATCH')).s,200)
  const order=await buyer('/api/rfq/'+r.d.id+'/convert-order',{shippingAddressId:address.d.id,shippingAgreedSeparately:true});assert.equal(order.s,201,JSON.stringify(order.j));return order.d
 }
 const raw=async (p,v,amount)=>{
  const parent=(await db.$queryRaw`SELECT printf('%!.18g',stockQuantity) AS balance, stockQuantity=${amount} AS exact FROM products WHERE id=${p.id}`)[0]
  const child=v?(await db.$queryRaw`SELECT printf('%!.18g',stockQuantity) AS balance, stockQuantity=${amount} AS exact FROM productVariants WHERE id=${v.id}`)[0]:null
  return {parent,child}
 }
 const weighted=await kg('admin cancellation exact',0.8,[{variantName:'Grade',variantValue:'A',stockQuantity:0.8}]),v=weighted.variants[0],ord=await reserve(weighted,0.1,v)
 const cancelled=await admin('/api/admin/orders/'+ord.orderId+'/cancel',{reason:'Disposable exact measurement cancellation'})
 assert.equal(cancelled.s,200,JSON.stringify(cancelled.j));const restored=await raw(weighted,v,0.8)
 const retp=await kg('returned sellable measured lot',2)
 const placed=await direct(retp,1);assert.equal(placed.s,201)
 const payment=await buyer('/api/orders/'+placed.d.orderId+'/payment-submit',{method:'bank_transfer',transactionId:'QA-'+randomUUID(),amount:placed.d.totalAmount});assert.equal(payment.s,201)
 assert.equal((await admin('/api/admin/payments/'+payment.d.paymentId+'/verify',{action:'verify'})).s,200)
 for(const status of ['confirmed','packed','shipped','delivered']) assert.equal((await seller('/api/supplier/orders/'+placed.d.orderId,{status,...(status==='shipped'?{trackingNumber:'QA-'+randomUUID()}: {})},'PATCH')).s,200)
 const riOrder=await db.orderItems.findFirstOrThrow({where:{subOrder:{orderId:placed.d.orderId}}})
 const filing=await buyer('/api/orders/'+placed.d.orderId+'/return',{items:[{itemId:riOrder.id,quantity:1,reason:'Synthetic inspected return measurement'}],shippingMethod:'dropoff'});assert.equal(filing.s,200)
 assert.equal((await admin('/api/admin/returns/'+filing.d.id,{action:'approve',refundAmount:100,note:'Disposable ordinary return review'},'PATCH')).s,200)
 const ri=await db.returnRequestItems.findFirstOrThrow({where:{returnRequestId:filing.d.id}})
 const receipt=quantity=>seller('/api/seller/returns/'+filing.d.id+'/confirm-receipt',{note:'Actual synthetic inspected resellable measurement',restockItems:[{returnItemId:ri.id,quantity}]})
 const adminState=await db.products.findUniqueOrThrow({where:{id:weighted.id}})
 check('actual administrator RFQ cancellation restores the exact 0.80kg parent and variant on the original grid',Number(restored.parent.exact)===1&&Number(restored.child.exact)===1&&adminState.soldCount===0)
 const all=await direct(weighted,0.8,v)
 check('the full restored weighted lot remains exactly sellable through ordinary Buy Now',all.s===201&&Number((await raw(weighted,v,0)).parent.exact)===1&&Number((await raw(weighted,v,0)).child.exact)===1)
 const state=async p=>JSON.stringify(await db.products.findUniqueOrThrow({where:{id:p.id},select:{stockQuantity:true,soldCount:true,inventoryRevision:true}}))
 const before=await state(retp),beforeReturn=await db.returnRequests.findUniqueOrThrow({where:{id:filing.d.id}})
 const fractional=await receipt(0.125)
 const literal=await seller('/api/seller/returns/'+filing.d.id+'/confirm-receipt',JSON.stringify({restockItems:[{returnItemId:ri.id,quantity:'RAW'}]}).replace('"RAW"','0.120000000000000001'),'POST')
 const tiny=await seller('/api/seller/returns/'+filing.d.id+'/confirm-receipt',JSON.stringify({restockItems:[{returnItemId:ri.id,quantity:'RAW'}]}).replace('"RAW"','1e-400'),'POST')
 check('seller declaration of a genuine third decimal or lost numeric token cannot credit rounded or off-grid sellable inventory, record receipt or mutate original approval', [fractional,literal,tiny].every(r=>r.s===422&&/hundredths/i.test(r.j.error??''))&&await state(retp)===before&&await db.returnReceipts.count({where:{returnRequestId:filing.d.id}})===0&&(await db.returnRequests.findUniqueOrThrow({where:{id:filing.d.id}})).status===beforeReturn.status,[fractional.s,literal.s,tiny.s])
 const correct=await receipt(0.12),recorded=await db.returnReceipts.findFirstOrThrow({where:{returnRequestId:filing.d.id}}),details=JSON.parse(recorded.restockDetails)[0],retStock=await db.products.findUniqueOrThrow({where:{id:retp.id}})
 check('exact 0.12kg resellable receipt stores actual received 1kg separately, advances inventory once, leaves the rest outside sellable stock, and records no refund',correct.s===200&&Number((await raw(retp,null,1.12)).parent.exact)===1&&retStock.soldCount===0&&details.receivedQuantity===1&&details.restockQuantity===0.12&&await db.refunds.count({where:{orderId:placed.d.orderId}})===0)
 const next=await direct(retp,1.12)
 check('ordinary checkout can consume all actually resellable 1.12kg after inspected return',next.s===201&&Number((await raw(retp,null,0)).parent.exact)===1)
 const broken=await kg('historical non-grid admin lot',0.8),bo=await reserve(broken,0.1)
 await db.products.update({where:{id:broken.id},data:{stockQuantity:0.699}})
 const brokenBefore=await state(broken),no=await admin('/api/admin/orders/'+bo.orderId+'/cancel',{reason:'Synthetic historical reconciliation'})
 check('administrator cannot silently inflate a genuinely off-grid existing count; no cancellation or stock update',no.s===409&&await state(broken)===brokenBefore&&(await db.subOrders.findFirstOrThrow({where:{orderId:bo.orderId}})).status==='pending')
 const ready=async(o,quantity=1)=>{
  const submitted=await buyer('/api/orders/'+o.orderId+'/payment-submit',{method:'bank_transfer',transactionId:'QA-'+randomUUID(),amount:o.totalAmount});assert.equal(submitted.s,201)
   assert.equal((await admin('/api/admin/payments/'+submitted.d.paymentId+'/verify',{action:'verify'})).s,200)
   for(const status of ['confirmed','packed','shipped','delivered'])assert.equal((await seller('/api/supplier/orders/'+o.orderId,{status,...(status==='shipped'?{trackingNumber:'QA-'+randomUUID()}: {})},'PATCH')).s,200)
   const item=await db.orderItems.findFirstOrThrow({where:{subOrder:{orderId:o.orderId}}})
   const ret=await buyer('/api/orders/'+o.orderId+'/return',{items:[{itemId:item.id,quantity,reason:'Disposable earlier original measurement'}],shippingMethod:'dropoff'});assert.equal(ret.s,200)
   assert.equal((await admin('/api/admin/returns/'+ret.d.id,{action:'approve',refundAmount:Math.round(item.totalPrice*quantity/item.quantity*100)/100,note:'Synthetic approved return record'},'PATCH')).s,200)
   const line=await db.returnRequestItems.findFirstOrThrow({where:{returnRequestId:ret.d.id}})
   return {id:ret.d.id,line}
  }
 const mix=await kg('returned exact grade',0.8,[{variantName:'Grade',variantValue:'First',stockQuantity:0.4},{variantName:'Grade',variantValue:'Second',stockQuantity:0.4}])
 const first=mix.variants.find(v=>v.variantValue==='First'),other=mix.variants.find(v=>v.variantValue==='Second'),mixOrder=await direct(mix,0.1,first)
 assert.equal(mixOrder.s,201,JSON.stringify(mixOrder.j))
 const mixReturn=await ready(mixOrder.d,0.1),mixBefore=await db.products.findUniqueOrThrow({where:{id:mix.id}})
 const mixReceipt=await seller('/api/seller/returns/'+mixReturn.id+'/confirm-receipt',{note:'Synthetic actual returned option',restockItems:[{returnItemId:mixReturn.line.id,quantity:0.1}]})
 const mixAfter=await db.products.findUniqueOrThrow({where:{id:mix.id}}),originalOption=await db.productVariants.findUniqueOrThrow({where:{id:first.id}}),sibling=await db.productVariants.findUniqueOrThrow({where:{id:other.id}})
 check('actual returned fractional variant restores only its original option and exact shared parent, with correct sold count and one revision',mixReceipt.s===200&&Number((await raw(mix,null,0.8)).parent.exact)===1&&Number((await raw(mix,first,0.4)).child.exact)===1&&originalOption.stockQuantity===0.4&&sibling.stockQuantity===0.4&&mixAfter.soldCount===0&&mixAfter.inventoryRevision===mixBefore.inventoryRevision+1)
 const secondary=process.env.QA_PREVIOUS_RETURN_BASE
 if(secondary){
  const u=new URL(secondary);assert(u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname)&&u.pathname==='/'&&!u.username&&!u.password&&!u.search&&!u.hash&&u.origin!==base.origin)
  const oldSeller=session(u.origin)
  assert.equal((await oldSeller('/api/auth/login',{email:'supplier-seller-'+tag+'@example.invalid',password:pw})).s,200)
  const catalog=await kg('actual earlier inspected remainder',3)
  const orderA=await direct(catalog,1),orderB=await direct(catalog,1);assert.equal(orderA.s,201);assert.equal(orderB.s,201)
  const early=await ready(orderA.d),later=await ready(orderB.d)
  const receive=(ss,x,amount)=>ss('/api/seller/returns/'+x.id+'/confirm-receipt',{note:'Disposable inspected actual lot',restockItems:[{returnItemId:x.line.id,quantity:amount}]})
  const old=await receive(oldSeller,early,0.125);assert.equal(old.s,200,JSON.stringify(old.j))
  const originalReceipt=await db.returnReceipts.findFirstOrThrow({where:{returnRequestId:early.id}})
  const legacyStock=await state(catalog)
  const duplicate=await receive(seller,early,0.12),reconcile=await receive(seller,later,0.1)
  check('real earlier third-decimal receipt remains exactly recorded; duplicate and further positive credit to its off-grid stock require reconciliation',JSON.parse(originalReceipt.restockDetails)[0].restockQuantity===0.125&&duplicate.s===409&&reconcile.s===409&&await state(catalog)===legacyStock&&JSON.stringify(await db.returnReceipts.findFirstOrThrow({where:{returnRequestId:early.id}}))===JSON.stringify(originalReceipt)&&await db.returnReceipts.count({where:{returnRequestId:later.id}})===0)
  const zero=await receive(seller,later,0)
  const zeroReceipt=await db.returnReceipts.findFirstOrThrow({where:{returnRequestId:later.id}})
  const afterZero=await db.products.findUniqueOrThrow({where:{id:catalog.id}})
  check('explicit zero resellable receipt records actual original physical return but deliberately leaves prior off-grid sellable stock untouched instead of rounding it',zero.s===200&&JSON.parse(zeroReceipt.restockDetails)[0].restockQuantity===0&&JSON.parse(zeroReceipt.restockDetails)[0].receivedQuantity===1&&zeroReceipt.itemsRestored===0&&afterZero.stockQuantity===1.125&&afterZero.soldCount===0&&await db.refunds.count({where:{orderId:orderB.d.orderId}})===0)
 }
 console.log('TALLY',checks.length,'passed',secondary?'including actual historical third-decimal receipt':'(historical adapter cases not run)')

}catch(error){console.error('RETURN GRID RESTORATION STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
