// Actual ordinary seller edit and stock/identity preservation. Synthetic disposable data only.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {PrismaClient} from '@prisma/client'
import {realpathSync} from 'node:fs'
import {dirname,isAbsolute,resolve} from 'node:path'
const baseUrl=new URL(process.env.QA_BASE??'http://127.0.0.1:3147'),base=baseUrl.origin,dbpath=process.env.DATABASE_URL??''
if(!dbpath.startsWith('file:/'))throw Error('Disposable SQLite required')
const file=realpathSync(dbpath.slice(5)),root=process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP?realpathSync(process.env.RUNNER_TEMP):'/tmp',media=process.env.KYC_PRIVATE_DIR??''
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||dbpath!=='file:'+file||!file.startsWith(root+'/')||!isAbsolute(media)||!resolve(media).startsWith(dirname(file)+'/')||baseUrl.protocol!=='http:'||!['127.0.0.1','localhost'].includes(baseUrl.hostname)||baseUrl.pathname!=='/'||baseUrl.username||baseUrl.password||baseUrl.search||baseUrl.hash)throw Error('Disposable SQLite/private media and loopback only')
const db=new PrismaClient()
const tag=randomUUID().slice(0,8)
let checks=0
async function request(token,path,method='GET',body,headers={}){
 const r=await fetch(base+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body instanceof FormData?{}:{'Content-Type':'application/json'}),...headers},body:body===undefined?undefined:body instanceof FormData?body:JSON.stringify(body)})
 checks++;return {status:r.status,json:await r.json()}
}
async function call(token,path,method='GET',body,expect=200,headers={}){const r=await request(token,path,method,body,headers);assert.equal(r.status,expect,method+' '+path+' '+JSON.stringify(r.json));return r.json}
const reg=(role,i)=>call('','/api/auth/register','POST',{userType:role,authProvider:'email',email:role+'-'+tag+'@example.invalid',password:randomUUID()+'-Aa1!',fullName:'Synthetic product edit',businessName:'Synthetic '+i,...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})},201,{'X-Forwarded-For':'192.0.2.'+(i+1)})
try{
 const admin=await reg('admin',0),seller=await reg('supplier',1),buyer=await reg('buyer',2),owner=await db.supplierProfiles.findUniqueOrThrow({where:{userId:seller.user.id}})
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2RYAAAAASUVORK5CYII=','base64')
 for(const type of ['trade_license','tin_certificate','nid_front','bank_statement']){
  const f=new FormData();f.append('type',type);f.append('file',new Blob([png],{type:'image/png'}),'local-only.png')
  const doc=(await call(seller.token,'/api/supplier/verification','POST',f,201)).data;await call(admin.token,'/api/supplier/verification/'+doc.id,'PATCH',{status:'verified'})
 }
 await call(admin.token,'/api/admin/suppliers','PATCH',{supplierId:owner.id,action:'approve'})
 const categoryId=(await call(admin.token,'/api/admin/categories','POST',{name:'Synthetic edit category '+tag,isActive:true},201)).data.id
 const body={name:'Synthetic '+tag,categoryId,description:'Original synthetic listing',unit:'kg',moq:1,basePrice:15,stockQuantity:10.5,images:[],priceTiers:[],variants:[{variantName:'Size',variantValue:'A',sku:'local-'+tag+'-a',stockQuantity:5.5,priceOverride:12.50},{variantName:'Size',variantValue:'B',sku:'local-'+tag+'-b',stockQuantity:5}]}
 const p=(await call(seller.token,'/api/supplier/products','POST',body,201)).data
 await call(admin.token,'/api/admin/products','PATCH',{productId:p.id,action:'approve',reason:'Only synthetic test'})
 const a=p.variants.find(v=>v.variantValue==='A'),b=p.variants.find(v=>v.variantValue==='B')
 const addr=(await call(buyer.token,'/api/addresses','POST',{label:'Synthetic fixture',addressLine1:'Synthetic local address',city:'Dhaka',district:'Dhaka',postalCode:'1200'},201)).data.id
 const cartResult=await request(buyer.token,'/api/cart','POST',{productId:p.id,variantId:a.id,quantity:1.25})
 assert([200,201].includes(cartResult.status),JSON.stringify(cartResult))
 const order=(await call(buyer.token,'/api/orders/create-direct','POST',{productId:p.id,variantId:b.id,quantity:1.25,shippingAddressId:addr,paymentMethod:'bank_transfer',acceptSeparateShipping:true},201,{'Idempotency-Key':randomUUID()})).data
 const location=(await call(seller.token,'/api/supplier/warehouses','POST',{name:'Fixture location',addressLine1:'Synthetic A',city:'Dhaka',district:'Dhaka'},201)).data
 const s=(await call(seller.token,'/api/supplier/warehouse-stock?limit=50')).data
 const va=s.items.find(r=>r.variantId===a.id)
 await call(seller.token,'/api/supplier/warehouse-stock','PATCH',{reason:'Synthetic exact location count',updates:[{productId:p.id,variantId:a.id,inventoryRevision:va.inventoryRevision,allocationRevision:va.allocationRevision,locationScope:s.locationScope,locations:[{warehouseId:location.id,quantity:2.25}],unallocatedQuantity:3.25}]})
 const before=(await call(seller.token,'/api/supplier/products/'+p.id)).data
 const current={...body,description:'Edited ordinary listing description',stockQuantity:before.stockQuantity,variants:before.variants.map(v=>({variantName:v.variantName,variantValue:v.variantValue,sku:v.sku,stockQuantity:v.stockQuantity,priceOverride:v.priceOverride}))}
 assert.equal(await db.cartItems.count({where:{variantId:a.id}}),1)
 assert.equal(await db.orderItems.count({where:{variantId:b.id}}),1)
 assert.equal(await db.warehouseSkuStocks.count({where:{variantId:a.id}}),1)
 const editPath='/api/supplier/products/'+p.id
 const legacy=(await call(seller.token,editPath,'PATCH',current)).data
 const ids=x=>x.variants.map(v=>v.id).sort()
 assert.deepEqual(ids(legacy),ids(before));assert.equal(legacy.inventoryRevision,before.inventoryRevision)
 assert.equal(legacy.description,current.description)
 assert.equal(await db.cartItems.count({where:{variantId:a.id}}),1)
 assert.equal(await db.orderItems.count({where:{variantId:b.id}}),1)
 assert.equal(await db.warehouseSkuStocks.count({where:{variantId:a.id}}),1)
 assert.equal((await call(seller.token,'/api/supplier/warehouse-stock?limit=50')).data.items.find(r=>r.variantId===a.id).status,'current')
 const build=(x,extra={})=>({...body,name:x.name,description:x.description,basePrice:x.basePrice,stockQuantity:x.stockQuantity,
  expectedInventoryRevision:x.inventoryRevision,expectedUpdatedAt:x.updatedAt,variants:x.variants.map(v=>({id:v.id,variantName:v.variantName,variantValue:v.variantValue,sku:v.sku??undefined,stockQuantity:v.stockQuantity,priceOverride:v.priceOverride})),...extra})
 const currentProduct=async()=>(await call(seller.token,editPath)).data
 const price=build(legacy,{basePrice:18,description:'Explicit same identities'})
 price.variants.find(v=>v.id===a.id).priceOverride=12.75
 const priced=(await call(seller.token,editPath,'PATCH',price)).data
 assert.deepEqual(ids(priced),ids(before));assert.equal(priced.inventoryRevision,before.inventoryRevision);assert.equal(priced.basePrice,18);assert.equal(priced.variants.find(v=>v.id===a.id).priceOverride,12.75)
 const stale=build(priced)
 await call(buyer.token,'/api/orders/'+order.orderId+'/cancel','POST',{})
 const afterCancel=await currentProduct();assert.equal(afterCancel.stockQuantity,10.5);assert.equal(afterCancel.variants.find(v=>v.id===b.id).stockQuantity,5);assert.equal(afterCancel.inventoryRevision,priced.inventoryRevision+1)
 assert.equal((await call(seller.token,editPath,'PATCH',stale,409)).code,'PRODUCT_EDIT_STALE')
 // Legacy callers may still edit metadata with unchanged exact current
 // quantities, but cannot restore stale absolute inventory after a sale.
 const unsafeLegacy={...stale};delete unsafeLegacy.expectedInventoryRevision;delete unsafeLegacy.expectedUpdatedAt;unsafeLegacy.variants=unsafeLegacy.variants.map(({id,...v})=>v)
 assert.equal((await call(seller.token,editPath,'PATCH',unsafeLegacy,409)).code,'PRODUCT_EDIT_REVISION_REQUIRED')
 assert.equal((await currentProduct()).stockQuantity,10.5)
 const wrong=build(afterCancel);wrong.variants[0].id='missing-synthetic-variant'
 assert.equal((await call(seller.token,editPath,'PATCH',wrong,409)).code,'PRODUCT_VARIANT_CHANGED')
 const rename=build(afterCancel);rename.variants.find(v=>v.id===a.id).variantValue='Not a substitute'
 assert.equal((await call(seller.token,editPath,'PATCH',rename,409)).code,'PRODUCT_VARIANT_IN_USE')
 const remove=build(afterCancel);remove.variants=remove.variants.filter(v=>v.id!==a.id)
 assert.equal((await call(seller.token,editPath,'PATCH',remove,409)).code,'PRODUCT_VARIANT_IN_USE')
 assert.equal((await call(seller.token,editPath,'PATCH',build(afterCancel,{unit:'box'}),409)).code,'PRODUCT_PACK_IN_USE')
 const offgrid=build(afterCancel);offgrid.variants[0].stockQuantity=1.234
 const exactInventory=()=>db.products.findUniqueOrThrow({where:{id:p.id},select:{stockQuantity:true,inventoryRevision:true,updatedAt:true,variants:{orderBy:{id:'asc'},select:{id:true,stockQuantity:true}}}})
 const beforeOffgrid=await exactInventory(),beforeOffgridAudits=await db.auditLogs.count({where:{entityId:p.id,action:'product_updated'}})
 // New exact seller-terms validation rejects the submitted off-grid field
 // before the earlier inventory transaction validator can run.
 const precision=await call(seller.token,editPath,'PATCH',offgrid,400)
 assert.equal(precision.code,'PRODUCT_TERMS_PRECISION');assert(precision.issues['variants.0.stockQuantity']?.length)
 assert.deepEqual(await exactInventory(),beforeOffgrid)
 assert.equal(await db.auditLogs.count({where:{entityId:p.id,action:'product_updated'}}),beforeOffgridAudits)
 // Explicit new variant and removal of a zero, unreferenced option remain
 // possible. They are never inferred from an old positional payload.
 const add=build(afterCancel);add.variants.push({variantName:'Size',variantValue:'C',sku:'local-'+tag+'-c',stockQuantity:0},{variantName:'Size',variantValue:'D',sku:'local-'+tag+'-d',stockQuantity:1.25})
 const added=(await call(seller.token,editPath,'PATCH',add)).data;const c=added.variants.find(v=>v.variantValue==='C'),d=added.variants.find(v=>v.variantValue==='D')
 assert(c&&d);assert.equal(added.stockQuantity,11.75);assert.equal(added.inventoryRevision,afterCancel.inventoryRevision+1);assert(ids(added).includes(a.id)&&ids(added).includes(b.id))
 const rfq=(await call(buyer.token,'/api/rfq','POST',{title:'Synthetic exact request',description:'Fixture only',productId:p.id,variantId:d.id,quantity:1,unit:'kg',items:[{productName:added.name,quantity:1,unit:'kg'}]},201)).data
 assert(rfq.id);assert.equal((await db.rfqRequests.findUniqueOrThrow({where:{id:rfq.id}})).requestedVariantId,d.id)
 const cRemoved=build(added);cRemoved.variants=cRemoved.variants.filter(v=>v.id!==c.id);cRemoved.variants.find(v=>v.id===d.id).stockQuantity=0
 const removed=(await call(seller.token,editPath,'PATCH',cRemoved)).data
 assert.equal(await db.productVariants.count({where:{id:c.id}}),0)
 assert.equal(removed.stockQuantity,10.5)
 const removeQuoted=build(removed);removeQuoted.variants=removeQuoted.variants.filter(v=>v.id!==d.id)
 assert.equal((await call(seller.token,editPath,'PATCH',removeQuoted,409)).code,'PRODUCT_VARIANT_IN_USE')
 const concurrentBody=build(removed)
 const race=await Promise.all([request(seller.token,editPath,'PATCH',{...concurrentBody,description:'Synthetic first edit'}),request(seller.token,editPath,'PATCH',{...concurrentBody,description:'Synthetic second edit'})])
 assert.deepEqual(race.map(x=>x.status).sort((a,b)=>a-b),[200,409],JSON.stringify(race))
 const final=await currentProduct()
 assert.equal(final.inventoryRevision,removed.inventoryRevision);assert.equal(final.stockQuantity,10.5)
 assert.equal(await db.cartItems.count({where:{variantId:a.id}}),1)
 assert.equal(await db.orderItems.count({where:{variantId:b.id}}),1)
 assert.equal(await db.warehouseSkuStocks.count({where:{variantId:a.id}}),1)
 assert.equal(await db.auditLogs.count({where:{entityId:p.id,action:'product_updated'}}),5)
 assert.equal(await db.payments.count({where:{status:'success'}}),0)
 console.log('PASS seller product edit preservation: '+checks+' actual HTTP checks, exact legacy and modern variant IDs, referenced cart/order/location survived, stale version and legacy absolute stock refused, exact cancellation restored original variant, distinct explicit add/remove, live RFQ retained, concurrent one winner and exact audit counts; no real payment')
}finally{await db.$disconnect()}
