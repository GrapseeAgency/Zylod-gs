// Synthetic catalog and line statements only; all traffic is loopback.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync} from 'node:fs'
const seed=execFileSync('bun',['scripts/qa/buyer-saved-register-smoke.ts'],{encoding:'utf8'}),dir=seed.match(/^Disposable fixture: (\/tmp\/zylod-saved-register-[\w-]+)$/m)?.[1]
if(!dir)throw Error('No disposable listing fixture')
process.env.DATABASE_URL='file:'+dir+'/fixture.sqlite'
const actors=JSON.parse(readFileSync(dir+'/actors.json','utf8'))
const [{db},{createSession},{NextRequest},{supplierListingHttp},admin]=await Promise.all([import('../../src/lib/db'),import('../../src/lib/auth'),import('next/server'),import('../../src/lib/supplier-listing-http'),import('../../src/app/api/admin/products/route')])
const keep=process.argv.includes('--serve')
const server=Bun.serve({hostname:'127.0.0.1',port:keep?3450:0,fetch(req){
 const r=new NextRequest(req),p=r.nextUrl.pathname.split('/');if(p[2]==='admin')return admin.PATCH(r)
 const mode=p.at(-1)==='listings'?'register':p.at(-1) as 'file'|'review'|'receipt';return supplierListingHttp(r,mode)
}})
const net=globalThis.fetch
globalThis.fetch=((s:any,opts?:any)=>{const n=new URL(s instanceof Request?s.url:s.toString());if(n.origin!==server.url.origin)return Promise.reject(Error('External service disabled in fixture'));return net(s,opts)}) as typeof fetch
const api='/api/supplier/listings'
const call=async(path:string,who='merchant',body?:unknown,key?:string,method?:string)=>{const r=await fetch(new URL(path,server.url),{method:method??(body?'POST':'GET'),headers:{...who?{Authorization:'Bearer '+actors[who]}:{},...key?{'Idempotency-Key':key}:{},'Content-Type':'application/json'},...body===undefined?{}:{body:JSON.stringify(body)}});return {s:r.status,j:await r.json()}}
try {
 const supplier=await db.supplierProfiles.findUniqueOrThrow({where:{userId:'merchant'}}),cat=await db.categories.findFirstOrThrow()
 for(const [id,userType] of [['other-shop','supplier'],['staff135','admin']]){await db.users.create({data:{id,userType,authProvider:'email'}});actors[id]=await createSession(id)}
 const other=await db.supplierProfiles.create({data:{id:'shop2',userId:'other-shop',companyName:'Other synthetic shop',nidNumber:'',nidFrontImageUrl:'',nidBackImageUrl:'',tradeLicenseNumber:'',tradeLicenseImageUrl:'',tinNumber:'',bankAccountName:'',bankAccountNumber:'',bankName:'',branch:'',verificationStatus:'approved'}})
 assert.equal((await call(api,'')).s,401);assert.equal((await call(api,'owner')).s,403);assert.equal((await call(api)).s,403)
 await db.supplierProfiles.update({where:{id:supplier.id},data:{verificationStatus:'approved'}})
 const time=new Date('2026-06-13T12:00:00.000Z'),ids=Array.from({length:63},(_,i)=>'state-'+String(i).padStart(2,'0'))
 const item=(id:string,sid:string,i:number)=>({id,supplierId:sid,categoryId:cat.id,slug:id,name:'নমুনা ব্যাচ '+id,sku:'GROUPCODE-'+id,description:'Disposable wholesale inventory',unit:'pcs',bundleSize:12,moq:1.25,basePrice:23.25,currency:'BDT',stockQuantity:6.25,isApproved:i%5===2,isActive:i%7!==2,createdAt:time})
 await db.products.createMany({data:[...ids.map((id,i)=>item(id,supplier.id,i)),item('other-only',other.id,1)]})
 await db.productVariants.create({data:{productId:'state-01',variantName:'রং',variantValue:'নীল',sku:'BN_%_LEAF',stockQuantity:6.25}})
 const audit=(id:string,action:string,at:Date=time)=>({actorId:'staff135',action,entityType:'products',entityId:id,createdAt:at,metadata:'{}'})
 await db.auditLogs.createMany({data:[audit('state-01','product_created'),audit('state-00','product_created'),audit('state-03','product_reject'),audit('state-03','product_approve'),{...audit('state-04','product_reject'),metadata:JSON.stringify({before:{isApproved:true},after:{isApproved:false},reason:'Previous publication withdrawn'})},audit('state-05','product_reject')]})
 const tagged=await call(api+'?q='+encodeURIComponent('নমুনা ব্যাচ')+'&limit=7');assert.equal(tagged.j.data.total,63);assert(tagged.j.data.next)
 const pos=tagged.j.data.next;assert.equal((await call(api+'?q=wrong&after='+pos)).s,400);assert.equal((await call(api+'?q='+encodeURIComponent('নমুনা ব্যাচ')+'&after='+pos,'other-shop')).s,400)
 const idsSeen=tagged.j.data.rows.map((r:any)=>r.id),anchor=idsSeen.at(-1);await db.products.delete({where:{id:anchor}});let next=pos
 while(next){const response=await call(api+'?q='+encodeURIComponent('নমুনা ব্যাচ')+'&limit=7&after='+next);if(response.s===503){const {listingRegister}=await import('../../src/lib/supplier-listing-register');await listingRegister('merchant',new URLSearchParams({q:'নমুনা ব্যাচ',limit:'7',after:next}))}assert.equal(response.s,200,JSON.stringify(response.j));idsSeen.push(...response.j.data.rows.map((r:any)=>r.id));next=response.j.data.next}assert.equal(new Set(idsSeen).size,63)
 const option=(await call(api+'?q='+encodeURIComponent('_%_'))).j.data;assert.deepEqual(option.rows.map((r:any)=>r.id),['state-01']);assert.equal(option.rows[0].moderation,'submitted')
 assert.equal((await call(api+'?id=other-only')).s,404);assert((await call(api+'?state=conflicting')).j.data.rows.some((r:any)=>r.id==='state-03'));assert((await call(api+'?state=unrecorded')).j.data.total>0);assert.equal((await call(api+'?id=state-04')).j.data.rows[0].moderation,'withdrawn');assert.equal((await call(api+'?id=state-05')).j.data.rows[0].moderation,'decision_unclassified')
 const mod='/api/admin/products',old=(await call(api+'?id=state-01')).j.data.rows[0];assert.equal((await call(mod,'merchant',{productId:'state-01',action:'reject',reason:'Fixture issue'},undefined,'PATCH')).s,401)
 assert.equal((await call(mod,'staff135',{productId:'state-01',action:'reject'},undefined,'PATCH')).s,422)
 assert.equal((await call(mod,'staff135',{productId:'state-01',action:'reject',reason:'Fix the listing description',expectedUpdatedAt:old.updatedAt},undefined,'PATCH')).s,200)
 assert.equal((await call(mod,'staff135',{productId:'state-01',action:'reject',reason:'Repeated rejection'},undefined,'PATCH')).s,409);assert.equal((await call(api+'?id=state-01')).j.data.rows[0].moderation,'rejected');assert.equal((await call(api+'?id=state-01')).j.data.rows[0].latestStaffReason,'Fix the listing description')
 assert.deepEqual((await call(api+'?state=rejected&q='+encodeURIComponent('_%_'))).j.data.rows.map((r:any)=>r.id),['state-01'])
 const base=api+'/visibility',intent={productId:'state-01',targetActive:false},key='reviewed-visibility-local-135',review=()=>call(base+'/review','merchant',intent)
 const original=(await review()).j.data;assert.equal(original.current.moderation,'rejected');assert.equal((await call(base+'/receipt','merchant',undefined,key)).s,404)
 const o=await db.orders.create({data:{buyerId:'owner',orderNumber:'QA-135-STORED',totalAmount:24.5}}),sub=await db.subOrders.create({data:{orderId:o.id,supplierId:supplier.id,subtotal:24.5}}),line=await db.orderItems.create({data:{subOrderId:sub.id,productId:'state-01',quantity:1.25,unitPrice:19.6,totalPrice:24.5}})
 const before={...intent,reviewRevision:original.reviewRevision,confirmListingVisibility:true};assert.equal((await call(base+'/file','merchant',before,key)).j.code,'VISIBILITY_REVIEW_CHANGED');const live=(await review()).j.data;assert.equal(live.historicalOrderLines,1);const body={...before,reviewRevision:live.reviewRevision}
 const result=await Promise.all([call(base+'/file','merchant',body,key),call(base+'/file','merchant',body,key)]);assert.deepEqual(result.map(v=>v.s).sort(),[201,409]);const filed=result.find(v=>v.s===201)!.j.data;assert.equal(filed.recordedActive,false);assert.equal(filed.ordersCancelled,false)
 let show={...intent,targetActive:true};const newReview=(await call(base+'/review','merchant',show)).j.data;assert.equal(newReview.catalogFlagsAllowPublicAfter,false);assert.equal((await call(base+'/file','merchant',{...show,reviewRevision:newReview.reviewRevision,confirmListingVisibility:true},'fixture-show-rejected-135')).s,201)
 assert.deepEqual((await call(base+'/receipt','merchant',undefined,key)).j.data,filed);assert.equal((await call(base+'/receipt','other-shop',undefined,key)).s,404);assert.deepEqual(await db.orderItems.findUniqueOrThrow({where:{id:line.id}}),line);assert.equal(await db.payments.count(),0)
 writeFileSync(dir+'/actors.json',JSON.stringify(actors),{mode:0o600});writeFileSync(dir+'/listing-visibility.json',JSON.stringify({id:'state-01',other:'other-only',key}),{mode:0o600})
 console.log('PASS exact owned 63-row/tied-date register, cursor after removed anchor, literal SKU, unrecorded vs submitted vs staff-rejected vs conflict, reviewed hide/show and original after subsequent change; no approval granted, no order/stock change.');console.log('Disposable fixture: '+dir);if(keep){console.log('Listening '+server.url);await new Promise(()=>{})}
}finally{server.stop(true);await db.$disconnect()}
