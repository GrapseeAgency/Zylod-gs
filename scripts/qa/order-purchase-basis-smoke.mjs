// Existing buyer/supplier order and return original purchase unit facts, disposable loopback only.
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







 const p=await listing(seller,'ordinary purchased bundle',[],{unit:'pcs',bundleSize:25,moq:1,stockQuantity:20})
 const order=await buyer('/api/orders/create-direct',{productId:p.id,quantity:2,shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true});assert.equal(order.s,201)
 const orderId=order.d.orderId,real=await db.orders.findUniqueOrThrow({where:{id:orderId}})
 const original=JSON.parse(real.financialSnapshot).shipments[0].items[0]
 assert.equal(original.unit,'bundle');assert.equal(original.bundleSize,25);assert.equal(original.quantity,2)
 const bd=await buyer('/api/orders/'+orderId),sd=await seller('/api/supplier/orders/'+orderId),bs=await buyer('/api/orders'),ss=await seller('/api/supplier/orders')
 const buyerLine=bd.d.subOrders[0].items[0],sellerLine=sd.d.subOrders[0].items[0],buyerList=bs.d.find(o=>o.id===orderId).subOrders[0].items[0],sellerList=ss.j.orders.find(o=>o.orderId===orderId).items[0]
 assert.equal(buyerLine.product.unit,'pcs');assert.equal(sellerLine.product.unit,'pcs');assert.equal(buyerList.product.unit,'pcs');assert.equal(sellerList.unit,'pcs')
 const has=(i,unit,baseUnit,bundleSize)=>i?.purchaseBasis?.unit===unit&&i.purchaseBasis.baseUnit===baseUnit&&i.purchaseBasis.bundleSize===bundleSize
 check('ordinary buyer/supplier detail and their existing order lists know two purchased 25-piece bundles while retaining current catalog label separately',[buyerLine,sellerLine,buyerList,sellerList].every(i=>i.quantity===2&&has(i,'bundle','pcs',25)))
 const payment=await buyer('/api/orders/'+orderId+'/payment-submit',{method:'bank_transfer',transactionId:'QA-'+randomUUID(),amount:order.d.totalAmount});assert.equal(payment.s,201)
 assert.equal((await admin('/api/admin/payments/'+payment.d.paymentId+'/verify',{action:'verify'})).s,200)
 for(const status of ['confirmed','packed','shipped','delivered'])assert.equal((await seller('/api/supplier/orders/'+orderId,{status,...(status==='shipped'?{trackingNumber:'QA-'+randomUUID()}: {})},'PATCH')).s,200)
 const item=await db.orderItems.findFirstOrThrow({where:{subOrder:{orderId}}})
 const filed=await buyer('/api/orders/'+orderId+'/return',{items:[{itemId:item.id,quantity:1,reason:'Synthetic original one-bundle return'}],shippingMethod:'dropoff'});assert.equal(filed.s,200)
 const id=filed.d.id,retBuyer=await buyer('/api/returns/'+id),retSeller=await seller('/api/seller/returns'),retList=await buyer('/api/returns'),retAdmin=await admin('/api/admin/returns')
 const rows=[retBuyer.d.items[0],retSeller.d.find(r=>r.id===id).items[0],retList.d.find(r=>r.id===id).items[0],retAdmin.d.returns.find(r=>r.id===id).items[0]]
 assert.equal(rows[1].unit,'pcs')
 check('pre-receipt buyer/detail/list, seller and admin return items label the one requested original bundle, not one piece',rows.every(i=>i.quantity===1&&has(i,'bundle','pcs',25)))
 await db.products.update({where:{id:p.id},data:{name:'Legacy current renamed pack',bundleSize:50,inventoryRevision:{increment:1}}})
 const orderAfter=(await buyer('/api/orders/'+orderId)).d.subOrders[0].items[0],sellerAfter=(await seller('/api/supplier/orders/'+orderId)).d.subOrders[0].items[0],
  receiptBefore=(await seller('/api/seller/returns')).d.find(r=>r.id===id).items[0]
 check('actual original purchase terms survive older catalog repack; current product name is not used to reconstruct pack basis',[orderAfter,sellerAfter,receiptBefore].every(i=>has(i,'bundle','pcs',25)))
 await db.orders.update({where:{id:orderId},data:{financialSnapshot:null}})
 const unknownOrder=(await buyer('/api/orders/'+orderId)).d.subOrders[0].items[0],unknownSupplier=(await seller('/api/supplier/orders/'+orderId)).d.subOrders[0].items[0],
  unknownReturn=(await buyer('/api/returns/'+id)).d.items[0],unknownSeller=(await seller('/api/seller/returns')).d.find(r=>r.id===id).items[0]
 check('missing legacy purchase snapshot does not invent a pack on either order or return even with current nonempty bundle catalog',[unknownOrder,unknownSupplier,unknownReturn,unknownSeller].every(i=>i.purchaseBasis===null))
 await db.orders.update({where:{id:orderId},data:{financialSnapshot:real.financialSnapshot}})
 const pp=await listing(seller,'negotiated actual pack',[],{unit:'pcs',bundleSize:24,moq:1,stockQuantity:10}),kg=await listing(seller,'negotiated exact weight',[],{unit:'kg',moq:0.1,stockQuantity:10})
 const rfq=await buyer('/api/rfq',{title:'Synthetic purchase basis basket',description:'Exact measured and packed requirements',basketLines:[{productId:pp.id,quantity:2,unit:'bundle'},{productId:kg.id,quantity:1.25,unit:'kg'}]})
 assert.equal(rfq.s,201,JSON.stringify(rfq.j));const quote=await seller('/api/supplier/rfqs/'+rfq.d.id+'/quote',{lines:rfq.d.items.map(i=>({requestItemId:i.id,pricePerUnit:55}))});assert.equal(quote.s,201)
 assert.equal((await buyer('/api/rfq/'+rfq.d.id+'/quotes/'+quote.d.id,{action:'accept',expectedRevision:quote.d.revision},'PATCH')).s,200)
 const negotiated=await buyer('/api/rfq/'+rfq.d.id+'/convert-order',{shippingAddressId:address.d.id,shippingAgreedSeparately:true});assert.equal(negotiated.s,201)
 const nr=(await buyer('/api/orders/'+negotiated.d.orderId)).d,sr=(await seller('/api/supplier/orders/'+negotiated.d.orderId)).d
 const correctBasket=r=>{const rows=r.subOrders[0].items;return has(rows.find(i=>i.productId===pp.id),'bundle','pcs',24)&&has(rows.find(i=>i.productId===kg.id),'kg','kg',null)&&r.procurement?.evidence==='verified_at_conversion'}
 check('actual negotiated whole basket retains different original purchase units alongside existing exact RFQ provenance for both parties',correctBasket(nr)&&correctBasket(sr))
 const pa=await listing(seller,'ordinary own box',[],{unit:'box',moq:1,stockQuantity:10}),pb=await listing(secondSeller,'ordinary separate kg',[],{unit:'kg',moq:0.1,stockQuantity:10})
 const multi=await buyer('/api/orders',{shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true,items:[{productId:pa.id,quantity:2},{productId:pb.id,quantity:0.5}]});assert.equal(multi.s,201)
 const buyerMulti=(await buyer('/api/orders/'+multi.d.orderId)).d,sellerA=(await seller('/api/supplier/orders/'+multi.d.orderId)).d,sellerB=(await secondSeller('/api/supplier/orders/'+multi.d.orderId)).d
 check('real ordinary multi-supplier cart order preserves each original buy unit in buyer detail and each supplier’s existing shipment view',buyerMulti.subOrders.length===2&&has(buyerMulti.subOrders.flatMap(s=>s.items).find(i=>i.productId===pa.id),'box','box',null)&&has(sellerA.subOrders[0].items[0],'box','box',null)&&has(sellerB.subOrders[0].items[0],'kg','kg',null)&&sellerA.subOrders.length===1&&sellerB.subOrders.length===1)
 const snapshot=async()=>JSON.stringify({order:await db.orders.findMany({orderBy:{id:'asc'},select:{id:true,financialSnapshot:true,paymentStatus:true,totalAmount:true}}),quantities:await db.products.findMany({orderBy:{id:'asc'},select:{id:true,stockQuantity:true,soldCount:true,inventoryRevision:true}}),refunds:await db.refunds.count(),returns:await db.returnRequests.findMany({orderBy:{id:'asc'},select:{id:true,status:true}})})
 const before=await snapshot();await buyer('/api/orders/'+orderId);await seller('/api/supplier/orders/'+orderId);await buyer('/api/returns/'+id);await seller('/api/seller/returns')
 check('read-only purchase basis changes no actual eligibility, snapshot, inventory or financial/return decision',await snapshot()===before&&await db.refunds.count()===0)
 console.log('TALLY',checks.length,'passed')

}catch(error){console.error('ORDER PURCHASE BASIS VIEW STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
