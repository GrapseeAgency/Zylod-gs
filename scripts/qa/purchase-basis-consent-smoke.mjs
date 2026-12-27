// Actual current reviewed material purchase basis; synthetic local checkout only.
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
async function call(token,path,method='GET',body,expect=200,key,raw=false){
 const res=await fetch(base+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body instanceof FormData?{}:{'Content-Type':'application/json'}),...(key?{'Idempotency-Key':key}:{}),'X-Forwarded-For':'192.0.2.'+((checks%100)+1)},body:body===undefined?undefined:body instanceof FormData?body:raw?body:JSON.stringify(body)})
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
 const originalTerms={categoryId,name:'Synthetic reviewed whole pack',description:'Synthetic measured whole purchase',unit:'pcs',bundleSize:50,weightKg:.282,moq:1,basePrice:100,stockQuantity:20,images:[],priceTiers:[],variants:[]}
 const make=async terms=>{const p=(await call(s,'/api/supplier/products','POST',terms,201)).data;await call(a,'/api/admin/products','PATCH',{productId:p.id,action:'approve',reason:'Synthetic'});return p}
 const p=await make(originalTerms),p2=await make({...originalTerms,name:'Synthetic selected delayed review'})
 const plainNull=await make({...originalTerms,name:'Synthetic single kg',unit:'kg',bundleSize:null,weightKg:.1})
 const plainOne=await make({...originalTerms,name:'Synthetic single item',bundleSize:1,weightKg:.1})
 const unitTerms={...originalTerms,name:'Synthetic changed base unit',bundleSize:null,weightKg:.1}
 const p3=await make(unitTerms)
 const addr=(await call(b,'/api/addresses','POST',{label:'Fixture',addressLine1:'Synthetic local address',city:'Dhaka',district:'Dhaka',postalCode:'1200'},201)).data.id
 async function edit(id,terms,patch,expect=200){
  const current=(await call(s,'/api/supplier/products/'+id)).data
  return (await call(s,'/api/supplier/products/'+id,'PATCH',{...terms,...patch,expectedInventoryRevision:current.inventoryRevision,expectedUpdatedAt:current.updatedAt},expect)).data
 }
 const half={unit:'pcs',bundleSize:25},whole={unit:'pcs',bundleSize:50}
 const directPayload={productId:p.id,quantity:1,expectedUnitPrice:100,shippingAddressId:addr,paymentMethod:'bank_transfer',shippingMethodId:methodId,expectedShippingPrice:10.25}
 const direct=(body,status,key=randomUUID(),raw=false)=>call(b,'/api/orders/create-direct','POST',body,status,key,raw)
 const selected=(body,status,key=randomUUID(),raw=false)=>call(b,'/api/orders','POST',body,status,key,raw)
 async function selectCart(product,basis){
  const line={productId:product.id,quantity:1,expectedUnitPrice:100,expectedPurchaseBasis:basis},cart=(await call(b,'/api/cart','POST',{productId:product.id,quantity:1},201)).data
  return {items:[line],cartItemIds:[cart.id],shippingAddressId:addr,paymentMethod:'bank_transfer',shippingChoices:[{supplierId:profile.id,methodId,expectedPrice:10.25}]}
 }
 const counts=async()=>({orders:await db.orders.count(),payments:await db.payments.count(),shipping:await db.auditLogs.count({where:{action:'shipping_selected'}}),stock:await db.products.findMany({orderBy:{id:'asc'},select:{id:true,stockQuantity:true,inventoryRevision:true}})})
 function changed(j,id,expected,current){assert.equal(j.code,'PURCHASE_BASIS_CHANGED');assert.equal(j.productId,id);assert.deepEqual(j.expectedPurchaseBasis,expected);assert.deepEqual(j.currentPurchaseBasis,current)}
 async function basisOf(order,basis){const record=await db.orders.findUniqueOrThrow({where:{id:order.orderId}}),item=JSON.parse(record.financialSnapshot).shipments[0].items[0];assert.equal(item.baseUnit,basis.unit);assert.equal(item.bundleSize,basis.bundleSize);assert.equal(item.quantity,1)}
 const viewed=(await call(b,'/api/products/'+p.id)).data;assert.equal(viewed.bundleSize,50)
 await edit(p.id,originalTerms,{bundleSize:25,weightKg:.141},409)
 const zero=await edit(p.id,originalTerms,{stockQuantity:0});assert.equal(zero.stockQuantity,0)
 const newPack=await edit(p.id,originalTerms,{stockQuantity:20,bundleSize:25,weightKg:.141});assert.equal(newPack.bundleSize,25)
 const before=await counts()
 changed(await direct({...directPayload,expectedPurchaseBasis:whole},409),p.id,whole,half)
 changed(await direct({...directPayload,expectedPurchaseBasis:{unit:'kg',bundleSize:25}},409),p.id,{unit:'kg',bundleSize:25},half)
 await direct({...directPayload,expectedPurchaseBasis:{unit:'pcs'}},400)
 const raw=JSON.stringify({...directPayload,expectedPurchaseBasis:half}).replace('"bundleSize":25','"bundleSize":25.00000000000000001')
 await direct(raw,400,randomUUID(),true)
 assert.deepEqual(await counts(),before)
 assert.equal((await direct({...directPayload,expectedPurchaseBasis:half,expectedUnitPrice:99},409)).code,'PRODUCT_PRICE_CHANGED')
 assert.equal((await direct({...directPayload,expectedPurchaseBasis:half,expectedShippingPrice:0},409)).code,'SHIPPING_QUOTE_CHANGED')
 assert.deepEqual(await counts(),before)
 const key=randomUUID(),confirmedBody={...directPayload,expectedPurchaseBasis:half}
 const confirmed=(await direct(confirmedBody,201,key)).data;assert.equal(confirmed.totalAmount,110.25);await basisOf(confirmed,half)
 assert.deepEqual((await direct(confirmedBody,200,key)).data,confirmed)
 await direct({...confirmedBody,expectedPurchaseBasis:whole},409,key)
 // Delayed older product review before actual add. Seller changes pack
 // only before a persisted buyer reference. The active current cart then
 // continues to prevent further seller repacking; a stale reviewed client
 // value cannot become a different order basis.
 assert.equal((await call(b,'/api/products/'+p2.id)).data.bundleSize,50)
 const secondTerms={...originalTerms,name:'Synthetic selected delayed review'}
 await edit(p2.id,secondTerms,{stockQuantity:0})
 await edit(p2.id,secondTerms,{stockQuantity:20,bundleSize:25,weightKg:.141})
 const staleCart=await selectCart(p2,whole)
 const newCartRead=(await call(b,'/api/cart')).data.suppliers.flatMap(x=>x.items).find(x=>x.id===staleCart.cartItemIds[0])
 assert.equal(newCartRead.product.bundleSize,25)
 await edit(p2.id,{...secondTerms,bundleSize:25,weightKg:.141},{stockQuantity:0})
 await edit(p2.id,{...secondTerms,bundleSize:25,weightKg:.141},{stockQuantity:20,bundleSize:10,weightKg:.071},409)
 await edit(p2.id,{...secondTerms,bundleSize:25,weightKg:.141},{stockQuantity:20})
 const cartBefore=await counts()
 changed(await selected(staleCart,409),p2.id,whole,half)
 assert.deepEqual(await counts(),cartBefore);assert(await db.cartItems.findUnique({where:{id:staleCart.cartItemIds[0]}}))
 const verifiedCart={...staleCart,items:staleCart.items.map(i=>({...i,expectedPurchaseBasis:half}))}
 const selectedKey=randomUUID(),accepted=(await selected(verifiedCart,201,selectedKey)).data;await basisOf(accepted,half)
 assert.equal(accepted.totalAmount,110.25);assert.deepEqual((await selected(verifiedCart,200,selectedKey)).data,accepted)
 // Null/one equivalence explicitly established by the purchase snapshot
 // contract; no other numeric pack is normalized.
 const plain={unit:'kg',bundleSize:null},plainKey=randomUUID()
 const plainOrder=(await direct({...directPayload,productId:plainNull.id,expectedPurchaseBasis:{unit:'kg',bundleSize:1}},201,plainKey)).data;await basisOf(plainOrder,plain)
 assert.deepEqual((await direct({...directPayload,productId:plainNull.id,expectedPurchaseBasis:plain},200,plainKey)).data,plainOrder)
 const plainSelected=await selectCart(plainOne,{unit:'pcs',bundleSize:null}),plainSelKey=randomUUID()
 const ps=(await selected(plainSelected,201,plainSelKey)).data;await basisOf(ps,{unit:'pcs',bundleSize:null})
 assert.deepEqual((await selected({...plainSelected,items:plainSelected.items.map(i=>({...i,expectedPurchaseBasis:{unit:'pcs',bundleSize:1}}))},200,plainSelKey)).data,ps)
 // Separate actual unit change on an unreferenced listing.
 assert.equal((await call(b,'/api/products/'+p3.id)).data.unit,'pcs')
 await edit(p3.id,unitTerms,{stockQuantity:0})
 await edit(p3.id,unitTerms,{stockQuantity:20,unit:'kg',weightKg:1})
 const beforeUnit=await counts()
 changed(await direct({...directPayload,productId:p3.id,expectedPurchaseBasis:{unit:'pcs',bundleSize:null}},409),p3.id,{unit:'pcs',bundleSize:null},{unit:'kg',bundleSize:null})
 assert.deepEqual(await counts(),beforeUnit)
 const newUnit=(await direct({...directPayload,productId:p3.id,expectedPurchaseBasis:{unit:'kg',bundleSize:null}},201)).data;await basisOf(newUnit,{unit:'kg',bundleSize:null})
 // Explicit optional omission retains the established legacy contract.
 const legacy=(await direct({...directPayload,productId:p.id},201)).data;await basisOf(legacy,half)
 assert.equal(await db.orders.count(),6);assert.equal(await db.payments.count({where:{status:'success'}}),0)
 console.log('PASS reviewed purchase basis: '+checks+' actual HTTP calls, real direct/selected delayed reviewed pack and base unit drift refusal, real existing cart repack guard, raw exact digits, null/one plain equivalence and immutable receipt, prior unit-price/fee preconditions and legacy omitted unchanged. No successful payment.')
}finally{await db.$disconnect()}
