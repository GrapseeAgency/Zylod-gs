// Actual reviewed ordinary product price; no real payment or dispatch.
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
 const common={categoryId,description:'Synthetic exact buyer price fixture',unit:'pcs',bundleSize:25,weightKg:.141,moq:1,stockQuantity:20,images:[],priceTiers:[],variants:[]}
 const tierTerms={...common,name:'Synthetic reviewed tier product',basePrice:100,priceTiers:[{minQty:2,maxQty:5,pricePerUnit:80}]}
 const skuTerms={...common,name:'Synthetic reviewed variant product',basePrice:200,variants:[{variantName:'Size',variantValue:'Small',stockQuantity:20,priceOverride:150}]}
 const baseTerms={...common,name:'Synthetic reviewed base product',basePrice:60}
 const make=async terms=>{const item=(await call(s,'/api/supplier/products','POST',terms,201)).data;await call(a,'/api/admin/products','PATCH',{productId:item.id,action:'approve',reason:'Synthetic fixture'});return item}
 const p=await make(tierTerms),p2=await make(skuTerms),p3=await make(baseTerms),vid=p2.variants[0].id
 const address=(await call(b,'/api/addresses','POST',{label:'Fixture',addressLine1:'Synthetic local address',city:'Dhaka',district:'Dhaka',postalCode:'1200'},201)).data.id
 const directBody={productId:p.id,quantity:2,shippingAddressId:address,paymentMethod:'bank_transfer',shippingMethodId:methodId,expectedShippingPrice:10.25}
 const direct=async(body,status,key=randomUUID(),raw=false)=>call(b,'/api/orders/create-direct','POST',body,status,key,raw)
 const selected=async(body,status,key=randomUUID(),raw=false)=>call(b,'/api/orders','POST',body,status,key,raw)
 async function cart(lines){
  const cartItemIds=[]
  for(const item of lines)cartItemIds.push((await call(b,'/api/cart','POST',{productId:item.productId,variantId:item.variantId,quantity:item.quantity},201)).data.id)
  return {items:lines,cartItemIds,shippingAddressId:address,paymentMethod:'bank_transfer',shippingChoices:[{supplierId:profile.id,methodId,expectedPrice:10.25}]}
 }
 const line={productId:p2.id,variantId:vid,quantity:1}
 const staleCart=await cart([{...line,expectedUnitPrice:150}])
 const oldCart=(await call(b,'/api/cart')).data.suppliers.flatMap(x=>x.items).find(x=>x.id===staleCart.cartItemIds[0]);assert.equal(oldCart.unitPrice,150)
 const publicTier=(await call(b,'/api/products/'+p.id)).data;assert.equal(publicTier.priceTiers.find(x=>x.minQty===2).pricePerUnit,80)
 async function edit(item,terms,patch){
  const current=(await call(s,'/api/supplier/products/'+item.id)).data
  const next={...terms,...patch,stockQuantity:current.stockQuantity,expectedInventoryRevision:current.inventoryRevision,expectedUpdatedAt:current.updatedAt}
  if(current.variants.length)next.variants=current.variants.map(v=>({id:v.id,variantName:v.variantName,variantValue:v.variantValue,stockQuantity:v.stockQuantity,priceOverride:patch.priceOverride??v.priceOverride,...(v.sku?{sku:v.sku}:{})}))
  return (await call(s,'/api/supplier/products/'+item.id,'PATCH',next)).data
 }
 await edit(p,tierTerms,{priceTiers:[{minQty:2,maxQty:5,pricePerUnit:90}]})
 const changedSku=await edit(p2,skuTerms,{priceOverride:175});assert.equal(changedSku.variants[0].id,vid)
 await edit(p3,baseTerms,{basePrice:65})
 const counts=async()=>({orders:await db.orders.count(),payments:await db.payments.count(),poolAudits:await db.auditLogs.count({where:{action:'historical_group_price_applied'}}),shipping:await db.auditLogs.count({where:{action:'shipping_selected'}}),stock:await db.products.findMany({orderBy:{id:'asc'},select:{id:true,stockQuantity:true,inventoryRevision:true}})})
 function changed(j,id,variant,expected,current,source){
  assert.equal(j.code,'PRODUCT_PRICE_CHANGED');assert.equal(j.productId,id);assert.equal(j.variantId,variant);assert.equal(j.expectedUnitPrice,expected);assert.equal(j.currentUnitPrice,current);assert.equal(j.priceSource,source)
 }
 const before=await counts(),stillStale={...directBody,expectedUnitPrice:80}
 changed(await direct(stillStale,409),p.id,null,80,90,'tier')
 changed(await selected(staleCart,409),p2.id,vid,150,175,'variant_override')
 changed(await direct({...directBody,productId:p3.id,quantity:1,expectedUnitPrice:60},409),p3.id,null,60,65,'base_price')
 assert.deepEqual(await counts(),before);assert(await db.cartItems.findUnique({where:{id:staleCart.cartItemIds[0]}}))
 for(const invalid of [0,-1,null,'90'])await direct({...directBody,expectedUnitPrice:invalid},400)
 const malformed=JSON.stringify({...directBody,expectedUnitPrice:90}).replace('"expectedUnitPrice":90','"expectedUnitPrice":90.00000000000000001')
 await direct(malformed,400,randomUUID(),true)
 const malformedSelected=JSON.stringify({...staleCart,items:[{...line,expectedUnitPrice:175}]}).replace('"expectedUnitPrice":175','"expectedUnitPrice":175.00000000000000001')
 await selected(malformedSelected,400,randomUUID(),true)
 assert.deepEqual(await counts(),before)
 const samePriceWrongFee=await direct({...directBody,expectedUnitPrice:90,expectedShippingPrice:0},409)
 assert.equal(samePriceWrongFee.code,'SHIPPING_QUOTE_CHANGED');assert.deepEqual(await counts(),before)
 const directKey=randomUUID(),confirmedBody={...directBody,expectedUnitPrice:90}
 const confirmed=(await direct(confirmedBody,201,directKey)).data;assert.equal(confirmed.totalAmount,190.25);assert.equal(confirmed.shippingFee,10.25)
 const sk=(await selected({...staleCart,items:[{...line,expectedUnitPrice:175}]},201)).data;assert.equal(sk.totalAmount,185.25)
 // Exact canonical mathematical decimal aliases remain valid.
 const baseRaw=JSON.stringify({...directBody,productId:p3.id,quantity:1,expectedUnitPrice:65}).replace('"expectedUnitPrice":65','"expectedUnitPrice":6.5e1')
 const baseConfirmed=(await direct(baseRaw,201,randomUUID(),true)).data;assert.equal(baseConfirmed.totalAmount,75.25)
 // Preserve an old off-grid catalog numeric price exactly; no new seller
 // price is invented or silently rounded. New strict listings still use
 // the two-place contract. This synthetic historical row represents the
 // already-recorded formerly accepted catalog price.
 await db.products.update({where:{id:p3.id},data:{basePrice:65.123}})
 const historicalRaw=JSON.stringify({...directBody,productId:p3.id,quantity:1,expectedUnitPrice:65.123}).replace('"expectedUnitPrice":65.123','"expectedUnitPrice":65.123000000000000001')
 await direct(historicalRaw,400,randomUUID(),true)
 const legacyPrecision=(await direct({...directBody,productId:p3.id,quantity:1,expectedUnitPrice:65.123},201)).data
 assert.equal(legacyPrecision.totalAmount,75.37)
 assert.equal((await db.products.findUniqueOrThrow({where:{id:p3.id}})).basePrice,65.123)
 const historicItem=await db.orderItems.findFirstOrThrow({where:{subOrder:{orderId:legacyPrecision.orderId}}});assert.equal(historicItem.unitPrice,65.123)
 // A later item with changed reviewed price must roll back an earlier
 // line's existing historical completion entitlement, not consume it.
 const pool=await db.groupBuyCampaigns.create({data:{productId:p.id,title:'Synthetic existing price commitment',targetQty:2,currentQty:2,originalPrice:100,discountedPrice:85,status:'completed',expiresAt:new Date(Date.now()-60000)}})
 const participant=await db.groupBuyParticipants.create({data:{campaignId:pool.id,userId:buyer.user.id,quantity:2,status:'joined'}})
 const twoLines=await cart([{productId:p.id,quantity:2,expectedUnitPrice:90},{...line,expectedUnitPrice:150}])
 const beforePool=await counts()
 changed(await selected(twoLines,409),p2.id,vid,150,175,'variant_override')
 assert.deepEqual(await counts(),beforePool)
 assert.equal((await db.groupBuyParticipants.findUniqueOrThrow({where:{id:participant.id}})).redeemedQty,0)
 assert.equal(await db.cartItems.count({where:{id:{in:twoLines.cartItemIds}}}),2)
 const net=(await selected({...twoLines,items:[{productId:p.id,quantity:2,expectedUnitPrice:90},{...line,expectedUnitPrice:175}]},201)).data
 assert.equal(net.totalAmount,355.25);assert.equal(net.shippingFee,10.25)
 assert.equal((await db.groupBuyParticipants.findUniqueOrThrow({where:{id:participant.id}})).redeemedQty,2)
 assert.deepEqual(await db.groupBuyCampaigns.findUniqueOrThrow({where:{id:pool.id}}),pool)
 await edit(p,tierTerms,{priceTiers:[{minQty:2,maxQty:5,pricePerUnit:95}]})
 assert.deepEqual((await direct(confirmedBody,200,directKey)).data,confirmed)
 await direct({...confirmedBody,expectedUnitPrice:95},409,directKey)
 const afterEdit=await counts();changed(await direct(confirmedBody,409),p.id,null,90,95,'tier');assert.deepEqual(await counts(),afterEdit)
 const legacy=(await direct(directBody,201)).data;assert.equal(legacy.totalAmount,200.25)
 assert.equal(await db.orders.count(),6);assert.equal(await db.payments.count({where:{status:'success'}}),0)
 console.log('PASS reviewed ordinary unit price: '+checks+' actual HTTP calls; real base/tier/exact SKU edit rejects stale, exact prior shipping precondition preserved, raw decimal precision and old off-grid unchanged, existing historical entitlement rollback then applied once, current reacceptance/old omitted and same-key receipt, no successful payment')
}finally{await db.$disconnect()}
