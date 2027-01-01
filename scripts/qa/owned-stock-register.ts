// Real application handlers, isolated SQLite and synthetic accounts only.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
const seed=execFileSync('bun',['scripts/qa/buyer-saved-register-smoke.ts'],{encoding:'utf8'}),dir=seed.match(/^Disposable fixture: (\/tmp\/zylod-saved-register-[\w-]+)$/m)?.[1]
if(!dir)throw Error('Dedicated disposable fixture required')
process.env.DATABASE_URL='file:'+dir+'/fixture.sqlite'
const actors=JSON.parse(readFileSync(dir+'/actors.json','utf8')),keep=process.argv.includes('--serve')
const [{db},{NextRequest},{createSession},{ownedStockHttp}]=await Promise.all([import('../../src/lib/db'),import('next/server'),import('../../src/lib/auth'),import('../../src/lib/owned-stock-http')])
const srv=Bun.serve({hostname:'127.0.0.1',port:keep?Number(process.env.QA_PORT??3458):0,fetch(req){const r=new NextRequest(req);return ownedStockHttp(r,r.nextUrl.pathname.split('/').at(-1) as 'register'|'history'|'review'|'file'|'receipt')}})
try{
 const own=await db.supplierProfiles.update({where:{userId:'merchant'},data:{verificationStatus:'approved'}})
 const neighbor='other-stock';await db.users.create({data:{id:neighbor,userType:'supplier',authProvider:'email'}});actors[neighbor]=await createSession(neighbor)
 await db.supplierProfiles.create({data:{...Object.fromEntries(Object.entries(own).filter(([k])=>!['id','userId','createdAt','updatedAt'].includes(k))),userId:neighbor,companyName:'Other synthetic stockholder'} as any})
 await db.products.update({where:{id:'blue'},data:{stockQuantity:200,stockAlertThreshold:100}});await db.productVariants.update({where:{id:'indigo'},data:{sku:'নীল_%_A'}})
 await db.products.update({where:{id:'plain'},data:{stockQuantity:3.5,stockAlertThreshold:4}});await db.products.update({where:{id:'draft'},data:{stockQuantity:0}})
 await db.warehouseLocations.createMany({data:['hill','plain'].map((id,i)=>({id,supplierId:own.id,name:i?'Plain':'Hill',addressLine1:'Synthetic local only',city:'Dhaka',district:'Dhaka'}))})
 const decl=await db.warehouseSkuStocks.create({data:{productId:'blue',variantId:'indigo',skuKey:'variant:indigo',inventoryRevision:0,locationScope:JSON.stringify([['hill',0],['plain',0]]),aggregateQuantity:100,unallocatedQuantity:2.25,reconciledById:'merchant'}})
 await db.warehouseSkuLocationStocks.createMany({data:[{skuStockId:decl.id,warehouseId:'hill',quantity:97.75}]})
 const base='/api/supplier/inventory',rbase=base+'/restock',call=async(path:string,who='merchant',body?:object,key?:string)=>{const r=await fetch(new URL(path,srv.url),{method:body?'POST':'GET',headers:{...(who?{Authorization:'Bearer '+actors[who]}:{}),...(body?{'Content-Type':'application/json'}:{}),...(key?{'Idempotency-Key':key}:{})},...(body?{body:JSON.stringify(body)}:{})});return{s:r.status,j:await r.json()}}
 const reg=base+'/register',exact=reg+'?productId=blue&variantId=indigo',history=base+'/history?productId=blue&variantId=indigo',key='local-reviewed-restock-original',input={productId:'blue',variantId:'indigo',quantity:'১.২৫',reason:'Counted two opened wholesale cartons (synthetic)'}
 assert.equal((await call(reg,'')).s,401);assert.equal((await call(reg,'owner')).s,403);assert.equal((await call(exact,neighbor)).s,404);assert.equal((await call(reg+'?productId=blue')).s,409)
 const source=(await call(exact)).j.data;assert.equal(source.row.unit,'pcs');assert.equal(source.row.bundleSize,12);assert.equal(source.row.catalogQuantity,100);assert.equal(source.row.thresholdSource,'seller_setting');assert.equal(source.row.reservedQuantity,null);assert.equal(source.row.physicalOnHand,null);assert.equal(source.warehouse.status,'current');assert.equal(source.warehouse.locations.find((x:any)=>x.warehouseId==='plain').currentQuantity,0);assert.equal(source.warehouse.currentUnallocatedQuantity,2.25)
 const loose=await db.products.findUniqueOrThrow({where:{id:'plain'}})
 const copies=Array.from({length:7},(_,i)=>({...loose,id:'000-boundary-'+i,sku:'Boundary-SKU-'+i,slug:'boundary-lot-'+i}))
 await db.products.createMany({data:copies})
 const first=(await call(reg+'?limit=7')).j.data;const total=first.totalMatching;assert(total>60);const seen=new Set<string>(first.rows.map((x:any)=>JSON.stringify([x.productId,x.variantId])));const anchor=first.rows.at(-1);assert.equal(anchor.productId,'000-boundary-6');await db.products.delete({where:{id:anchor.productId}});let next=first.next
 while(next){const data=(await call(reg+'?limit=7&after='+next)).j.data;for(const x of data.rows){const k=JSON.stringify([x.productId,x.variantId]);assert(!seen.has(k));seen.add(k)}next=data.next}
 assert.equal(seen.size,total);assert.equal((await call(reg+'?state=public&after='+first.next)).s,400);assert.equal((await call(reg+'?after='+first.next,neighbor)).s,400)
 assert.deepEqual((await call(reg+'?q='+encodeURIComponent('নীল_%_'))).j.data.rows.map((x:any)=>x.variantId),['indigo'])
 assert.equal((await call(reg+'?state=out&q='+encodeURIComponent('SKU-draft'))).j.data.totalMatching,1);assert.equal((await call(reg+'?state=low&q=SKU-plain')).j.data.rows[0].catalogQuantity,3.5)
 assert.equal((await call(reg+'?productId=split&variantId=split-A')).j.data.row.catalogQuantity,null)
 const beforeOrders=await db.orders.count(),beforePayments=await db.payments.count();assert.equal((await call(rbase+'/receipt','merchant',undefined,key)).s,404)
 assert.equal((await call(rbase+'/review','merchant',{...input,quantity:'1.2500000000000001'})).s,400);assert.equal((await call(rbase+'/review','merchant',{...input,reason:' '})).s,400)
 const review=(await call(rbase+'/review','merchant',input)).j.data;assert.equal(review.after,101.25);assert.equal(review.productAfter,201.25)
 const file={...input,reviewRevision:review.reviewRevision,confirmRestock:true}
 assert.equal((await call(rbase+'/file','merchant',{...file,reason:'Unreviewed reason'},key)).s,409)
 assert.equal((await call(rbase+'/file','merchant',{...file,confirmRestock:false},key)).s,428)
 const race=await Promise.all([call(rbase+'/file','merchant',file,key),call(rbase+'/file','merchant',file,key)])
 assert.deepEqual(race.map(r=>r.s).sort(),[201,409],JSON.stringify(race))
 const original=(await call(rbase+'/receipt','merchant',undefined,key)).j.data;assert.equal(original.after,101.25);assert.equal(original.variantSku,'নীল_%_A');assert.equal(original.reason,input.reason);assert.equal((await call(rbase+'/receipt',neighbor,undefined,key)).s,404)
 const later=(await call(exact)).j.data;assert.equal(later.warehouse.status,'needs_reconciliation');assert.equal(later.warehouse.locations[0].currentQuantity,null);assert.equal(later.row.productTotal,201.25)
 const n=await db.auditLogs.count({where:{action:'stock_restock_recorded'}});assert.equal(n,1)
 await db.auditLogs.create({data:{actorId:'merchant',action:'inventory_updated',entityType:'products',createdAt:new Date('2023-01-01T00:00:00Z'),metadata:JSON.stringify({actorType:'supplier',supplierId:own.id,updates:[{variantId:'indigo',before:95,after:100},{variantId:'navy',before:12345,after:4}]})}})
 const h0=await call(history+'&limit=1');if(h0.s!==200){await (await import('../../src/lib/owned-stock-register')).stockHistory('merchant',new URL(history+'&limit=1','http://127.0.0.1').searchParams);throw Error(JSON.stringify(h0))}const h=h0.j.data;assert.equal(h.totalMatching,2);assert.equal(h.rows[0].reason,input.reason);const h2=(await call(history+'&limit=1&after='+h.next)).j.data;assert.equal(h2.rows[0].after,100);assert.equal(h2.rows[0].reason,null);assert.equal(h2.rows[0].at,'2023-01-01T00:00:00.000Z');assert(!JSON.stringify(h2).includes('12345'))
 await db.supplierProfiles.update({where:{id:own.id},data:{verificationStatus:'pending'}});assert.equal((await call(exact)).s,403);assert.deepEqual((await call(rbase+'/receipt','merchant',undefined,key)).j.data,original)
 assert.equal(await db.orders.count(),beforeOrders);assert.equal(await db.payments.count(),beforePayments);assert.equal(await db.productVariants.findUniqueOrThrow({where:{id:'navy'}}).then(x=>x.stockQuantity),100)
 await db.supplierProfiles.update({where:{id:own.id},data:{verificationStatus:'approved'}})
 writeFileSync(dir+'/actors.json',JSON.stringify(actors),{mode:0o600});writeFileSync(dir+'/stock-136.json',JSON.stringify({exact,history,input,key,original}),{mode:0o600});console.log('PASS actual approved-owner stock register, literal SKU and deleted-anchor paging, exact option restock and source-aware alert, immutable original, changed evidence refusal, history privacy and stale location counts; no fictional reservation, order or payment.');console.log('Disposable fixture:',dir)
 if(keep)await new Promise(()=>{})
}finally{srv.stop(true);await db.$disconnect()}
