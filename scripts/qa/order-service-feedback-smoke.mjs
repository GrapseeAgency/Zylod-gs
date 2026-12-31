// Two loopback production instances share a FRESH disposable DB; never post a public review or production feedback.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {realpathSync} from 'node:fs'
const path=process.env.DATABASE_URL?.slice(5),origins=[process.env.QA_BASE,process.env.QA_SECOND_ORIGIN]
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!path||!/^\/tmp\/zylod-service-feedback-[\w-]+\.sqlite$/.test(path)||path!==realpathSync(path)||new Set(origins).size!==2||!origins.every(x=>/^http:\/\/127\.0\.0\.1:\d+$/.test(x)))throw Error('Only two separate local hosts and a new synthetic fixture allowed')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
const req=async(url,endpoint,token,method='GET',body=null,key=null)=>{
 const r=await fetch(url+endpoint,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(key?{'Idempotency-Key':key}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})})
 return {s:r.status,j:await r.json(),cache:r.headers.get('cache-control')}
}
try{
 assert.equal(await db.users.count(),0)
 const session={}
 for(const [id,role] of [['buyer','buyer'],['other','buyer'],['north-owner','supplier'],['south-owner','supplier'],['mod','admin']]){
  await db.users.create({data:{id,userType:role,authProvider:'email'}});session[id]=await createSession(id)
 }
 for(const id of ['north','south']){
  await db.supplierProfiles.create({data:{id,userId:id+'-owner',companyName:'Private 074 fixture '+id,...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'fixture']))}})
 }
 const order=await db.orders.create({data:{id:'fixture-order',buyerId:'buyer',orderNumber:'TEST-074-two-shipments',paymentStatus:'paid',totalAmount:240}})
 for(const [id,supplierId,status] of [['north-ready','north','delivered'],['south-not-ready','south','shipped']])await db.subOrders.create({data:{id,orderId:order.id,supplierId,status,subtotal:120}})
 const other=await db.orders.create({data:{id:'other-order',buyerId:'other',orderNumber:'TEST-074-other',totalAmount:0,paymentStatus:'unpaid'}})
 await db.subOrders.create({data:{id:'other-ready',orderId:other.id,supplierId:'north',status:'delivered',subtotal:0}})
 const api='/api/orders/'+order.id+'/service-feedback',params=id=>api+'?subOrderId='+id
 const inp={subOrderId:'north-ready',deliveryRating:4,supplierRating:5,productQualityRating:2,comment:'সিল ঠিক ছিল, ডেলিভারি দেরি হয়েছে।'}
 const key=randomUUID(),get=(sub,key,token=session.buyer)=>req(origins[0],params(sub),token,'GET',null,key)
 const fundState=async()=>JSON.stringify({orders:await db.orders.findMany(),pays:await db.payments.findMany(),wallets:await db.wallets.findMany(),ledger:await db.walletTransactions.findMany(),escrows:await db.escrowAccounts.findMany(),reviews:await db.reviews.findMany(),shelf:await db.supplierProfiles.findMany({orderBy:{id:'asc'},select:{id:true,ratingAvg:true,ratingCount:true}}),community:await db.feedbackSubmissions.findMany()})
 const original=await fundState()
 assert.equal((await get('north-ready',key)).s,404);assert.equal(await db.orderServiceFeedback.count(),0)
 assert.equal((await get('north-ready')).j.data.eligibility.canFile,true);assert.equal((await get('south-not-ready')).j.data.eligibility.canFile,false)
 assert.equal((await get('north-ready',null,session.other)).s,404);assert.equal((await get('north-ready',null,session['north-owner'])).s,403)
 const file=(host,input=inp,k=key)=>req(host,api,session.buyer,'POST',input,k)
 assert.equal((await file(origins[0],{...inp,deliveryRating:0})).s,422)
 assert.equal((await file(origins[0],{...inp,subOrderId:'south-not-ready'})).s,409)
 const results=await Promise.all(origins.map(host=>file(host)));assert.deepEqual(results.map(x=>x.s).sort(),[200,201],JSON.stringify(results))
 const receipt=results[0].j.data.receipt;assert.deepEqual(receipt,results[1].j.data.receipt)
 assert.equal(receipt.supplierId,'north');assert.equal(receipt.visibility,'private');assert.equal(receipt.publicProductReview,false);assert.equal(receipt.comment,inp.comment)
 assert(!('buyerId' in receipt||'requestKey' in receipt));assert.equal((await get('north-ready',key)).cache,'private, no-store')
 assert.equal((await file(origins[0],{...inp,comment:'changed'})).j.code,'SERVICE_FEEDBACK_INTENT_CHANGED')
 assert.equal((await file(origins[0],inp,randomUUID())).j.code,'SHIPMENT_FEEDBACK_ALREADY_FILED')
 const ops='/api/admin/order-service-feedback'
 assert.equal((await req(origins[0],ops,session.buyer)).s,403)
 const queue=await req(origins[0],ops,session.mod);assert.equal(queue.s,200);assert.deepEqual(queue.j.data.map(x=>x.id),[receipt.id])
 const done=await req(origins[0],ops+'/'+receipt.id,session.mod,'PATCH',{expectedStatus:'pending',decision:'reviewed'})
 assert.equal(done.s,200)
 const conflict=await req(origins[0],ops+'/'+receipt.id,session.mod,'PATCH',{expectedStatus:'pending',decision:'dismissed'})
 assert.equal(conflict.s,409)
 const again=await req(origins[0],ops+'/'+receipt.id,session.mod,'PATCH',{expectedStatus:'pending',decision:'reviewed'});assert.equal(again.s,200)
 assert.equal(await db.auditLogs.count({where:{action:'order_service_feedback_moderated'}}),1)
 await db.subOrders.update({where:{id:'north-ready'},data:{status:'returned'}})
 const recovered=await get('north-ready',key)
 assert.equal(recovered.s,200);assert.deepEqual(recovered.j.data.receipt,receipt);assert.equal(recovered.j.data.moderation.status,'reviewed')
 assert.deepEqual((await file(origins[1])).j.data.receipt,receipt)
 assert.equal((await get('south-not-ready',key)).s,404)
 assert.equal(await db.auditLogs.count({where:{action:'order_service_feedback_filed'}}),1)
 assert.equal(await db.orderServiceFeedback.count(),1);assert.equal(await fundState(),original)
 assert(!(await req(origins[0],'/api/support/feedback',null)).j.data.some(x=>x.description===inp.comment))
 console.log('PASS 074: simultaneous two-server same-key filing created one private shipment receipt and one audit; supplied ratings preserved, in-transit sibling/other buyer refused; read-only original after return and moderation, conflicting review decision refused, no public reviews, community entry, catalog ratings, order or finance changes.')
}finally{await db.$disconnect()}
