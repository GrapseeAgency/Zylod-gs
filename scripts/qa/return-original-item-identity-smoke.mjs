// Verify seller packing identity on actual ordinary orders using only disposable fixtures.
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


 const first='Raw '+tag,second='Polished '+tag
 const cloth=await listing(seller,'ordered finish',[
  {variantName:'Finish',variantValue:first,sku:'RAW-'+tag,stockQuantity:12},
  {variantName:'Finish',variantValue:second,sku:'POL-'+tag,stockQuantity:12}
 ],{unit:'pcs',bundleSize:6,moq:1})
 const cat=await db.products.findUniqueOrThrow({where:{id:cloth.id},include:{variants:true}}),a=cat.variants.find(x=>x.variantValue===first),b=cat.variants.find(x=>x.variantValue===second)
 const account=await db.users.findFirstOrThrow({where:{email:'buyer-buyer-'+tag+'@example.invalid'}})
 await db.wallets.create({data:{userId:account.id,balance:1000}})
 const r=await buyer('/api/orders',{shippingAddressId:address.d.id,paymentMethod:'wallet',acceptSeparateShipping:true,items:[{productId:cat.id,variantId:a.id,quantity:1.25},{productId:cat.id,variantId:b.id,quantity:2}]},'POST',{'Idempotency-Key':randomUUID()});assert.equal(r.s,201,JSON.stringify(r.j))
 const order=await db.orders.findFirstOrThrow({where:{subOrders:{some:{items:{some:{productId:cat.id}}}}},include:{subOrders:{include:{items:true}}}})
 const shipment=order.subOrders[0],saved=order.financialSnapshot,stored=JSON.parse(saved).shipments[0].items
 assert.equal(stored.length,2);assert.equal(stored.find(i=>i.variantSku===a.sku)?.quantity,1.25)
 // Name-only edit through the production supplier entry point; quantities, packs and the ordered option identities are unchanged.
 const get=(await seller('/api/supplier/products/'+cat.id)).d
 const rename=await seller('/api/supplier/products/'+cat.id,{...get,brand:undefined,name:'Today’s name '+tag,categoryId:cat.categoryId,expectedUpdatedAt:get.updatedAt,expectedInventoryRevision:get.inventoryRevision,
 variants:get.variants.map(v=>({id:v.id,variantName:v.variantName,variantValue:v.variantValue,sku:v.sku,stockQuantity:v.stockQuantity,priceOverride:v.priceOverride})),images:[],videos:[],priceTiers:[]},'PATCH')
 assert.equal(rename.s,200,JSON.stringify(rename.j))
 for(const status of ['confirmed','packed','shipped','delivered']){
   const transition=await seller('/api/supplier/orders/'+order.id,{status,subOrderId:shipment.id,...(status==='shipped'?{trackingNumber:'LOCAL-'+tag}:{})},'PATCH')
   assert.equal(transition.s,200,JSON.stringify(transition.j))
 }
 const oa=shipment.items.find(i=>i.variantId===a.id),ob=shipment.items.find(i=>i.variantId===b.id)
 const file=await buyer('/api/orders/'+order.id+'/return',{items:[{itemId:oa.id,quantity:0.25,reason:'Raw finish mark'},{itemId:ob.id,quantity:1.5,reason:'Polished finish mark'}],shippingMethod:'dropoff'})
 assert.equal(file.s,200,JSON.stringify(file.j))
 const details=async ss=>{const r=await ss('/api/returns/'+file.d.id);assert.equal(r.s,200,JSON.stringify(r.j));return r.d}
 const sr=await seller('/api/seller/returns');assert.equal(sr.s,200)
 const list=(Array.isArray(sr.d)?sr.d:sr.d.returns).find(i=>i.id===file.d.id)
 const det=await details(seller)
 if(process.env.QA_INTAKE_BASELINE==='1'){
   check('previous intake uses new catalog name and has no captured option SKU',list.items.every(i=>i.productName===rename.d.name&&!i.pickingIdentity))
   check('previous detail cannot identify returned options from its lines',det.items.every(i=>!i.pickingIdentity&&!i.productName))
 }else{
   const originalValue=(await db.orders.findUniqueOrThrow({where:{id:order.id}})).financialSnapshot
   for(const [label,rows] of [['intake',list.items],['seller detail',det.items],['buyer detail',(await details(buyer)).items]]){
     const one=rows.find(i=>i.orderItemId===oa.id),two=rows.find(i=>i.orderItemId===ob.id)
     check(label+' reads original names and both specific purchased options',one.pickingIdentity.productName===cat.name&&one.pickingIdentity.variantSku===a.sku&&one.pickingIdentity.variantLabel==='Finish: '+first&&two.pickingIdentity.variantSku===b.sku&&two.pickingIdentity.variantLabel==='Finish: '+second)
     check(label+' keeps requested fractional quantity separate from the original bought quantity',one.quantity===0.25&&two.quantity===1.5&&one.purchaseBasis.bundleSize===6&&two.purchaseBasis.baseUnit==='pcs')
   }
   check('eligible requested line value is not a refund, seller obligation or cash received',list.requestedLineValueBDT===175&&list.sellerShare===175&&list.recordedSupplierRefundFundingBDT===null&&await db.refunds.count({where:{orderId:order.id}})===0)
   check('inspection read does not mutate original receipt, filing, stock or money',saved===originalValue&&(await db.returnRequests.findUniqueOrThrow({where:{id:file.d.id}})).status==='pending'&&await db.returnReceipts.count({where:{returnRequestId:file.d.id}})===0&&(await db.productVariants.findUniqueOrThrow({where:{id:a.id}})).stockQuantity===10.75)
   // Preload a distinct, already-recorded settlement for this read-side test;
   // this is not an instruction to execute a money transfer or verify a provider.
   const hold=await db.escrowAccounts.findFirstOrThrow({where:{orderId:order.id,supplierId:shipment.supplierId}})
   const operator=await db.users.findFirstOrThrow({where:{email:'admin-admin-'+tag+'@example.invalid'}})
   await db.$transaction(async tx=>{
     const paidBack=await tx.refunds.create({data:{orderId:order.id,buyerId:order.buyerId,returnRequestId:file.d.id,amount:6.75,reference:'isolated-'+tag,method:'cash',status:'processed',processedById:operator.id}})
     await tx.refundFundingAllocations.create({data:{refundId:paidBack.id,orderId:order.id,returnRequestId:file.d.id,supplierId:shipment.supplierId,source:'held_seller_proceeds',amount:6.75,escrowAccountId:hold.id}})
   })
   const after=await seller('/api/seller/returns'),row=(Array.isArray(after.d)?after.d:after.d.returns).find(i=>i.id===file.d.id)
   check('separate recorded supplier funding is not the notional requested line value',row.requestedLineValueBDT===175&&row.recordedSupplierRefundFundingBDT===6.75)
 }
 console.log('Supplier intake checks',checks.length,'passed')
}catch(e){console.error(e);process.exitCode=1}finally{await db.$disconnect()}
