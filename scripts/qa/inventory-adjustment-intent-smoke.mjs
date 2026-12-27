// Actual ordinary inventory adjustment and receipt/revision invariants. Synthetic disposable data only.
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
const reg=(role,i)=>call('','/api/auth/register','POST',{userType:role,authProvider:'email',email:role+'-'+tag+'-'+i+'@example.invalid',password:randomUUID()+'-Aa1!',fullName:'Synthetic product edit',businessName:'Synthetic '+i,...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})},201,{'X-Forwarded-For':'192.0.2.'+(i+1)})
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
 const path='/api/supplier/inventory',key=randomUUID(),tick=n=>Math.round(n*100)
 const inventory=async()=> (await call(seller.token,path)).data.items.find(r=>r.id===p.id)
 const adjust=(updates,key=randomUUID(),expect=200,token=seller.token)=>call(token,path,'PATCH',{updates},expect,key?{'Idempotency-Key':key}:{})
 const rawAdjust=(updates,key)=>request(seller.token,path,'PATCH',{updates},{'Idempotency-Key':key})
 const original=await inventory();assert(Number.isInteger(original.inventoryRevision))
 assert.equal(original.stockQuantity,9.25);assert.equal(original.variants.find(v=>v.id===a.id).stockQuantity,5.5)
 const update=[{variantId:a.id,delta:1.25}]
 const race=await Promise.all([rawAdjust(update,key),rawAdjust(update,key)])
 assert.deepEqual(race.map(x=>x.status),[200,200],JSON.stringify(race))
 assert.deepEqual(race.map(x=>x.json.data.replayed).sort(),[false,true])
 assert.deepEqual(race[0].json.data.results,race[1].json.data.results)
 assert.equal(race[0].json.data.results[0].after,6.75)
 assert.equal(await db.supplierInventoryEditReceipts.count({where:{actorId:seller.user.id}}),1)
 let now=await inventory();assert.equal(now.stockQuantity,10.5);assert.equal(now.inventoryRevision,original.inventoryRevision+1)
 assert.equal(now.variants.find(v=>v.id===a.id).stockQuantity,6.75)
 assert.equal((await adjust([{variantId:a.id,delta:2.5}],key,409)).code,'INVENTORY_INTENT_CONFLICT')
 await adjust([{variantId:a.id,delta:.25}])
 const replay=await adjust(update,key)
 assert.equal(replay.data.replayed,true);assert.equal(replay.data.results[0].after,6.75)
 now=await inventory();assert.equal(now.variants.find(v=>v.id===a.id).stockQuantity,7)
 const loaded=now
 await call(buyer.token,'/api/orders/create-direct','POST',{productId:p.id,variantId:a.id,quantity:1.25,shippingAddressId:addr,paymentMethod:'bank_transfer',acceptSeparateShipping:true},201,{'Idempotency-Key':randomUUID()})
 const afterSale=await inventory();assert.equal(afterSale.variants.find(v=>v.id===a.id).stockQuantity,5.75)
 const stale=[{variantId:a.id,newQuantity:8.5,expectedInventoryRevision:loaded.inventoryRevision}]
 assert.equal((await adjust(stale,randomUUID(),409)).code,'STOCK_REVISION_CHANGED')
 assert.equal((await adjust([{variantId:a.id,newQuantity:8.5}],randomUUID(),409)).code,'STOCK_REVISION_REQUIRED')
 assert.equal((await inventory()).stockQuantity,afterSale.stockQuantity)
 const explicit=[{variantId:a.id,newQuantity:6.25,expectedInventoryRevision:afterSale.inventoryRevision}],absoluteKey=randomUUID()
 const counted=await adjust(explicit,absoluteKey)
 assert.equal(counted.data.results[0].after,6.25)
 const again=await adjust(explicit,absoluteKey);assert.equal(again.data.replayed,true);assert.deepEqual(again.data.results,counted.data.results)
 now=await inventory();assert.equal(now.stockQuantity,10);assert.equal(now.inventoryRevision,afterSale.inventoryRevision+1)
 const thresholdKey=randomUUID(),threshold=[{productId:p.id,stockAlertThreshold:21.25}]
 const setThreshold=await adjust(threshold,thresholdKey)
 assert.equal(setThreshold.data.results[0].thresholdAfter,21.25)
 assert.equal((await adjust(threshold,thresholdKey)).data.replayed,true)
 const beforeFailures=await inventory(),receiptCount=await db.supplierInventoryEditReceipts.count({where:{actorId:seller.user.id}}),auditCount=await db.auditLogs.count({where:{actorId:seller.user.id,action:'inventory_updated'}})
 assert.equal(beforeFailures.inventoryRevision,now.inventoryRevision)
 assert.equal((await adjust([{variantId:a.id,delta:1.234}],randomUUID(),422)).code,'INVENTORY_OFF_GRID')
 assert.equal((await adjust([{variantId:a.id,delta:1},{variantId:a.id,delta:-100}],randomUUID(),409)).code,'NEGATIVE_STOCK')
 assert.equal((await inventory()).stockQuantity,beforeFailures.stockQuantity)
 assert.equal(await db.supplierInventoryEditReceipts.count({where:{actorId:seller.user.id}}),receiptCount)
 assert.equal(await db.auditLogs.count({where:{actorId:seller.user.id,action:'inventory_updated'}}),auditCount)
 await adjust([{variantId:a.id,delta:.10},{variantId:a.id,delta:.20},{variantId:b.id,delta:.25}])
 now=await inventory();assert.equal(now.variants.find(v=>v.id===a.id).stockQuantity,6.55);assert.equal(now.variants.find(v=>v.id===b.id).stockQuantity,4);assert.equal(now.stockQuantity,10.55)
 await adjust([{variantId:a.id,delta:.25}],null)
 await adjust([{variantId:a.id,delta:.25}],null)
 now=await inventory();assert.equal(now.variants.find(v=>v.id===a.id).stockQuantity,7.05);assert.equal(now.stockQuantity,11.05)
 assert.equal(await db.supplierInventoryEditReceipts.count({where:{actorId:seller.user.id}}),5)
 assert.equal(await db.auditLogs.count({where:{actorId:seller.user.id,action:'inventory_updated'}}),7)
 const ka=randomUUID(),kb=randomUUID(),first=[{variantId:a.id,newQuantity:7.25,expectedInventoryRevision:now.inventoryRevision}],second=[{variantId:a.id,newQuantity:7.5,expectedInventoryRevision:now.inventoryRevision}]
 const simultaneous=await Promise.all([rawAdjust(first,ka),rawAdjust(second,kb)])
 assert(simultaneous.some(x=>x.status===200),JSON.stringify(simultaneous));assert.equal(simultaneous.filter(x=>x.status===200).length,1)
 const loser=simultaneous[0].status===200?1:0
 assert([409,503].includes(simultaneous[loser].status),JSON.stringify(simultaneous))
 if(simultaneous[loser].status===503)assert.equal((await adjust(loser?second:first,loser?kb:ka,409)).code,'STOCK_REVISION_CHANGED')
 const final=await inventory(),winning=simultaneous[1-loser].json.data.results[0].after;assert.equal(final.variants.find(v=>v.id===a.id).stockQuantity,winning);assert.equal(tick(final.stockQuantity),tick(winning)+400)
 assert.equal(await db.supplierInventoryEditReceipts.count({where:{actorId:seller.user.id}}),6)
 assert.equal(await db.auditLogs.count({where:{actorId:seller.user.id,action:'inventory_updated'}}),8)
 // Another genuine synthetic seller can use their own key independently.
 const secondSeller=await reg('supplier',3)
 const secondProduct=(await call(secondSeller.token,'/api/supplier/products','POST',{...body,name:'Other synthetic '+tag,variants:[],stockQuantity:10},201)).data
 await adjust([{productId:secondProduct.id,delta:.25}],key,200,secondSeller.token)
 assert.equal((await db.products.findUniqueOrThrow({where:{id:secondProduct.id}})).stockQuantity,10.25)
 assert.equal(await db.supplierInventoryEditReceipts.count({where:{requestKey:key}}),2)
 const warehouseRows=(await call(seller.token,'/api/supplier/warehouse-stock?limit=50')).data
 assert.equal(warehouseRows.items.find(r=>r.variantId===a.id).status,'needs_reconciliation')
 assert.equal(await db.warehouseSkuStocks.count({where:{variantId:a.id}}),1)
 assert.equal(await db.orderItems.count({where:{variantId:a.id}}),1)
 assert.equal(await db.payments.count({where:{status:'success'}}),0)
 console.log('PASS exact inventory adjustment intent: '+checks+' actual HTTP checks; same-key concurrent and delayed recovery, changed body conflict, old receipt after new stock, observed absolute version and competing recount, decimal conservation, atomic negative rollback, deliberate legacy deltas, scoped receipt/audit counts, separate actor key, actual unpaid reservation and location declaration stale; no real payment')
}finally{await db.$disconnect()}
