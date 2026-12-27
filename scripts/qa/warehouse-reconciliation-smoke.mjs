// Disposable warehouse/SKU declaration regression. Never point at a live DB.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { dirname, isAbsolute, resolve } from 'node:path'
import { PrismaClient } from '@prisma/client'
const base = new URL(process.env.QA_BASE ?? 'http://127.0.0.1:3147')
const configured=process.env.DATABASE_URL ?? ''
if (!configured.startsWith('file:/')) throw Error('An absolute disposable SQLite DB is required')
const dbPath=realpathSync(configured.slice(5))
const root=process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP?realpathSync(process.env.RUNNER_TEMP):'/tmp'
const privateDir=process.env.KYC_PRIVATE_DIR ?? ''
if (process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||configured!=='file:'+dbPath||!dbPath.startsWith(root+'/')||
 !isAbsolute(privateDir)||!resolve(privateDir).startsWith(dirname(dbPath)+'/')||base.protocol!=='http:'||
 !['127.0.0.1','localhost'].includes(base.hostname)||base.pathname!=='/'||base.username||base.password||base.search||base.hash) throw Error('Local disposable DB, KYC directory and loopback server required')
const db=new PrismaClient()
const tag=randomUUID().slice(0,8), password=randomUUID()+'-Aa1!'
const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2RYAAAAASUVORK5CYII=','base64')
async function request(token,path,method='GET',body,options={}){
 const r=await fetch(base.origin+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body instanceof FormData?{}:{'content-type':'application/json'}),...options},body:body===undefined?undefined:body instanceof FormData?body:JSON.stringify(body)})
 const j=await r.json().catch(()=>null)
 return {status:r.status,j,headers:r.headers}
}
async function call(token,path,method='GET',body,expect=200,options={}){
 const r=await request(token,path,method,body,options)
 assert.equal(r.status,expect,method+' '+path+' '+JSON.stringify(r.j))
 return r.j
}
const register=async(role,i)=>call('', '/api/auth/register','POST',{userType:role,authProvider:'email',email:role+'-'+tag+'-'+i+'@example.invalid',password,fullName:'Synthetic stock fixture',businessName:'Local fixture '+tag,...(role==='admin'&&process.env.ADMIN_BOOTSTRAP_SECRET?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})},201,{'X-Forwarded-For':'192.0.2.'+(i+1)})
const stockPath='/api/supplier/warehouse-stock'
const warehousePath='/api/supplier/warehouses'
const qty=n=>Math.round(n*100)/100
const identity=r=>r.productId+':'+(r.variantId??'base')
function declarations(rows,scope,warehouses,split) {
 return rows.map(row=>{
  const per=split(row)
  return {productId:row.productId,variantId:row.variantId,inventoryRevision:row.inventoryRevision,
    allocationRevision:row.allocationRevision,locationScope:scope,unallocatedQuantity:per.unallocated,
    locations:warehouses.filter(w=>w.isActive).map(w=>({warehouseId:w.id,quantity:per.counts[w.id]??0}))}
 })
}
async function pages(token,q=''){
 let cursor=null, items=[], warehouses, scope, pageCount=0, seen=new Set()
 do{
  const p=new URLSearchParams({limit:'15'});if(cursor)p.set('after',cursor);if(q)p.set('q',q)
  const out=await request(token,stockPath+'?'+p)
  assert.equal(out.status,200,JSON.stringify(out.j))
  assert.equal(out.headers.get('cache-control'),'private, no-store')
  const data=out.j.data;assert.equal(data.locationReservationsEnabled,false)
  if(scope!==undefined)assert.equal(data.locationScope,scope)
  scope=data.locationScope;warehouses=data.warehouses
  for(const row of data.items){assert(!seen.has(identity(row)),'pagination duplicate');seen.add(identity(row));items.push(row)}
  cursor=data.nextCursor;pageCount++;assert(pageCount<20)
 }while(cursor)
 return {items,warehouses,scope,pageCount}
}
const reconcile=(token,updates,expect=200,path=stockPath)=>call(token,path,'PATCH',{reason:'Disposable verification of explicit warehouse count',updates},expect)
try{
 const admin=await register('admin',0),seller=await register('supplier',1),other=await register('supplier',2),buyer=await register('buyer',3)
 const profile=await db.supplierProfiles.findUniqueOrThrow({where:{userId:seller.user.id}})
 const otherProfile=await db.supplierProfiles.findUniqueOrThrow({where:{userId:other.user.id}})
 const cid=(await call(admin.token,'/api/admin/categories','POST',{name:'Synthetic warehouse '+tag,isActive:true},201)).data.id
 for(const type of ['trade_license','tin_certificate','nid_front','bank_statement']){
  const f=new FormData();f.append('type',type);f.append('file',new Blob([PNG],{type:'image/png'}),'fixture.png')
  const doc=(await call(seller.token,'/api/supplier/verification','POST',f,201)).data
  await call(admin.token,'/api/supplier/verification/'+doc.id,'PATCH',{status:'verified'},200)
 }
 await call(admin.token,'/api/admin/suppliers','PATCH',{supplierId:profile.id,action:'approve'},200)
 const createLocation=async(who,n)=>(await call(who,warehousePath,'POST',{name:tag+' '+n,addressLine1:'Synthetic local street '+n,city:'Dhaka',district:'Dhaka'},201)).data
 const a=await createLocation(seller.token,'A'),b=await createLocation(seller.token,'B'),foreign=await createLocation(other.token,'Foreign')
 const imported=['name,categoryId,unit,moq,basePrice,stockQuantity',...Array.from({length:40},(_,i)=>`"Local ${tag}, batch ${i+1}",${cid},kg,1,12.50,${10.5+i}`),'Invalid,'+cid+',kg,1,0,8'].join('\n')
 const uploaded=(await call(seller.token,'/api/supplier/bulk-upload','POST',{csv:imported,fileName:'local-warehouse-reconciliation.csv'},201)).data
 assert.equal(uploaded.successCount,40);assert.equal(uploaded.failureCount,1)
 const variant=(await call(seller.token,'/api/supplier/products','POST',{name:'Local '+tag+' variants',description:'Synthetic fixture only',categoryId:cid,unit:'kg',moq:1,basePrice:15,stockQuantity:999,images:[],priceTiers:[],variants:[{variantName:'Size',variantValue:'A',stockQuantity:5.5},{variantName:'Size',variantValue:'B',stockQuantity:7.25}]},201)).data
 assert.equal(variant.stockQuantity,12.75)
 const vA=variant.variants.find(v=>v.variantValue==='A'),vB=variant.variants.find(v=>v.variantValue==='B')
 const plain=await db.products.findFirstOrThrow({where:{supplierId:profile.id,name:{contains:'batch 1'}},orderBy:{name:'asc'}})
 for(const p of [variant,plain])await call(admin.token,'/api/admin/products','PATCH',{productId:p.id,action:'approve',reason:'Synthetic listing'},200)
 const addr=(await call(buyer.token,'/api/addresses','POST',{label:'Fixture',addressLine1:'Synthetic delivery address',city:'Dhaka',district:'Dhaka',postalCode:'1000'},201)).data
 let page=await pages(seller.token,tag)
 assert.equal(page.items.length,42);assert(page.pageCount>=3);assert(page.items.every(x=>x.status==='unrecorded'&&x.currentUnallocatedQuantity===null&&x.locations.every(l=>l.currentQuantity===null)))
 assert.equal((await request(buyer.token,stockPath)).status,401)
 assert.equal((await request(other.token,stockPath+'?supplierId='+profile.id)).status,404)
 assert.equal((await request(admin.token,stockPath)).status,400)
 const otherPage=await pages(other.token)
 assert.equal(otherPage.items.length,0);assert.deepEqual(otherPage.warehouses.map(w=>w.id),[foreign.id])
 const split=row=>({counts:{[a.id]:2.25,[b.id]:1.25},unallocated:qty(row.aggregateQuantity-3.5)})
 const initial=declarations(page.items,page.scope,page.warehouses,split)
 // Reject foreign warehouse, overcount, parent stock of variant-backed listing and foreign product ownership.
 const first=initial[0]
 await reconcile(seller.token,[{...first,locations:[{warehouseId:foreign.id,quantity:2.25},{warehouseId:b.id,quantity:1.25}]}],409)
 await reconcile(seller.token,[{...first,unallocatedQuantity:first.unallocatedQuantity+1}],409)
 const variantReq=initial.find(x=>x.variantId===vA.id)
 await reconcile(seller.token,[{...variantReq,variantId:null}],409)
 await reconcile(other.token,[{...first,locationScope:otherPage.scope,locations:[{warehouseId:foreign.id,quantity:0}],unallocatedQuantity:page.items.find(r=>r.productId===first.productId&&r.variantId===first.variantId).aggregateQuantity}],404)
 await reconcile(seller.token,[...initial])
 page=await pages(seller.token,tag)
 assert.equal(page.items.length,42)
 assert(page.items.every(r=>r.status==='current'&&r.allocationRevision===1&&r.locations.filter(l=>l.active).every(l=>l.currentQuantity!=null)))
 assert.equal(await db.warehouseSkuStocks.count({where:{product:{supplierId:profile.id}}}),42)
 assert.equal(await db.warehouseSkuLocationStocks.count({where:{skuStock:{product:{supplierId:profile.id}}}}),84)
 assert.equal(await db.auditLogs.count({where:{action:'warehouse_sku_reconciled',actorId:seller.user.id}}),42)
 // Batch is all-or-nothing, and stale allocation revision cannot overwrite a concurrent operator.
 const fresh=declarations(page.items,page.scope,page.warehouses,split),bad={...fresh[1],unallocatedQuantity:fresh[1].unallocatedQuantity+1}
 await reconcile(seller.token,[fresh[0],bad],409)
 assert.equal((await db.warehouseSkuStocks.findUniqueOrThrow({where:{productId_skuKey:{productId:fresh[0].productId,skuKey:fresh[0].variantId?'variant:'+fresh[0].variantId:'base'}}})).allocationRevision,1)
 const raceBody={reason:'Concurrent synthetic count',updates:[fresh[0]]}
 const race=await Promise.all([request(seller.token,stockPath,'PATCH',raceBody),request(seller.token,stockPath,'PATCH',raceBody)])
 assert.deepEqual(race.map(r=>r.status).sort(),[200,409])
 await call(seller.token,warehousePath+'/'+a.id,'PATCH',{isActive:false},409)
 await call(seller.token,warehousePath+'/'+a.id,'PATCH',{addressLine1:'Unexpected replacement address'},409)
 await call(seller.token,warehousePath+'/'+a.id,'DELETE',undefined,409)
 assert.equal((await db.warehouseLocations.findUniqueOrThrow({where:{id:a.id}})).isActive,true)
 // A newly added active location cannot silently inherit a zero count.
 const c=await createLocation(seller.token,'C')
 let afterLocation=await pages(seller.token,tag)
 assert(afterLocation.items.every(r=>r.status==='needs_reconciliation'&&r.locations.every(l=>l.currentQuantity===null)))
 assert(afterLocation.items.every(r=>r.locations.find(l=>l.warehouseId===c.id)?.lastRecordedQuantity===null))
 await reconcile(seller.token,[fresh[1]],409)
 const keep=declarations(afterLocation.items,afterLocation.scope,afterLocation.warehouses,split)
 await reconcile(seller.token,keep)
 await call(seller.token,warehousePath+'/'+c.id,'PATCH',{addressLine1:'Synthetic revised empty location'},200)
 afterLocation=await pages(seller.token,tag);assert(afterLocation.items.every(r=>r.status==='needs_reconciliation'))
 page=afterLocation
 await reconcile(seller.token,declarations(page.items,page.scope,page.warehouses,split))
 page=await pages(seller.token,tag)
 // Actual direct variant sale and net-zero unpaid cancellation must both invalidate old counts.
 const rowA=page.items.find(r=>r.variantId===vA.id)
 const order=(await call(buyer.token,'/api/orders/create-direct','POST',{productId:variant.id,variantId:vA.id,quantity:2,shippingAddressId:addr.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true},201,{'Idempotency-Key':randomUUID()})).data
 let p=await db.products.findUniqueOrThrow({where:{id:variant.id}})
 assert.equal(p.inventoryRevision,rowA.inventoryRevision+1);assert.equal(p.stockQuantity,10.75)
 let changed=await pages(seller.token,tag)
 assert(changed.items.filter(r=>r.productId===variant.id).every(r=>r.status==='needs_reconciliation'&&r.locations.every(l=>l.currentQuantity===null)))
 assert.equal(changed.items.find(r=>r.variantId===vA.id).varianceFromLastCount,-2)
 assert.equal((await db.productVariants.findUniqueOrThrow({where:{id:vA.id}})).stockQuantity,3.5)
 await call(buyer.token,'/api/orders/'+order.orderId+'/cancel','POST',{},200)
 p=await db.products.findUniqueOrThrow({where:{id:variant.id}})
 assert.equal(p.stockQuantity,12.75);assert.equal(p.inventoryRevision,rowA.inventoryRevision+2)
 changed=await pages(seller.token,tag)
 const restored=changed.items.find(r=>r.variantId===vA.id)
 assert.equal(restored.varianceFromLastCount,0);assert.equal(restored.status,'needs_reconciliation')
 assert(restored.locations.every(l=>l.currentQuantity===null))
 const scopePath=stockPath+'?supplierId='+profile.id
 await reconcile(admin.token, declarations(changed.items.filter(r=>r.productId===variant.id),changed.scope,changed.warehouses,split),200,scopePath)
 assert.equal(await db.auditLogs.count({where:{actorId:admin.user.id,action:'warehouse_sku_reconciled'}}),2)
 // Ordinary cart checkout changes a bulk imported SKU, not a location.
 const oldPlain=changed.items.find(r=>r.productId===plain.id)
 await call(buyer.token,'/api/orders','POST',{items:[{productId:plain.id,quantity:1.5}],shippingAddressId:addr.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true},201,{'Idempotency-Key':randomUUID()})
 changed=await pages(seller.token,tag)
 const soldPlain=changed.items.find(r=>r.productId===plain.id)
 assert.equal(soldPlain.inventoryRevision,oldPlain.inventoryRevision+1);assert.equal(soldPlain.status,'needs_reconciliation')
 assert.equal(soldPlain.aggregateQuantity,qty(oldPlain.aggregateQuantity-1.5))
 // A synthetic historic aggregate discrepancy must not be hidden by location reconciliation.
 await db.products.update({where:{id:variant.id},data:{stockQuantity:999}})
 changed=await pages(seller.token,tag);assert(changed.items.filter(r=>r.productId===variant.id).every(r=>r.status==='aggregate_mismatch'))
 await reconcile(seller.token,declarations(changed.items.filter(r=>r.productId===variant.id),changed.scope,changed.warehouses,split),409)
 await call(seller.token,'/api/supplier/inventory','PATCH',{updates:[{variantId:vB.id,delta:0}]},200)
 assert.equal((await db.products.findUniqueOrThrow({where:{id:variant.id}})).stockQuantity,12.75)
 // An explicitly reconciled transfer to the unallocated pool allows retiring a location.
 changed=await pages(seller.token,tag)
 await reconcile(seller.token, declarations(changed.items,changed.scope,changed.warehouses,row=>({counts:{[a.id]:1},unallocated:qty(row.aggregateQuantity-1)})))
 assert.equal(await db.warehouseSkuLocationStocks.count({where:{warehouseId:b.id}}),0)
 await call(seller.token,warehousePath+'/'+b.id,'DELETE',undefined,200)
 const publicDirectory=await call('', '/api/warehouses?q='+encodeURIComponent(tag))
 assert.equal(publicDirectory.locationReservationsEnabled,false);assert.equal(publicDirectory.locationInventoryTracked,false)
 assert(publicDirectory.data.some(w=>w.id===a.id));assert(!publicDirectory.data.some(w=>w.id===b.id))
 assert(publicDirectory.data.every(w=>!('skuStocks' in w)&&!('locationRevision' in w)&&!('stockQuantity' in w)))
 page=await pages(seller.token,tag)
 assert(page.items.every(r=>r.status==='needs_reconciliation'))
 console.log('PASS warehouse reconciliation: 40 CSV products + 2 real variants, 42 SKU declarations/84 location rows, 3-page cursor coverage, exact 2-decimal conservation, ownership/audit/atomic batches, revision races, location change guards, real variant sale and net-zero cancellation, ordinary checkout, aggregate mismatch refusal, explicit retirement and private/public separation')
}finally{await db.$disconnect()}
