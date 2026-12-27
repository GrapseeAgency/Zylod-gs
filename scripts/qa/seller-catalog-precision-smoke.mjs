// Real supplier catalog write/read and exact decimals on a disposable local DB.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {PrismaClient} from '@prisma/client'
import {realpathSync} from 'node:fs'
const url=new URL(process.env.QA_BASE??'http://127.0.0.1:3147'),dbUrl=process.env.DATABASE_URL??''
const root=process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP?realpathSync(process.env.RUNNER_TEMP):'/tmp'
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!dbUrl.startsWith('file:/')||dbUrl!=='file:'+realpathSync(dbUrl.slice(5))||!dbUrl.slice(5).startsWith(root+'/')||url.protocol!=='http:'||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/'||url.search||url.hash||url.username||url.password)throw Error('Disposable SQLite and loopback only')
const db=new PrismaClient(),tag=randomUUID().slice(0,8),path='/api/supplier/products'
let checks=0
async function call(token,route,method,body,expect,key,raw=false,additional={}){
 const r=await fetch(url.origin+route,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),'Content-Type':'application/json',...(key?{'Idempotency-Key':key}:{}),...additional},body:body===undefined?undefined:raw?body:JSON.stringify(body)})
 checks++;const data=await r.json();assert.equal(r.status,expect,method+' '+route+' '+JSON.stringify({status:r.status,error:data.error,code:data.code}));return data
}
const register=(role,i)=>call('', '/api/auth/register','POST',{userType:role,authProvider:'email',email:role+'-'+tag+'-'+i+'@example.invalid',password:randomUUID()+'-Aa1!',fullName:'Synthetic exact catalog',businessName:'Synthetic exact '+i,...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})},201,undefined,false,{'X-Forwarded-For':'192.0.2.'+(i+1)})
try{
 const admin=await register('admin',0),seller=await register('supplier',1),profile=await db.supplierProfiles.findUniqueOrThrow({where:{userId:seller.user.id}})
 const category=(await call(admin.token,'/api/admin/categories','POST',{name:'Synthetic exact category '+tag,isActive:true},201)).data.id
 const payload={name:'Synthetic exact product '+tag,description:'Disposable measured purchase pack',categoryId:category,unit:'pcs',bundleSize:25,weightKg:0.125,moq:1.25,maxOrderQty:10,basePrice:20.5,stockQuantity:12.75,stockAlertThreshold:2.25,images:[],variants:[],priceTiers:[{minQty:2.01,maxQty:3.5,pricePerUnit:18.25}]}
 const key=randomUUID(),created=await call(seller.token,path,'POST',payload,201,key),id=created.data.id
 for(const k of ['bundleSize','weightKg','moq','maxOrderQty','basePrice','stockQuantity','stockAlertThreshold'])assert.equal(created.data[k],payload[k])
 for(const k in payload.priceTiers[0])assert.equal(created.data.priceTiers[0][k],payload.priceTiers[0][k])
 const replay=await call(seller.token,path,'POST',payload,200,key);assert.equal(replay.replayed,true);assert.deepEqual(replay.data,created.data)
 const saved=await db.sellerProductCreateReceipts.findUniqueOrThrow({where:{supplierId_requestKey:{supplierId:profile.id,requestKey:key}}});assert.match(saved.requestHash,/^catalog-v1:[a-f0-9]{64}$/)
 const raw=JSON.stringify(payload).replace('"basePrice":20.5','"basePrice":20.50000000000000001')
 assert.notEqual(raw,JSON.stringify(payload))
 assert.equal((await call(seller.token,path,'POST',raw,409,key,true)).code,'PRODUCT_CREATE_INTENT_CONFLICT')
 assert.equal((await call(seller.token,path,'POST',raw,400,randomUUID(),true)).code,'PRODUCT_TERMS_PRECISION')
 const cases=[
  {bundleSize:25.123},{bundleSize:0.5},{weightKg:0.1254},{weightKg:0.0004},
  {moq:1.234},{maxOrderQty:10.123},{maxOrderQty:1},{basePrice:20.501},
  {stockQuantity:12.751},{stockAlertThreshold:2.251},
  {priceTiers:[{minQty:2.001,maxQty:3.5,pricePerUnit:18.25}]},
  {priceTiers:[{minQty:2.01,maxQty:3.501,pricePerUnit:18.25}]},
  {priceTiers:[{minQty:2.01,maxQty:3.5,pricePerUnit:18.251}]},
  {variants:[{variantName:'Size',variantValue:'S',stockQuantity:0.001}]},
  {variants:[{variantName:'Size',variantValue:'S',stockQuantity:1.25,priceOverride:20.501}]},
 ]
 for(const patch of cases){
   const out=await call(seller.token,path,'POST',{...payload,...patch},400,randomUUID());assert.equal(out.code,'PRODUCT_TERMS_PRECISION')
 }
 assert.equal((await call(seller.token,path,'POST',{...payload,weightKg:0.1254},400)).code,'PRODUCT_TERMS_PRECISION')
 const count=()=>db.products.count({where:{supplierId:profile.id}})
 const audits=()=>db.auditLogs.count({where:{actorId:seller.user.id,action:'product_created'}})
 const receipts=()=>db.sellerProductCreateReceipts.count({where:{supplierId:profile.id}})
 assert.equal(await count(),1);assert.equal(await audits(),1);assert.equal(await receipts(),1)
 const validVersion={expectedInventoryRevision:created.data.inventoryRevision,expectedUpdatedAt:created.data.updatedAt}
 const oldRow=await db.products.findUniqueOrThrow({where:{id}})
 const badEdit=await call(seller.token,path+'/'+id,'PATCH',{...payload,...validVersion,weightKg:0.1254},400);assert.equal(badEdit.code,'PRODUCT_TERMS_PRECISION')
 assert.deepEqual(await db.products.findUniqueOrThrow({where:{id}}),oldRow)
 const goodEdit=(await call(seller.token,path+'/'+id,'PATCH',{...payload,...validVersion,weightKg:0.126,moq:1.51,basePrice:20.75},200)).data
 assert.equal(goodEdit.weightKg,0.126);assert.equal(goodEdit.moq,1.51);assert.equal(goodEdit.basePrice,20.75)
 assert.deepEqual((await call(seller.token,path,'POST',payload,200,key)).data,created.data)
 assert.equal((await db.sellerProductCreateReceipts.findUniqueOrThrow({where:{id:saved.id}})).requestHash,saved.requestHash)
 const single=(await call(seller.token,path,'POST',{...payload,name:'Synthetic single '+tag,bundleSize:1,weightKg:null,stockQuantity:0,stockAlertThreshold:0},201,randomUUID())).data
 assert.equal(single.bundleSize,1);assert.equal(single.weightKg,null);assert.equal(single.stockQuantity,0);assert.equal(single.stockAlertThreshold,0)
 const variants=(await call(seller.token,path,'POST',{...payload,name:'Synthetic variants '+tag,bundleSize:null,stockQuantity:0.1+0.2,variants:[{variantName:'Type',variantValue:'A',stockQuantity:0.1,priceOverride:20.15},{variantName:'Type',variantValue:'B',stockQuantity:0.2}]},201,randomUUID())).data
 assert.equal(variants.bundleSize,null);assert.equal(variants.stockQuantity,0.3);assert.equal(variants.variants.length,2);assert.equal(variants.variants[0].stockQuantity+variants.variants[1].stockQuantity,0.1+0.2)
 assert.equal(await count(),3);assert.equal(await audits(),3);assert.equal(await receipts(),3)
 // Exact shape emitted by compiled native DTO regression; replace only the
 // category reference with this disposable fixture's real category.
 const nativeWire='{"name":"Exact listing fixture","categoryId":"disposable-category","description":"Actual purchase terms for safe fixture","unit":"pcs","bundleSize":50.0,"weightKg":1.235,"moq":2.0,"maxOrderQty":5.25,"basePrice":120.5,"stockQuantity":3.25,"stockAlertThreshold":0.25,"images":[],"variants":[{"variantName":"Quality","variantValue":"Brown","sku":"EXACT-QA","stockQuantity":3.25,"priceOverride":119.75}],"priceTiers":[{"minQty":2.0,"maxQty":2.5,"pricePerUnit":100.25},{"minQty":2.51,"pricePerUnit":95.0}]}'.replace('"disposable-category"',JSON.stringify(category))
 const native=(await call(seller.token,path,'POST',nativeWire,201,undefined,true)).data
 assert.equal(native.bundleSize,50);assert.equal(native.weightKg,1.235);assert.equal(native.moq,2);assert.equal(native.stockQuantity,3.25);assert.equal(native.variants[0].priceOverride,119.75);assert.equal(native.priceTiers.length,2)
 const nativePlain=(await call(seller.token,path,'POST',{name:'Synthetic plain kg '+tag,categoryId:category,description:'Plain purchase unit without weight or tiers',unit:'kg',moq:0.25,stockQuantity:0.6,basePrice:100,images:[],priceTiers:[]},201)).data
 assert.equal(nativePlain.bundleSize,null);assert.equal(nativePlain.weightKg,null);assert.equal(nativePlain.moq,0.25);assert.equal(nativePlain.stockQuantity,0.6)
 assert.equal(await count(),5);assert.equal(await audits(),5);assert.equal(await receipts(),3)
 assert.equal(await db.orders.count(),0);assert.equal(await db.payments.count(),0)
 console.log('PASS exact seller catalog terms: '+checks+' real HTTP calls, raw lexeme and each off-grid value rejected, truthful pack/weight and fractional tier/stock/BDT persisted, explicit zero/blank and derived variant aggregate preserved, historical exact receipt and atomic write/audit invariants; no order or payment')
}finally{await db.$disconnect()}
