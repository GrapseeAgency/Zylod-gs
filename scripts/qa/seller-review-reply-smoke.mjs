// Ordinary actual seller product review replies and own seller review root queue; no live reviews.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
const base=new URL(process.env.QA_BASE??'http://127.0.0.1:3147')
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||base.protocol!=='http:'||!['127.0.0.1','localhost'].includes(base.hostname)||base.pathname!=='/'||base.username||base.password||base.search||base.hash||!process.env.ADMIN_BOOTSTRAP_SECRET)throw Error('Fresh disposable fixture, explicit administrator provisioning and loopback API required')
const { PrismaClient }=await import('@prisma/client')
const { realpathSync }=await import('node:fs')
const file=(process.env.DATABASE_URL??'').slice(5)
const root=process.env.GITHUB_ACTIONS==='true' && process.env.RUNNER_TEMP?realpathSync(process.env.RUNNER_TEMP):'/tmp'
if(!file.startsWith(root+'/') || process.env.DATABASE_URL!=='file:'+realpathSync(file))throw Error('An isolated disposable SQLite database is required')
const db=new PrismaClient()
const pw='Local!Qa9-'+randomUUID(),tag=randomUUID(),checks=[]
function check(name,cond,detail=''){checks.push({name,ok:!!cond});console.log(`${cond?'PASS':'FAIL'} ${name} ${typeof detail==='string'?detail:JSON.stringify(detail)}`);assert(cond,name)}
function session(origin=base.origin){let token='';return async(path,body,method=body===undefined?'GET':'POST',extra={})=>{const r=await fetch(origin+path,{method,headers:{...extra,...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:typeof body==='string'?body:JSON.stringify(body),signal:AbortSignal.timeout(95000)});const j=await r.json().catch(()=>({}));if(typeof j.token==='string')token=j.token;return {s:r.status,j,d:j.data??j}}}
const admin=session(),seller=session(),secondSeller=session(),buyer=session(),guest=session()
async function register(role,ss,suffix){const email=role+'-'+suffix+'-'+tag+'@example.invalid';const r=await ss('/api/auth/register',{email,password:pw,authProvider:'email',userType:role,fullName:'Disposable '+suffix,businessName:'Disposable QA',...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})});assert.equal(r.s,201,JSON.stringify(r.j));assert.equal((await ss('/api/auth/login',{email,password:pw})).s,200)}
const getProduct=async id=>(await guest(`/api/products/${id}`)).d
try{
 for(const [r,ss,label] of [['admin',admin,'admin'],['supplier',seller,'seller'],['supplier',secondSeller,'other'],['buyer',buyer,'buyer']])await register(r,ss,label)
 const category=await admin('/api/admin/categories',{name:'RFQ SKU fixture '+tag,isActive:true});assert.equal(category.s,201)
 const address=await buyer('/api/addresses',{label:'Local warehouse',addressLine1:'Disposable QA only',city:'Dhaka',district:'Dhaka',postalCode:'1200',country:'Bangladesh'});assert.equal(address.s,201)
 async function listing(ss,label,variants,extra={}){const r=await ss('/api/supplier/products',{name:'QA '+label+' '+tag,description:'Local synthetic catalog SKU',sku:'QA-'+label+'-'+tag,categoryId:category.d.id,unit:'box',moq:5,basePrice:100,stockQuantity:variants.length?variants.reduce((n,v)=>n+v.stockQuantity,0):20,priceTiers:[],images:[],videos:[],variants,...extra});assert.equal(r.s,201,JSON.stringify(r.j));const ap=await admin('/api/admin/products',{productId:r.d.id,action:'approve',reason:'Local QA'},'PATCH');assert.equal(ap.s,200,JSON.stringify(ap.j));return getProduct(r.d.id)}







 const p=await listing(seller,'old actual product root review',[],{unit:'box',moq:1,stockQuantity:20})
 const filler=await listing(seller,'separate synthetic archive product',[],{unit:'box',moq:1,stockQuantity:20})
 const supplier=await db.supplierProfiles.findUniqueOrThrow({where:{id:p.supplierId}});assert(supplier.companyName)
 const sellerActor=await db.users.findUniqueOrThrow({where:{email:'supplier-seller-'+tag+'@example.invalid'}})
 const placed=await buyer('/api/orders/create-direct',{productId:p.id,quantity:1,shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true});assert.equal(placed.s,201)
 const payment=await buyer('/api/orders/'+placed.d.orderId+'/payment-submit',{method:'bank_transfer',transactionId:'QA-'+randomUUID(),amount:placed.d.totalAmount});assert.equal(payment.s,201)
 assert.equal((await admin('/api/admin/payments/'+payment.d.paymentId+'/verify',{action:'verify'})).s,200)
 for(const status of ['confirmed','packed','shipped','delivered'])assert.equal((await seller('/api/supplier/orders/'+placed.d.orderId,{status,...(status==='shipped'?{trackingNumber:'QA-'+randomUUID()}: {})},'PATCH')).s,200)
 const rootReview=await buyer('/api/reviews',{productId:p.id,rating:5,comment:'Actual local purchased product review'});assert.equal(rootReview.s,201);assert(rootReview.d.verifiedPurchase)
 const store=await buyer('/api/suppliers/'+supplier.id+'/reviews',{rating:4,comment:'Actual separate supplier store review'});assert.equal(store.s,201,JSON.stringify(store.j))
 const original=await db.reviews.findUniqueOrThrow({where:{id:rootReview.d.id}})
 if(process.env.QA_SELLER_REPLY_HISTORICAL_ONLY==='1'){
  const origin=new URL(process.env.QA_SELLER_REPLY_PREVIOUS_BASE??'')
  assert(origin.protocol==='http:'&&['127.0.0.1','localhost'].includes(origin.hostname)&&origin.origin!==base.origin&&!origin.username&&!origin.password&&!origin.search&&!origin.hash)
  const old=session(origin.origin);assert.equal((await old('/api/auth/login',{email:sellerActor.email,password:pw})).s,200)
  const path='/api/products/'+p.id+'/reviews',body={replyToId:rootReview.d.id,comment:'Actual earlier local supplier response'},earlier=await old(path,body)
  assert.equal(earlier.s,201,JSON.stringify(earlier.j));assert.equal(earlier.d.buyer.name,'Anonymous')
  const saved=await db.reviews.findUniqueOrThrow({where:{id:earlier.d.id}}),read=await guest(path),actual=read.d.reviews[0].replies.find(r=>r.id===saved.id)
  check('actual previous supplier-authored reply receives current real public company/role read projection without rewriting its prior row',actual.author.role==='supplier'&&actual.author.displayName===supplier.companyName&&actual.rating===0&&!actual.verifiedPurchase&&actual.comment===saved.comment&&JSON.stringify(await db.reviews.findUniqueOrThrow({where:{id:saved.id}}))===JSON.stringify(saved))
  const key=randomUUID(),fresh=await seller(path,body,'POST',{'Idempotency-Key':key}),replay=await seller(path,body,'POST',{'Idempotency-Key':key})
  check('new deliberate same text reply with explicit key is separate from unkeyed historical reply; only actual new recorded key replays',fresh.s===201&&fresh.d.id!==saved.id&&replay.s===200&&replay.j.replayed===true&&replay.d.id===fresh.d.id&&await db.reviews.count({where:{buyerId:sellerActor.id,replyToId:rootReview.d.id}})===2&&JSON.stringify(await db.reviews.findUniqueOrThrow({where:{id:saved.id}}))===JSON.stringify(saved))
  console.log('HISTORICAL TALLY',checks.length,'passed')
 }else{
 const prefix='z-'+tag,latest=new Date(original.createdAt.getTime()+1)
 // Explicit distinct synthetic historical cardinality records for another
 // actual listing of this seller; no external user, review or purchase.
 const users=[],profiles=[],roots=[]
 for(let n=0;n<55;n++){
  const ref=prefix+'-'+String(n).padStart(4,'0'),uid=ref+'-buyer'
  users.push({id:uid,userType:'buyer',authProvider:'email',email:ref+'@example.invalid'})
  profiles.push({id:ref+'-profile',userId:uid,fullName:'Synthetic archive buyer '+n})
  roots.push({id:ref+'-root',productId:filler.id,buyerId:uid,rating:4,comment:'Synthetic archived root '+n,createdAt:latest})
 }
 await db.$transaction(async tx=>{await tx.users.createMany({data:users});await tx.buyerProfiles.createMany({data:profiles});await tx.reviews.createMany({data:roots})})
 const productPath='/api/products/'+p.id+'/reviews'
 const replyBody={replyToId:rootReview.d.id,comment:'Actual intended supplier response'}
 const reply=(ss,body=replyBody,key)=>ss(productPath,body,'POST',key?{'Idempotency-Key':key}:{})
 const first=await reply(seller);assert.equal(first.s,201,JSON.stringify(first.j))
 const secondary=process.env.QA_SELLER_REPLY_SECONDARY_BASE
 let peer=seller
 if(secondary){
  const u=new URL(secondary);assert(u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname)&&u.origin!==base.origin&&!u.username&&!u.password&&!u.search&&!u.hash)
  peer=session(u.origin);assert.equal((await peer('/api/auth/login',{email:sellerActor.email,password:pw})).s,200)
 }
 const key=randomUUID(),same=await Promise.all([reply(seller,replyBody,key),reply(peer,replyBody,key)])
 const responses=await db.reviews.findMany({where:{replyToId:rootReview.d.id,buyerId:sellerActor.id},orderBy:{id:'asc'}})
 const queue=await seller('/api/supplier/reviews'),exact=await seller('/api/supplier/reviews?productId='+encodeURIComponent(p.id)+'&reviewId='+encodeURIComponent(rootReview.d.id))
 const publicRead=await guest(productPath),preview=await getProduct(p.id),root=publicRead.d.reviews.find(r=>r.id===rootReview.d.id)
 const headline=await db.reviews.aggregate({where:{product:{supplierId:supplier.id},replyToId:null},_avg:{rating:true},_count:{id:true}})
 assert.equal(queue.s,200);assert.equal(exact.s,200);assert.equal(publicRead.s,200);assert(root)
 if(process.env.QA_EXPECT_OLD_SELLER_REPLY==='1'){
  check('prior seller product review queue includes own nonrating replies among newest50 root review rows and headline count/average are truncated/inconsistent with actual root56',queue.d.reviews.some(r=>r.id===first.d.id&&r.rating===0)&&queue.d.totalReviews===50&&headline._count.id===56&&queue.d.averageRating!==Math.round((headline._avg.rating??0)*10)/10)
  check('prior exact older actual owned product/root review parameters are ignored while genuine original product review remains public',!exact.d.reviews.some(r=>r.id===rootReview.d.id)&&root.id===rootReview.d.id&&queue.d.storeTotalReviews===1)
  check('actual legitimate supplier reply is persisted as nonrating/nonverified but prior public dedicated/preview has no real supplier public identity',first.d.buyer.name==='Anonymous'&&root.replies.some(r=>r.id===first.d.id&&r.buyer.name==='Anonymous')&&preview.reviews.find(r=>r.id===rootReview.d.id).replies.some(r=>r.id===first.d.id&&r.buyer.buyerProfile===null)&&!first.d.author)
  check('previous two ordinary exact explicit-key reply attempts create duplicate replies because this route ignores key',same.every(r=>r.s===201)&&responses.length===3&&same[0].d.id!==same[1].d.id)
  console.log('BASELINE TALLY',checks.length,'passed')
 }else{
  const fresh=same.find(r=>r.s===201&&!r.j.replayed),replay=same.find(r=>r.s===200&&r.j.replayed)
  const actualHash=await db.auditLogs.findMany({where:{actorId:sellerActor.id,action:'product_review_reply_recorded',entityType:'reviews'}})
  check('existing seller queue retains recent50 but global own product root-only actual count/avg, no reply ratings counted and separate store count intact',queue.d.displayedCount===50&&queue.d.listScope==='recent'&&queue.d.reviews.length===50&&!queue.d.reviews.some(r=>responses.some(x=>x.id===r.id))&&queue.d.totalReviews===56&&queue.d.averageRating===Math.round((headline._avg.rating??0)*10)/10&&queue.d.storeTotalReviews===1&&queue.d.storeAverageRating===4)
  const exactRoot=exact.d.reviews[0],byProduct=await seller('/api/supplier/reviews?productId='+encodeURIComponent(p.id)),storeOnly=await seller('/api/supplier/reviews?reviewId='+encodeURIComponent(store.d.id))
  check('exact older actual owned product/root reference and product selection locate genuine review, global stats retained and actual store review remains a separate no-product-reply kind',exact.d.listScope==='exact'&&exact.d.displayedCount===1&&exactRoot.id===rootReview.d.id&&exactRoot.kind==='product'&&exactRoot.productId===p.id&&exactRoot.replyCount===2&&exact.d.totalReviews===56&&byProduct.d.listScope==='product_recent'&&byProduct.d.reviews.length===1&&byProduct.d.reviews[0].id===rootReview.d.id&&storeOnly.d.reviews.length===1&&storeOnly.d.reviews[0].kind==='store'&&storeOnly.d.reviews[0].productId===null&&storeOnly.d.reviews[0].replyCount===null)
  const publicIdentity=r=>r.author?.role==='supplier'&&r.author.displayName===supplier.companyName&&r.author.companyName===supplier.companyName&&!r.verifiedPurchase&&r.rating===0&&r.replyToId===rootReview.d.id
  check('actual ordinary supplier response has real stored public company/role in acknowledgment, public review and PDP preview, not fabricated buyer identity/rating',publicIdentity(first.d)&&root.replies.some(r=>r.id===first.d.id&&publicIdentity(r)&&r.sentiment===null)&&preview.reviews.find(r=>r.id===rootReview.d.id).replies.some(r=>r.id===first.d.id&&publicIdentity(r)&&r.buyer.buyerProfile===null)&&root.verifiedPurchase)
  check('two independent same explicit-key ordinary reply attempts yield actual201+200 replay same persisted response, one keyed reply audit rather than duplicate',fresh&&replay&&fresh.d.id===replay.d.id&&JSON.stringify(fresh.d)===JSON.stringify(replay.d)&&responses.length===2&&actualHash.length===1&&actualHash[0].entityId===fresh.d.id&&JSON.parse(actualHash[0].metadata).replyId===fresh.d.id,same.map(r=>[r.s,r.j.replayed]))
  const changed=await reply(peer,{...replyBody,comment:'Deliberately changed response'},key)
  check('same explicit key with differing response intent is honest409 referencing original actual reply, no new write',changed.s===409&&changed.j.existingReplyId===fresh.d.id&&await db.reviews.count({where:{replyToId:rootReview.d.id,buyerId:sellerActor.id}})===2)
  const deliberate=await reply(seller,replyBody),another=await reply(seller,replyBody,randomUUID())
  const finalRows=await db.reviews.findMany({where:{replyToId:rootReview.d.id,buyerId:sellerActor.id},orderBy:{id:'asc'}}),finalExact=await seller('/api/supplier/reviews?productId='+encodeURIComponent(p.id)+'&reviewId='+encodeURIComponent(rootReview.d.id)),finalProduct=await db.products.findUniqueOrThrow({where:{id:p.id}})
  check('deliberately new keyed and legacy unkeyed replies remain distinct real allowed responses; product ratings/verified purchase evidence and prior reply content unchanged',deliberate.s===201&&another.s===201&&new Set([first.d.id,fresh.d.id,deliberate.d.id,another.d.id]).size===4&&finalRows.length===4&&finalRows.every(r=>r.rating===0&&!r.verifiedPurchase&&r.comment===replyBody.comment)&&finalExact.d.reviews[0].replyCount===4&&finalExact.d.averageRating===queue.d.averageRating&&finalExact.d.totalReviews===56&&finalProduct.reviewCount===1&&finalProduct.ratingAvg===5&&JSON.stringify(await db.reviews.findUniqueOrThrow({where:{id:rootReview.d.id}}))===JSON.stringify(original))
  console.log('TALLY',checks.length,'passed')
 }
 }
}catch(error){console.error('SELLER REVIEW REPLY STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
