// Run with Bun against a schema-pushed, disposable SQLite fixture only.
import assert from 'node:assert/strict'
import {realpathSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {spawn} from 'node:child_process'
const path=process.env.DATABASE_URL?.slice(5)
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!path?.startsWith('/tmp/zylod-cart-review-')||process.env.DATABASE_URL!=='file:'+realpathSync(path))throw Error('A disposable cart-receipt fixture in /tmp is required')
const {NextRequest}=await import('next/server'),{POST}=await import('../../src/app/api/cart/bulk/route.ts')
if(process.argv.includes('--serve')){
 const app=Bun.serve({hostname:'127.0.0.1',port:0,async fetch(req){return POST(new NextRequest(req.url,{method:'POST',headers:req.headers,body:await req.text()}))}})
 console.log('READY http://127.0.0.1:'+app.port)
}else{
 const processes=[],{db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
 const session=async()=>{const u=await db.users.create({data:{userType:'buyer',authProvider:'email'}});return {id:u.id,token:await createSession(u.id)}}
 async function start(){
  const child=spawn(process.execPath,[import.meta.path,'--serve'],{stdio:['ignore','pipe','inherit'],env:process.env});processes.push(child)
  for await(const buf of child.stdout){const m=String(buf).match(/READY (http:\/\/127\.0\.0\.1:\d+)/);if(m)return m[1]}
  throw Error('Loopback fixture did not start')
 }
 try{
  const [a,b]=await Promise.all([start(),start()]),buyer=await session(),other=await session(),tag=randomUUID()
  const supplier=await db.users.create({data:{authProvider:'email',userType:'supplier'}}),sp=await db.supplierProfiles.create({data:{userId:supplier.id,companyName:'Disposable paper supplier',nidNumber:'fixture',nidFrontImageUrl:'fixture',nidBackImageUrl:'fixture',tradeLicenseNumber:'fixture',tradeLicenseImageUrl:'fixture',tinNumber:'fixture',bankAccountName:'fixture',bankAccountNumber:'fixture',bankName:'fixture',branch:'fixture'}}),cat=await db.categories.create({data:{slug:'cart-'+tag,name:'Disposable category'}})
  const p=await db.products.create({data:{supplierId:sp.id,categoryId:cat.id,sku:'ROLL-'+tag,slug:'roll-'+tag,name:'Paper rolls',description:'Disposable catalog only',unit:'pcs',bundleSize:12,moq:1,basePrice:47.125,stockQuantity:90,isActive:true,isApproved:true}})
  const body={items:[{productId:p.id,quantity:2.25}]},key=randomUUID()
  const post=async(base,body,key,owner=buyer)=>{const r=await fetch(base+'/api/cart/bulk',{method:'POST',headers:{Authorization:'Bearer '+owner.token,'Content-Type':'application/json',...(key?{'Idempotency-Key':key}:{})},body:typeof body==='string'?body:JSON.stringify(body),signal:AbortSignal.timeout(75000)});return {s:r.status,j:await r.json()}}
  const rows=(owner=buyer)=>db.cartItems.findMany({where:{cart:{buyerId:owner.id}},select:{id:true,quantity:true}})
  if(process.env.QA_CART_RECEIPT_BASELINE==='1'){
   const first=await post(a,body,key),second=await post(b,body,key)
   assert.equal(first.j.results[0].status,'added');assert.equal(second.j.results[0].status,'merged');assert.equal((await rows())[0].quantity,4.5)
   console.log('BASELINE: same keyed retry across processes appended 2.25 again after a lost response')
  }else{
   const missing=await post(a,{...body,recoverOnly:true},key);assert.equal(missing.s,409);assert.equal(missing.j.code,'bulk_cart_filing_not_found');assert.equal((await rows()).length,0)
   const parallel=await Promise.all([a,b,b,a].map(base=>post(base,body,key)));let successful=parallel.filter(x=>x.s===200)
   for(const r of parallel){if(r.s!==200){assert.equal(r.j.code,'bulk_cart_busy');const again=await post(a,{...body,recoverOnly:true},key);assert.equal(again.s,200);successful.push(again)}}
   assert.equal(successful.filter(r=>r.j.replayed===false).length,1);const first=successful.find(r=>r.j.replayed===false).j
   assert(first.filingReceipt.id&&first.filingReceipt.cartId);assert.equal(new Set(successful.map(x=>x.j.filingReceipt.id)).size,1)
   assert.equal(await db.cartBulkAddReceipts.count({where:{buyerId:buyer.id}}),1);assert.equal((await rows())[0].quantity,2.25)
   assert.equal(first.results[0].cartQuoteAtAdd.unitPrice,47.125);assert.equal(first.results[0].cartQuoteAtAdd.item.bundleSize,12);assert.equal(first.results[0].quantity,2.25)
   const same=await post(b,'{"recoverOnly":true,"items":[{"quantity":2.2500,"productId":"'+p.id+'"}]}',key);assert.equal(same.s,200);assert.equal(same.j.replayed,true)
   const different=await post(a,'{"items":[{"productId":"'+p.id+'","quantity":2.250000000000000001}]}',key);assert.equal(different.s,409);assert.equal(different.j.code,'bulk_cart_filing_changed')
   const next=await post(b,{items:[{productId:p.id,quantity:1.5}]},randomUUID());assert.equal(next.j.results[0].status,'merged');assert.equal(next.j.results[0].previousQuantity,2.25);assert.equal(next.j.results[0].quantity,3.75)
   await db.products.update({where:{id:p.id},data:{bundleSize:20,basePrice:60}})
   const replay=await post(b,{...body,recoverOnly:true},key);assert.deepEqual(replay.j.results,first.results);assert.equal(replay.j.data,null);assert.equal(replay.j.cartProjection,'not_read_on_replay');assert.deepEqual(replay.j.filingReceipt,first.filingReceipt);assert.equal((await rows())[0].quantity,3.75)
   const otherMissing=await post(a,{...body,recoverOnly:true},key,other);assert.equal(otherMissing.s,409);assert.equal((await rows(other)).length,0)
   const mixedKey=randomUUID(),mixedBody={items:[{productId:p.id,quantity:1},{productId:p.id,quantity:200}]},mixed=await post(a,mixedBody,mixedKey)
   assert.deepEqual(mixed.j.results.map(x=>x.status),['merged','rejected']);assert.equal(mixed.j.results[0].cartQuoteAtAdd.item.bundleSize,20)
   await db.products.update({where:{id:p.id},data:{stockQuantity:500}});const recoveredMixed=await post(b,mixedBody,mixedKey);assert.deepEqual(recoveredMixed.j.results,mixed.j.results);assert.equal((await rows())[0].quantity,4.75)
   const badKey=randomUUID(),badBody={items:[{productId:p.id,quantity:900}]},bad=await post(b,badBody,badKey);assert.equal(bad.j.results[0].status,'rejected');await db.products.update({where:{id:p.id},data:{stockQuantity:1000}});const badReplay=await post(a,badBody,badKey);assert.deepEqual(badReplay.j.results,bad.j.results);assert.equal((await rows())[0].quantity,4.75)
   await db.cartItems.delete({where:{id:(await rows())[0].id}});const removed=await post(b,body,key);assert.equal(removed.j.replayed,true);assert.deepEqual(removed.j.results,first.results);assert.equal((await rows()).length,0)
   assert.equal((await db.products.findUniqueOrThrow({where:{id:p.id}})).stockQuantity,1000);assert.equal(await db.orders.count({where:{buyerId:buyer.id}}),0)
   console.log('PASS two application processes; once-only cart add, original merged/rejected quotes after repack, mismatch/no-write recovery, original digits, no stock/order mutation',parallel.map(r=>r.s))
  }
 }finally{for(const child of processes)if(child.exitCode===null){const done=once(child,'exit');child.kill();await done.catch(()=>{})}await db.$disconnect()}
}
