// Real Next handlers + isolated SQLite. Only the synthetic in-process broadcast sink is reachable.
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
const dir=mkdtempSync('/tmp/zylod-private-inquiry-'),serve=process.argv.includes('--serve')
process.env.DATABASE_URL='file:'+dir+'/fixture.sqlite'
const sink=Bun.serve({hostname:'127.0.0.1',port:0,fetch:()=>new Response(null,{status:204})})
process.env.DELIVERY_SOCKET_URL=sink.url.origin
execFileSync('node',['node_modules/prisma/build/index.js','db','push','--skip-generate'],{env:process.env,stdio:'pipe'})
const [{db},{createSession},{NextRequest},entries,receipt,reviewWindow,reviewWrite]=await Promise.all([import('../../src/lib/db'),import('../../src/lib/auth'),import('next/server'),import('../../src/app/api/queries/route'),import('../../src/app/api/queries/receipt/route'),import('../../src/app/api/suppliers/[id]/review-window/route'),import('../../src/app/api/suppliers/[id]/reviews/route')])
const server=Bun.serve({hostname:'127.0.0.1',port:serve?Number(process.env.QA_PORT??3452):0,fetch(req){const r=new NextRequest(req),p=r.nextUrl.pathname
 if(p.endsWith('/review-window'))return reviewWindow.GET(r,{params:Promise.resolve({id:p.split('/')[3]})})
 if(p.endsWith('/reviews')&&r.method==='POST')return reviewWrite.POST(r,{params:Promise.resolve({id:p.split('/')[3]})})
 if(p==='/api/queries/receipt'&&r.method==='GET')return receipt.GET(r)
 if(p==='/api/queries')return r.method==='POST'?entries.POST(r):entries.GET(r)
 return new Response(null,{status:404})}})
try{
 const tokens:Record<string,string>={}
 for(const [i,userType] of [['owner','buyer'],['other','buyer'],['shop-a','supplier'],['shop-b','supplier']]){await db.users.create({data:{id:i,userType,authProvider:'email'}});tokens[i]=await createSession(i)}
 for(const [id,userId] of [['store-exact','shop-a'],['shop-a','shop-b']])await db.supplierProfiles.create({data:{id,userId,companyName:'পরীক্ষা '+id,verificationStatus:'approved',nidNumber:'fixture',nidFrontImageUrl:'fixture',nidBackImageUrl:'fixture',tradeLicenseNumber:'fixture',tradeLicenseImageUrl:'fixture',tinNumber:'fixture',bankAccountName:'fixture',bankAccountNumber:'fixture',bankName:'fixture',branch:'fixture'}})
 const key='private-seller-inquiry-original',body={supplierId:'store-exact',subject:'A private sample question',message:'This is synthetic inquiry text, not a real inquiry.',queryType:'pre_order'}
 const call=async(path:string,actor:string,requestKey:string,b?:object)=>{const resp=await fetch(new URL(path,server.url),{method:b?'POST':'GET',headers:{...(actor?{Authorization:'Bearer '+tokens[actor]}:{}),'Idempotency-Key':requestKey,...(b?{'Content-Type':'application/json'}:{})},...(b?{body:JSON.stringify(b)}:{})});return{s:resp.status,j:await resp.json(),cache:resp.headers.get('Cache-Control')}}
 const read=(seller='store-exact',actor='owner',k=key)=>call('/api/queries/receipt?supplierId='+seller,actor,k)
 assert.equal((await read()).s,404);assert.equal((await read('store-exact','')).s,401);assert.equal((await read('store-exact','shop-a')).s,403)
 assert.equal((await read('','owner')).s,400);assert.equal((await read('store-exact','owner','bad')).s,400);assert.equal((await read('store-exact&supplierId=shop-a')).s,400)
 assert.equal(await db.sellerCustomerQueries.count(),0);assert.equal(await db.notifications.count(),0)
 const written=await call('/api/queries','owner',key,body);assert.equal(written.s,201,JSON.stringify(written.j))
 const row=await db.sellerCustomerQueries.findUniqueOrThrow({where:{id:written.j.data.id}})
 const expected={ownerId:'owner',supplierProfileId:'store-exact',inquiryId:row.id,filedAt:row.createdAt.toISOString(),source:'immutable_filing'}
 const original=await read();assert.deepEqual(original.j.data,expected);assert.match(original.cache??'',/private.*no-store/)
 assert.equal((await read('shop-a')).s,404);assert.equal((await read('store-exact','other')).s,404)
 assert.equal((await call('/api/queries','owner',key,body)).s,200)
 assert.equal((await call('/api/queries','owner',key,{...body,message:'Different private question'})).s,409)
 assert.equal(await db.notifications.count({where:{userId:'shop-a',relatedEntityId:row.id}}),1);assert.equal(await db.notifications.count({where:{userId:'shop-b'}}),0)
 const stamp=await db.auditLogs.findFirstOrThrow({where:{entityId:row.id,action:'private_inquiry_original_recorded'}})
 for(const secret of [body.subject,body.message,key])assert.equal(stamp.metadata!.includes(secret),false)
 await db.sellerCustomerQueries.update({where:{id:row.id},data:{status:'closed',replyMessage:'Synthetic reply',repliedAt:new Date()}})
 await db.supplierProfiles.update({where:{id:'store-exact'},data:{companyName:'Renamed synthetic company',verificationStatus:'rejected'}})
 assert.deepEqual((await read()).j.data,expected)
 const legacyKey='retained-legacy-inquiry-0123',legacy=await db.sellerCustomerQueries.create({data:{buyerId:'owner',supplierId:'shop-a',subject:'Synthetic earlier',message:'Older message',queryType:'complaint',requestKey:legacyKey}})
 assert.deepEqual((await read('shop-a','owner',legacyKey)).j.data,{ownerId:'owner',supplierProfileId:'shop-a',inquiryId:legacy.id,filedAt:legacy.createdAt.toISOString(),source:'retained_legacy_inquiry'})
 await db.supplierReviews.create({data:{supplierId:'store-exact',buyerId:'owner',rating:4,comment:'Synthetic store review'}})
 const viewReviews=()=>call('/api/suppliers/store-exact/review-window','','')
 assert.equal((await viewReviews()).j.data.total,1)
 await db.users.update({where:{id:'shop-a'},data:{accountStatus:'suspended'}})
 assert.equal((await viewReviews()).s,404);assert.equal((await call('/api/suppliers/store-exact/reviews','other','',{rating:4})).s,404)
 assert.equal((await call('/api/queries','owner','other-new-inquiry-000',body)).s,404);assert.deepEqual((await read()).j.data,expected)
 await db.users.update({where:{id:'shop-a'},data:{userType:'buyer',accountStatus:'active'}});assert.equal((await viewReviews()).s,404)
 await db.users.update({where:{id:'shop-a'},data:{userType:'supplier'}});assert.equal((await viewReviews()).j.data.total,1)
 await db.sellerCustomerQueries.delete({where:{id:row.id}});assert.deepEqual((await read()).j.data,expected)
 const replay=await call('/api/queries','owner',key,body);assert.equal(replay.s,409);assert.equal(replay.j.code,'inquiry_original_exists')
 assert.equal(await db.auditLogs.count({where:{action:'private_inquiry_original_recorded'}}),1);assert.equal(await db.notifications.count(),1)
 assert.equal(await db.orders.count(),0);assert.equal(await db.payments.count(),0)
 await db.supplierProfiles.update({where:{id:'store-exact'},data:{verificationStatus:'approved'}})
 writeFileSync(dir+'/actors.json',JSON.stringify(tokens),{mode:0o600});writeFileSync(dir+'/inquiry.json',JSON.stringify({key,original:expected,legacyKey,wrongSeller:'shop-a',activeSeller:'store-exact'}),{mode:0o600})
 console.log('PASS actual private inquiry, key-only read after closure, store rename and original row removal; exact seller profile vs account ID collision; separate buyer, guest, wrong role, missing/legacy and malformed receipts. One seller notice, no duplicate filing, no order/payment.');console.log('Disposable fixture:',dir,'base',server.url.origin)
 if(serve)await new Promise(()=>{})
}finally{server.stop(true);sink.stop(true);await db.$disconnect()}
