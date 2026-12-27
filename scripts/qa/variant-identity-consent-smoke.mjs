// Actual reviewed selected variant identity; synthetic local checkout only.
// Disposable SQLite, private KYC and exact loopback only.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {realpathSync} from 'node:fs'
import {dirname,isAbsolute,resolve} from 'node:path'
import {PrismaClient} from '@prisma/client'
const url=new URL(process.env.QA_BASE??'http://127.0.0.1:3147'),dbUrl=process.env.DATABASE_URL??'',privateDir=process.env.KYC_PRIVATE_DIR??''
const root=process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP?realpathSync(process.env.RUNNER_TEMP):'/tmp'
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!dbUrl.startsWith('file:/')||dbUrl!=='file:'+realpathSync(dbUrl.slice(5))||!dbUrl.slice(5).startsWith(root+'/')||!isAbsolute(privateDir)||!resolve(privateDir).startsWith(dirname(dbUrl.slice(5))+'/')||url.protocol!=='http:'||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/'||url.search||url.hash||url.username||url.password)throw Error('Disposable SQLite, private KYC and loopback only')
const base=url.origin,db=new PrismaClient(),tag=randomUUID().slice(0,8)
let checks=0
async function call(token,path,method='GET',body,expect=200,key){
 const res=await fetch(base+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body instanceof FormData?{}:{'Content-Type':'application/json'}),...(key?{'Idempotency-Key':key}:{}),'X-Forwarded-For':'192.0.2.'+((checks%100)+1)},body:body===undefined?undefined:body instanceof FormData?body:JSON.stringify(body)})
 checks++;const json=await res.json();assert.equal(res.status,expect,JSON.stringify({status:res.status,path,error:json.error,code:json.code}));return json
}
const reg=role=>call('','/api/auth/register','POST',{userType:role,authProvider:'email',email:role+'-'+tag+'@example.invalid',password:randomUUID()+'-Aa1!',fullName:'Synthetic shipping precision',businessName:'Synthetic '+role,...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})},201)
try{
 const admin=await reg('admin'),seller=await reg('supplier'),buyer=await reg('buyer'),a=admin.token,s=seller.token,b=buyer.token,profile=await db.supplierProfiles.findUniqueOrThrow({where:{userId:seller.user.id}})
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2RYAAAAASUVORK5CYII=','base64')
 for(const type of ['trade_license','tin_certificate','nid_front','bank_statement']){
  const f=new FormData();f.append('type',type);f.append('file',new Blob([png],{type:'image/png'}),'local-only.png')
  const doc=(await call(s,'/api/supplier/verification','POST',f,201)).data;await call(a,'/api/supplier/verification/'+doc.id,'PATCH',{status:'verified'})
 }
 await call(a,'/api/admin/suppliers','PATCH',{supplierId:profile.id,action:'approve'})
 const categoryId=(await call(a,'/api/admin/categories','POST',{name:'Synthetic weight fixture '+tag,isActive:true},201)).data.id
 const zoneId=(await call(a,'/api/admin/shipping/zones','POST',{name:'Synthetic weight zone',districts:['Dhaka']},201)).data.id
 const methodId=(await call(a,'/api/admin/shipping/methods','POST',{name:'Synthetic configured method'},201)).data.id
 const rateId=(await call(a,'/api/admin/shipping/rates','POST',{zoneId,methodId,weightMin:0,weightMax:null,price:10.25,freeAbove:null},201)).data.id
 const baseTerms={categoryId,name:'Synthetic reviewed selected option',description:'Synthetic actual stock option',unit:'pcs',bundleSize:25,weightKg:.141,moq:1,basePrice:100,stockQuantity:20,images:[],priceTiers:[],variants:[{variantName:'Size',variantValue:'Small',sku:'SMALL-QA',stockQuantity:20,priceOverride:100}]}
 const make=async terms=>{const p=(await call(s,'/api/supplier/products','POST',terms,201)).data;await call(a,'/api/admin/products','PATCH',{productId:p.id,action:'approve',reason:'Synthetic fixture'});return p}
 const product=await make(baseTerms),vid=product.variants[0].id
 const selectedTerms={...baseTerms,name:'Synthetic prior selected review'},p2=await make(selectedTerms),v2=p2.variants[0].id
 const absentTerms={...baseTerms,name:'Synthetic option without SKU',variants:[{variantName:'Size',variantValue:'Default',stockQuantity:20,priceOverride:100}]},p3=await make(absentTerms),v3=p3.variants[0].id
 const baseItem=await make({...baseTerms,name:'Synthetic ordinary no variant',variants:[]})
 const addr=(await call(b,'/api/addresses','POST',{label:'Fixture',addressLine1:'Synthetic local address',city:'Dhaka',district:'Dhaka',postalCode:'1200'},201)).data.id
 const small={variantName:'Size',variantValue:'Small',sku:'SMALL-QA'},large={variantName:'Size',variantValue:'Large',sku:'LARGE-QA'}
 const basis={unit:'pcs',bundleSize:25},directBody={productId:product.id,variantId:vid,quantity:1,expectedUnitPrice:100,expectedPurchaseBasis:basis,shippingAddressId:addr,paymentMethod:'bank_transfer',shippingMethodId:methodId,expectedShippingPrice:10.25}
 const direct=(body,status,key=randomUUID())=>call(b,'/api/orders/create-direct','POST',body,status,key)
 const selected=(body,status,key=randomUUID())=>call(b,'/api/orders','POST',body,status,key)
 async function rename(item,terms,value,sku,expect=200){
  const current=(await call(s,'/api/supplier/products/'+item.id)).data,old=current.variants[0]
  return (await call(s,'/api/supplier/products/'+item.id,'PATCH',{...terms,stockQuantity:current.stockQuantity,expectedInventoryRevision:current.inventoryRevision,expectedUpdatedAt:current.updatedAt,variants:[{id:old.id,variantName:old.variantName,variantValue:value,sku,stockQuantity:old.stockQuantity,priceOverride:old.priceOverride}]},expect)).data
 }
 const counts=async()=>({orders:await db.orders.count(),payments:await db.payments.count(),shipping:await db.auditLogs.count({where:{action:'shipping_selected'}}),products:await db.products.findMany({orderBy:{id:'asc'},select:{id:true,stockQuantity:true,inventoryRevision:true}}),variants:await db.productVariants.findMany({orderBy:{id:'asc'},select:{id:true,stockQuantity:true}})})
 function changed(j,id,v,expect,current){assert.equal(j.code,'VARIANT_IDENTITY_CHANGED');assert.equal(j.productId,id);assert.equal(j.variantId,v);assert.deepEqual(j.expectedVariantIdentity,expect);assert.deepEqual(j.currentVariantIdentity,current)}
 async function snapshot(o,identity){const record=await db.orders.findUniqueOrThrow({where:{id:o.orderId}}),item=JSON.parse(record.financialSnapshot).shipments[0].items[0];assert.equal(item.variant,identity.variantName+': '+identity.variantValue);assert.equal(item.variantSku,identity.sku)}
 const before=(await call(b,'/api/products/'+product.id)).data.variants.find(x=>x.id===vid)
 assert.equal(before.variantValue,'Small');assert.equal(before.sku,'SMALL-QA')
 const current=await rename(product,baseTerms,'Large','LARGE-QA')
 assert.equal(current.variants[0].id,vid);assert.equal(current.variants[0].priceOverride,100)
 const unchanged=await counts()
 changed(await direct({...directBody,expectedVariantIdentity:small},409),product.id,vid,small,large)
 const wrongSku={...large,sku:'WRONG-QA'}
 changed(await direct({...directBody,expectedVariantIdentity:wrongSku},409),product.id,vid,wrongSku,large)
 const wrongLabel={...large,variantValue:'Large '};changed(await direct({...directBody,expectedVariantIdentity:wrongLabel},409),product.id,vid,wrongLabel,large)
 await direct({...directBody,expectedVariantIdentity:{variantName:'Size',variantValue:'Large'}},400)
 await direct({...directBody,expectedVariantIdentity:{...large,variantName:' '}},400)
 await direct({...directBody,expectedVariantIdentity:{...large,variantValue:' '}},400)
 await direct({...directBody,variantId:null,expectedVariantIdentity:large},400)
 assert.deepEqual(await counts(),unchanged)
 assert.equal((await direct({...directBody,expectedVariantIdentity:large,expectedPurchaseBasis:{unit:'pcs',bundleSize:50}},409)).code,'PURCHASE_BASIS_CHANGED')
 assert.equal((await direct({...directBody,expectedVariantIdentity:large,expectedUnitPrice:99},409)).code,'PRODUCT_PRICE_CHANGED')
 assert.equal((await direct({...directBody,expectedVariantIdentity:large,expectedShippingPrice:0},409)).code,'SHIPPING_QUOTE_CHANGED')
 assert.deepEqual(await counts(),unchanged)
 const key=randomUUID(),confirmedBody={...directBody,expectedVariantIdentity:large}
 const confirmed=(await direct(confirmedBody,201,key)).data;await snapshot(confirmed,large);assert.equal(confirmed.totalAmount,110.25)
 assert.deepEqual((await direct({...confirmedBody,expectedVariantIdentity:{...large,sku:' LARGE-QA '}},200,key)).data,confirmed)
 await direct({...confirmedBody,expectedVariantIdentity:small},409,key)
 // Delayed older client review before an actual current cart is created.
 // The real seller versioned edit occurs before any reference; after cart
 // creation the existing seller variant identity guard must still protect.
 assert.equal((await call(b,'/api/products/'+p2.id)).data.variants[0].variantValue,'Small')
 await rename(p2,selectedTerms,'Large','LARGE-QA')
 const line={productId:p2.id,variantId:v2,quantity:1,expectedUnitPrice:100,expectedPurchaseBasis:basis,expectedVariantIdentity:small}
 const cart=(await call(b,'/api/cart','POST',{productId:p2.id,variantId:v2,quantity:1},201)).data
 const cartCurrent=(await call(b,'/api/cart')).data.suppliers.flatMap(x=>x.items).find(x=>x.id===cart.id)
 assert.equal(cartCurrent.variant.sku,'LARGE-QA');assert.equal(cartCurrent.variant.variantValue,'Large')
 await rename(p2,selectedTerms,'Extra large','XL-QA',409)
 const staleCart={items:[line],cartItemIds:[cart.id],shippingAddressId:addr,paymentMethod:'bank_transfer',shippingChoices:[{supplierId:profile.id,methodId,expectedPrice:10.25}]}
 const cartBefore=await counts()
 changed(await selected(staleCart,409),p2.id,v2,small,large);assert.deepEqual(await counts(),cartBefore);assert(await db.cartItems.findUnique({where:{id:cart.id}}))
 const badBase={...staleCart,items:[{...line,variantId:null}]};await selected(badBase,400)
 const selectedBody={...staleCart,items:[{...line,expectedVariantIdentity:large}]},selKey=randomUUID(),accepted=(await selected(selectedBody,201,selKey)).data
 await snapshot(accepted,large);assert.deepEqual((await selected(selectedBody,200,selKey)).data,accepted)
 // The existing seller semantic identity normalizes a blank SKU to null,
 // never a guessed code or a different option label.
 assert.equal(p3.variants[0].sku,null)
 const none={variantName:'Size',variantValue:'Default',sku:null},noneKey=randomUUID()
 const noneBody={...directBody,productId:p3.id,variantId:v3,expectedVariantIdentity:{...none,sku:' '}}
 const noSku=(await direct(noneBody,201,noneKey)).data;await snapshot(noSku,none)
 assert.deepEqual((await direct({...noneBody,expectedVariantIdentity:none},200,noneKey)).data,noSku)
 const noVariant={...directBody,productId:baseItem.id,variantId:null}
 const baseOrder=(await direct(noVariant,201)).data;assert.equal(baseOrder.totalAmount,110.25)
 const legacy=(await direct(directBody,201)).data;await snapshot(legacy,large)
 assert.equal(await db.orders.count(),5);assert.equal(await db.payments.count({where:{status:'success'}}),0)
 console.log('PASS reviewed exact option identity: '+checks+' actual HTTP, real same-ID rename rejected direct/delayed selected, SKU-only/name mismatch and base identity rejected, established blank SKU equivalence, prior material basis/ordinary price/fee guards preserved, verified selected cart rename guard, exact option snapshots and legacy same-key receipt. No successful payment.')
}finally{await db.$disconnect()}
