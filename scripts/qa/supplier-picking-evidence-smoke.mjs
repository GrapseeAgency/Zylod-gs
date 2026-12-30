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
 const r=await buyer('/api/orders',{shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true,items:[{productId:cat.id,variantId:a.id,quantity:1.25},{productId:cat.id,variantId:b.id,quantity:2}]},'POST',{'Idempotency-Key':randomUUID()});assert.equal(r.s,201,JSON.stringify(r.j))
 const order=await db.orders.findFirstOrThrow({where:{subOrders:{some:{items:{some:{productId:cat.id}}}}},include:{subOrders:{include:{items:true}}}})
 const shipment=order.subOrders[0],saved=order.financialSnapshot,stored=JSON.parse(saved).shipments[0].items
 assert.equal(stored.length,2);assert.equal(stored.find(i=>i.variantSku===a.sku)?.quantity,1.25)
 // Name-only edit through the production supplier entry point; quantities, packs and the ordered option identities are unchanged.
 const get=(await seller('/api/supplier/products/'+cat.id)).d
 const rename=await seller('/api/supplier/products/'+cat.id,{...get,brand:undefined,name:'Today’s name '+tag,categoryId:cat.categoryId,expectedUpdatedAt:get.updatedAt,expectedInventoryRevision:get.inventoryRevision,
 variants:get.variants.map(v=>({id:v.id,variantName:v.variantName,variantValue:v.variantValue,sku:v.sku,stockQuantity:v.stockQuantity,priceOverride:v.priceOverride})),images:[],videos:[],priceTiers:[]},'PATCH')
 assert.equal(rename.s,200,JSON.stringify(rename.j))
 const detail=await seller('/api/supplier/orders/'+order.id);assert.equal(detail.s,200)
 const archive=await seller('/api/supplier/orders?orderId='+order.id);assert.equal(archive.s,200)
 const detailRows=detail.d.subOrders[0].items,archiveRows=(Array.isArray(archive.d)?archive.d:archive.d.orders)[0].items
 if(process.env.QA_PICK_BASELINE==='1'){
   check('prior archive replaces ordered name with renamed catalog and cannot distinguish the two option SKUs',archiveRows.length===2&&archiveRows.every(i=>i.name===rename.d.name&&!i.variantSku&&!i.pickingIdentity))
   check('prior packing detail lacks original option labels despite real recorded purchase',detailRows.length===2&&detailRows.every(i=>i.product.name===rename.d.name&&!i.variant&&!i.pickingIdentity))
 }else{
   for(const [label,rows] of [['archive',archiveRows],['detail',detailRows]]){
    const pa=rows.find(x=>x.id===shipment.items.find(i=>i.variantId===a.id).id),pb=rows.find(x=>x.id===shipment.items.find(i=>i.variantId===b.id).id)
    check(label+' preserves original two individual option labels and SKUs after catalog rename',pa.pickingIdentity?.productName===cat.name&&pa.pickingIdentity.variantLabel==='Finish: '+first&&pa.pickingIdentity.variantSku===a.sku&&pb.pickingIdentity.variantLabel==='Finish: '+second&&pb.pickingIdentity.variantSku===b.sku)
    check(label+' preserves exact bundle purchase and fractional amounts',(label!=='archive'||pa.unit==='bundle')&&pa.quantity===1.25&&pa.purchaseBasis.bundleSize===6&&pb.quantity===2&&pa.pickingIdentity.productSku===cat.sku&&pa.pickingIdentity.evidence==='order_time')
   }
   const buyerId=order.buyerId,legacy=await db.orders.create({data:{buyerId,orderNumber:'old-pick-'+tag,totalAmount:100}})
   const sub=await db.subOrders.create({data:{orderId:legacy.id,supplierId:shipment.supplierId,subtotal:100}})
   await db.orderItems.create({data:{productId:cat.id,variantId:a.id,subOrderId:sub.id,quantity:1,unitPrice:100,totalPrice:100}})
   const old=(await seller('/api/supplier/orders/'+legacy.id)).d.subOrders[0].items[0]
   check('no original variant or SKU invented where order-time record is missing',old.pickingIdentity===null&&old.purchaseBasis===null)
   check('historical receipt byte-for-byte unchanged with original line stock quantities',saved===(await db.orders.findUniqueOrThrow({where:{id:order.id}})).financialSnapshot&&(await db.productVariants.findUniqueOrThrow({where:{id:a.id}})).stockQuantity===10.75&&(await db.productVariants.findUniqueOrThrow({where:{id:b.id}})).stockQuantity===10)
 }
 console.log('Supplier picking checks',checks.length,'passed')
}catch(e){console.error(e);process.exitCode=1}finally{await db.$disconnect()}
