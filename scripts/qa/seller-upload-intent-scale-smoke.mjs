// Real supplier upload and private location reconciliation at supported
// batch limits on a disposable synthetic dataset. No real stock, payment,
// provider, or physical warehouse action.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {realpathSync} from 'node:fs'
import {dirname,isAbsolute,resolve} from 'node:path'
import {PrismaClient} from '@prisma/client'
const configured=process.env.DATABASE_URL??'',base=new URL(process.env.QA_BASE??'http://127.0.0.1:3147')
if(!configured.startsWith('file:/'))throw Error('Disposable SQLite required')
const file=realpathSync(configured.slice(5)),root=process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP?realpathSync(process.env.RUNNER_TEMP):'/tmp',media=process.env.KYC_PRIVATE_DIR??''
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||configured!=='file:'+file||!file.startsWith(root+'/')||!isAbsolute(media)||!resolve(media).startsWith(dirname(file)+'/')||base.protocol!=='http:'||!['127.0.0.1','localhost'].includes(base.hostname)||base.pathname!=='/'||base.username||base.password||base.search||base.hash)throw Error('Disposable SQLite/private media and loopback only')
const db=new PrismaClient(),tag=randomUUID().slice(0,8),started=Date.now()
let checks=0
async function request(token,path,method='GET',body,headers={}){
 const r=await fetch(base.origin+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body instanceof FormData?{}:{'Content-Type':'application/json'}),...headers},body:body===undefined?undefined:body instanceof FormData?body:JSON.stringify(body)})
 checks++;return {status:r.status,json:await r.json(),headers:r.headers}
}
async function call(token,path,method='GET',body,expect=200,headers={}){
 const r=await request(token,path,method,body,headers);assert.equal(r.status,expect,method+' '+path+' '+JSON.stringify(r.json));return r.json
}
const reg=(role,i)=>call('','/api/auth/register','POST',{userType:role,authProvider:'email',email:role+'-'+tag+'-'+i+'@example.invalid',password:randomUUID()+'-Aa1!',fullName:'Synthetic import and location scale',businessName:'Synthetic '+i,...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})},201,{'X-Forwarded-For':'192.0.2.'+(i+1)})
const ticks=n=>Math.round(n*100)
const path='/api/supplier/bulk-upload',stockPath='/api/supplier/warehouse-stock'
const keyHeaders=(key,ip='192.0.2.2')=>({'Idempotency-Key':key,'X-Forwarded-For':ip})
try{
 const admin=await reg('admin',0),supplier=await reg('supplier',1),buyer=await reg('buyer',2),other=await reg('supplier',3)
 const owner=await db.supplierProfiles.findUniqueOrThrow({where:{userId:supplier.user.id}}),otherOwner=await db.supplierProfiles.findUniqueOrThrow({where:{userId:other.user.id}})
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2RYAAAAASUVORK5CYII=','base64')
 for(const type of ['trade_license','tin_certificate','nid_front','bank_statement']){
  const f=new FormData();f.append('type',type);f.append('file',new Blob([png],{type:'image/png'}),'local-only.png')
  const doc=(await call(supplier.token,'/api/supplier/verification','POST',f,201)).data
  await call(admin.token,'/api/supplier/verification/'+doc.id,'PATCH',{status:'verified'})
 }
 await call(admin.token,'/api/admin/suppliers','PATCH',{supplierId:owner.id,action:'approve'})
 const cat=(await call(admin.token,'/api/admin/categories','POST',{name:'Synthetic scale category '+tag,isActive:true},201)).data.id
 const header='name,categoryId,unit,moq,basePrice,stockQuantity'
 const batch=(n,invalid=false)=>({fileName:'fixture-'+n+'.csv',csv:[header,...Array.from({length:100},(_,i)=>`"Scale ${tag}, batch ${n} row ${i}",${cat},kg,1,${invalid&&i===99?'0':'12.50'},${((1025+i)/100).toFixed(2)}`)].join('\n')})
 const first=batch(1),key=randomUUID()
 const concurrent=await Promise.all([request(supplier.token,path,'POST',first,keyHeaders(key)),request(supplier.token,path,'POST',first,keyHeaders(key))])
 assert.deepEqual(concurrent.map(x=>x.status).sort((a,b)=>a-b),[200,201])
 const receipt=concurrent.find(x=>x.status===201).json.data,replayed=concurrent.find(x=>x.status===200).json.data
 assert.equal(receipt.uploadId,replayed.uploadId);assert.equal(receipt.successCount,100);assert.equal(replayed.replayed,true)
 assert.equal(await db.products.count({where:{supplierId:owner.id}}),100)
 const again=await call(supplier.token,path,'POST',first,200,keyHeaders(key));assert.equal(again.data.uploadId,receipt.uploadId);assert.equal(again.data.createdCount,100)
 const different={...first,csv:first.csv.replace('12.50','12.51')}
 assert.equal((await call(supplier.token,path,'POST',different,409,keyHeaders(key))).code,'UPLOAD_INTENT_CONFLICT')
 assert.equal(await db.sellerBulkUploads.count({where:{supplierId:owner.id}}),1)
 // Exact same file with a deliberate NEW intent is permitted; no inferred
 // uniqueness of product names or auto-dedup of a seller's intended listings.
 const deliberate=(await call(supplier.token,path,'POST',first,201,keyHeaders(randomUUID()))).data
 assert.notEqual(deliberate.uploadId,receipt.uploadId);assert.equal(deliberate.successCount,100)
 const third=(await call(supplier.token,path,'POST',batch(3),201,keyHeaders(randomUUID()))).data
 assert.equal(third.successCount,100)
 const fourth=(await call(supplier.token,path,'POST',batch(4,true),201,keyHeaders(randomUUID()))).data
 assert.equal(fourth.successCount,99);assert.equal(fourth.failureCount,1);assert.equal(fourth.errors[0].row,101)
 const failed={fileName:'fixture-invalid.csv',csv:header+'\nInvalid zero price,'+cat+',kg,1,0,8'}
 const failureKey=randomUUID(),failed1=await call(supplier.token,path,'POST',failed,422,keyHeaders(failureKey)),failed2=await call(supplier.token,path,'POST',failed,422,keyHeaders(failureKey))
 assert.equal(failed1.data.uploadId,failed2.data.uploadId);assert.equal(failed2.data.replayed,true);assert.equal(failed2.data.createdCount,0)
 const history=(await call(supplier.token,path)).data
 assert.equal(history.length,5);assert.equal(history.reduce((n,u)=>n+u.successCount,0),399);assert.equal(history.reduce((n,u)=>n+u.failureCount,0),2)
 assert.equal(history.filter(u=>u.id===receipt.uploadId).length,1)
 const uploads=await db.sellerBulkUploads.findMany({where:{supplierId:owner.id}})
 assert.equal(uploads.length,5);assert.equal(await db.auditLogs.count({where:{actorId:supplier.user.id,action:'seller_bulk_upload_processed'}}),5)
 assert.equal(await db.products.count({where:{supplierId:owner.id,isApproved:false}}),399)
 // A different seller can use their own independent explicit intent; scope
 // is the supplier/account, not a global file hash or key.
 const single={fileName:'other.csv',csv:header+'\nOther synthetic listing,'+cat+',kg,1,12.50,10.25'}
 const otherReceipt=(await call(other.token,path,'POST',single,201,keyHeaders(key,'192.0.2.4'))).data
 assert.notEqual(otherReceipt.uploadId,receipt.uploadId);assert.equal(await db.products.count({where:{supplierId:otherOwner.id}}),1)
 const plain=await db.products.findFirstOrThrow({where:{supplierId:owner.id,name:{contains:'batch 3 row 0'}}})
 await call(admin.token,'/api/admin/products','PATCH',{productId:plain.id,action:'approve',reason:'Only synthetic scale sale'})
 const variant=(await call(supplier.token,'/api/supplier/products','POST',{name:'Scale '+tag+' actual variants',description:'Local synthetic warehouse fixture',categoryId:cat,unit:'kg',moq:1,basePrice:15,stockQuantity:999,images:[],priceTiers:[],variants:[{variantName:'Size',variantValue:'A',stockQuantity:5.5},{variantName:'Size',variantValue:'B',stockQuantity:7.25}]},201)).data
 await call(admin.token,'/api/admin/products','PATCH',{productId:variant.id,action:'approve',reason:'Local scale variant sale'})
 const va=variant.variants.find(v=>v.variantValue==='A');assert(va)
 const a=(await call(supplier.token,'/api/supplier/warehouses','POST',{name:'Scale fixture location A',addressLine1:'Synthetic local A',city:'Dhaka',district:'Dhaka'},201)).data
 const b=(await call(supplier.token,'/api/supplier/warehouses','POST',{name:'Scale fixture location B',addressLine1:'Synthetic local B',city:'Dhaka',district:'Dhaka'},201)).data
 const addr=(await call(buyer.token,'/api/addresses','POST',{label:'Scale fixture',addressLine1:'Synthetic local address',city:'Dhaka',district:'Dhaka',postalCode:'1200'},201)).data.id
 const identity=r=>r.productId+':'+(r.variantId??'base')
 async function pages(){
  let after=null,items=[],scope='',pageCount=0;const seen=new Set()
  do{const params=new URLSearchParams({limit:'50',q:'Scale '+tag});if(after)params.set('after',after);const r=await request(supplier.token,stockPath+'?'+params)
   assert.equal(r.status,200,JSON.stringify(r.json));assert.equal(r.headers.get('cache-control'),'private, no-store')
   const data=r.json.data;assert.equal(data.locationReservationsEnabled,false)
   if(scope)assert.equal(data.locationScope,scope);scope=data.locationScope
   for(const row of data.items){assert(!seen.has(identity(row)));seen.add(identity(row));items.push(row)}
   after=data.nextCursor;pageCount++;assert(pageCount<20)
  }while(after)
  return {items,scope,pageCount}
 }
 const declarations=(rows,scope)=>rows.map(r=>({productId:r.productId,variantId:r.variantId,inventoryRevision:r.inventoryRevision,allocationRevision:r.allocationRevision,locationScope:scope,locations:[{warehouseId:a.id,quantity:2.25},{warehouseId:b.id,quantity:1.25}],unallocatedQuantity:(ticks(r.aggregateQuantity)-350)/100}))
 const reconcile=rows=>call(supplier.token,stockPath,'PATCH',{reason:'Synthetic exact location count scale fixture',updates:rows})
 let page=await pages();assert.equal(page.items.length,401);assert(page.items.every(r=>r.status==='unrecorded'))
 const pagination=page.pageCount
 for(let i=0;i<page.items.length;i+=50)await reconcile(declarations(page.items.slice(i,i+50),page.scope))
 page=await pages();assert.equal(page.items.length,401);assert(page.items.every(r=>r.status==='current'))
 const reconciled=await db.warehouseSkuStocks.findMany({where:{product:{supplierId:owner.id}},include:{locations:true}})
 assert.equal(reconciled.length,401);assert.equal(reconciled.reduce((n,rec)=>n+rec.locations.length,0),802)
 for(const row of reconciled)assert.equal(row.locations.reduce((n,l)=>n+ticks(l.quantity),ticks(row.unallocatedQuantity)),ticks(row.aggregateQuantity))
 const oldPlain=page.items.find(r=>r.productId===plain.id),oldVariant=page.items.find(r=>r.variantId===va.id)
 const sell=async(productId,variantId)=> (await call(buyer.token,'/api/orders/create-direct','POST',{productId,...(variantId?{variantId}:{}),quantity:1.25,shippingAddressId:addr,paymentMethod:'bank_transfer',acceptSeparateShipping:true},201,{'Idempotency-Key':randomUUID()})).data.orderId
 const plainOrder=await sell(plain.id,null),variantOrder=await sell(variant.id,va.id)
 page=await pages()
 for(const old of [oldPlain,oldVariant]){const row=page.items.find(r=>identity(r)===identity(old));assert.equal(ticks(row.aggregateQuantity),ticks(old.aggregateQuantity)-125);assert.equal(row.inventoryRevision,old.inventoryRevision+1);assert.equal(row.status,'needs_reconciliation');assert(row.locations.every(l=>l.currentQuantity===null))}
 await call(buyer.token,'/api/orders/'+plainOrder+'/cancel','POST',{},200)
 await call(buyer.token,'/api/orders/'+variantOrder+'/cancel','POST',{},200)
 page=await pages()
 for(const old of [oldPlain,oldVariant]){const row=page.items.find(r=>identity(r)===identity(old));assert.equal(ticks(row.aggregateQuantity),ticks(old.aggregateQuantity));assert.equal(row.inventoryRevision,old.inventoryRevision+2);assert.equal(row.status,'needs_reconciliation')}
 const stale=page.items.filter(r=>r.productId===plain.id||r.productId===variant.id);assert.equal(stale.length,3);await reconcile(declarations(stale,page.scope))
 page=await pages();assert.equal(page.items.length,401);assert(page.items.every(r=>r.status==='current'))
 assert.equal(await db.payments.count({where:{status:'success'}}),0)
 console.log(`PASS seller import intent/scale: ${checks} actual HTTP checks; five intended uploads, exact concurrent/retried receipts, changed-file refused, deliberate new import retained; 399 imported + 2 actual variants, ${pagination} pages, 401 reconciliations, 802 location rows, two real synthetic sales/cancels/recounts, no real payment. Local elapsed ${Date.now()-started}ms (not a production SLA).`)
}finally{await db.$disconnect()}
