// Existing ordinary buyer order/product review evidence and repeat behavior; synthetic local reviews only.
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
const admin=session(),seller=session(),secondSeller=session(),buyer=session(),otherBuyer=session(),guest=session()
async function register(role,ss,suffix){const email=role+'-'+suffix+'-'+tag+'@example.invalid';const r=await ss('/api/auth/register',{email,password:pw,authProvider:'email',userType:role,fullName:'Disposable '+suffix,businessName:'Disposable QA',...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})});assert.equal(r.s,201,JSON.stringify(r.j));assert.equal((await ss('/api/auth/login',{email,password:pw})).s,200)}
const getProduct=async id=>(await guest(`/api/products/${id}`)).d
try{
 for(const [r,ss,label] of [['admin',admin,'admin'],['supplier',seller,'seller'],['supplier',secondSeller,'other'],['buyer',buyer,'buyer'],['buyer',otherBuyer,'other-buyer']])await register(r,ss,label)
 const category=await admin('/api/admin/categories',{name:'RFQ SKU fixture '+tag,isActive:true});assert.equal(category.s,201)
 const address=await buyer('/api/addresses',{label:'Local warehouse',addressLine1:'Disposable QA only',city:'Dhaka',district:'Dhaka',postalCode:'1200',country:'Bangladesh'});assert.equal(address.s,201)
 async function listing(ss,label,variants,extra={}){const r=await ss('/api/supplier/products',{name:'QA '+label+' '+tag,description:'Local synthetic catalog SKU',sku:'QA-'+label+'-'+tag,categoryId:category.d.id,unit:'box',moq:5,basePrice:100,stockQuantity:variants.length?variants.reduce((n,v)=>n+v.stockQuantity,0):20,priceTiers:[],images:[],videos:[],variants,...extra});assert.equal(r.s,201,JSON.stringify(r.j));const ap=await admin('/api/admin/products',{productId:r.d.id,action:'approve',reason:'Local QA'},'PATCH');assert.equal(ap.s,200,JSON.stringify(ap.j));return getProduct(r.d.id)}







 const a=await listing(seller,'actual received goods',[],{unit:'box',moq:1,stockQuantity:20})
 const b=await listing(secondSeller,'actual in-transit goods',[],{unit:'kg',moq:0.1,stockQuantity:20})
 const c=await listing(seller,'ordinary pending general review',[],{unit:'box',moq:1,stockQuantity:20})
 const d=await listing(seller,'ordinary pending product review',[],{unit:'box',moq:1,stockQuantity:20})
 const e=await listing(seller,'ordinary catalog opinion',[],{unit:'box',moq:1,stockQuantity:20})
 const f=await listing(seller,'ordinary concurrent catalog opinion',[],{unit:'box',moq:1,stockQuantity:20})
 const z=await listing(seller,'ordinary review plus reply',[],{unit:'box',moq:1,stockQuantity:20})
 const h=await listing(seller,'actual delivered separate catalog review',[],{unit:'box',moq:1,stockQuantity:20})
 const checkout={shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true}
 async function place(productIds,paid=false){
  const order=await buyer('/api/orders',{...checkout,items:productIds.map(productId=>({productId,quantity:1}))});assert.equal(order.s,201,JSON.stringify(order.j))
  if(paid){
   const pay=await buyer('/api/orders/'+order.d.orderId+'/payment-submit',{method:'bank_transfer',transactionId:'QA-'+randomUUID(),amount:order.d.totalAmount});assert.equal(pay.s,201)
   assert.equal((await admin('/api/admin/payments/'+pay.d.paymentId+'/verify',{action:'verify'})).s,200)
  }
  return order.d.orderId
 }
 async function through(ss,id,states){for(const status of states)assert.equal((await ss('/api/supplier/orders/'+id,{status,...(status==='shipped'?{trackingNumber:'QA-'+randomUUID()}: {})},'PATCH')).s,200)}
 const orderId=await place([a.id,b.id],true)
 await through(seller,orderId,['confirmed','packed','shipped','delivered'])
 await through(secondSeller,orderId,['confirmed','packed','shipped'])
 const pendingOrder=await place([c.id,d.id])
 const buyerUser=await db.users.findUniqueOrThrow({where:{email:'buyer-buyer-'+tag+'@example.invalid'}})
 const reviews=async ids=>db.reviews.findMany({where:{buyerId:buyerUser.id,productId:{in:ids},replyToId:null},orderBy:{productId:'asc'}})
 const audits=async()=>db.auditLogs.findMany({where:{entityType:'orders',entityId:orderId,action:'order_feedback'},orderBy:{createdAt:'asc'}})
 const intent={overallRating:4,productQuality:5,deliverySpeed:4,supplierCommunication:3,reviewTitle:'Synthetic actual received goods review',reviewText:'Ordinary local procurement experience',recommend:true}
 const feedback=(body=intent,ss=buyer)=>ss('/api/orders/'+orderId+'/feedback',body)
 const commercial=async()=>JSON.stringify({orders:await db.orders.findMany({orderBy:{id:'asc'},select:{id:true,totalAmount:true,paymentStatus:true,financialSnapshot:true}}),shipments:await db.subOrders.findMany({orderBy:{id:'asc'},select:{id:true,status:true,trackingNumber:true}}),stocks:await db.products.findMany({orderBy:{id:'asc'},select:{id:true,stockQuantity:true,soldCount:true,inventoryRevision:true}}),refunds:await db.refunds.count(),payments:await db.payments.findMany({orderBy:{id:'asc'}})})
 const beforeFeedback=await commercial()
 const explicit=process.env.QA_EXPECT_OLD_REVIEW_EVIDENCE==='1'?null:await feedback({...intent,productIds:[a.id,b.id]})
 const first=await feedback();assert.equal(first.s,200,JSON.stringify(first.j))
 const firstRows=await reviews([a.id,b.id]),repeated=await feedback()
 const feedbackAudits=await audits(),feedbackStateUnchanged=await commercial()===beforeFeedback
 const general=(id,rating=4,comment='Synthetic local catalog review',ss=buyer)=>ss('/api/reviews',{productId:id,rating,comment})
 const scoped=(id,rating=4,comment='Synthetic local catalog review',ss=buyer,extra={})=>ss('/api/products/'+id+'/reviews',{rating,comment,...extra})
 const pendingGeneric=await general(c.id),pendingScoped=await scoped(d.id),opinion=await general(e.id)
 assert.equal(pendingGeneric.s,201);assert.equal(pendingScoped.s,201);assert.equal(opinion.s,201)
 const secondary=process.env.QA_REVIEW_SECONDARY_BASE
 let peer=buyer
 if(secondary){
  const u=new URL(secondary);assert(u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname)&&u.origin!==base.origin&&!u.username&&!u.password&&!u.search&&!u.hash)
  peer=session(u.origin);assert.equal((await peer('/api/auth/login',{email:buyerUser.email,password:pw})).s,200)
 }
 const race=await Promise.all([general(f.id,4,'Synthetic same catalog review from normal two tabs',buyer),scoped(f.id,4,'Synthetic same catalog review from normal two tabs',peer)])
 const raceRows=await reviews([f.id])
 // A real existing top-level review and actual reply carry separate roles:
 // only the top-level review should count in the product rating aggregate.
 const firstZ=await scoped(z.id,5,'Synthetic first top-level opinion');assert.equal(firstZ.s,201,JSON.stringify(firstZ.j))
 const reply=await scoped(z.id,undefined,'Synthetic follow-up comment',buyer,{replyToId:firstZ.d.id});assert.equal(reply.s,201,JSON.stringify(reply.j))
 const lastZ=await general(z.id,3,'Synthetic second buyer opinion',otherBuyer);assert.equal(lastZ.s,201,JSON.stringify(lastZ.j))
 const zFacts=await db.products.findUniqueOrThrow({where:{id:z.id}})
 const zRows=await db.reviews.findMany({where:{productId:z.id}})
 if(process.env.QA_EXPECT_OLD_REVIEW_EVIDENCE==='1'){
  check('prior actual mixed partly delivered order feedback creates verified-purchase reviews for both received and still-shipped product lines',firstRows.length===2&&firstRows.every(r=>r.verifiedPurchase)&&firstRows.some(r=>r.productId===b.id)&&first.d.createdReviews.length===2)
  check('prior exact repeat creates another audit and fake feedback acknowledgement despite no new actual product review',repeated.s===200&&repeated.d.createdReviews.length===0&&repeated.d.id!==first.d.id&&feedbackAudits.length===2&&first.d.id.startsWith('FB-')&&repeated.d.id.startsWith('FB-'))
  check('prior ordinary generic review of actual still-pending product wrongly marks verified, while existing product-specific route correctly nonverified; generic non-purchase opinion allowed',pendingGeneric.d.verifiedPurchase===true&&pendingScoped.d.verifiedPurchase===false&&opinion.d.verifiedPurchase===false)
  console.log('OBSERVED PRIOR NORMAL TWO-TAB REVIEW',JSON.stringify({statuses:race.map(r=>r.s),rows:raceRows.length}))
  check('old ordinary generic aggregate counts a real nonrating reply as a review and changes average incorrectly despite two genuine top-level 5/3 reviews',zRows.filter(r=>r.replyToId===null).length===2&&zRows.filter(r=>r.replyToId!==null).length===1&&zFacts.reviewCount===3&&zFacts.ratingAvg===2.7)
  console.log('BASELINE TALLY',checks.length,'passed')
 }else{
  assert(explicit)
  check('explicit mixed received/in-transit selection refuses unreceived product instead of silently reviewing a different selection',explicit.s===422&&explicit.j.code==='ORDER_FEEDBACK_SELECTION'&&explicit.j.unavailableProductIds.includes(b.id)&&explicit.j.eligibleProductIds.includes(a.id))
  check('ordinary default mixed parent order records only real delivered product with verified evidence, preserves still-transit product for later',firstRows.length===1&&firstRows[0].productId===a.id&&firstRows[0].verifiedPurchase===true&&first.d.createdReviews.length===1&&first.d.createdReviews[0].id===firstRows[0].id&&first.d.eligibleProductIds.length===1&&first.d.unavailableProductIds.includes(b.id)&&first.d.feedbackRecordId===first.d.id&&feedbackAudits[0].id===first.d.id&&feedbackStateUnchanged)
  check('actual exact same intent retry returns the same persisted feedback receipt and no second audit or review',repeated.s===200&&repeated.j.replayed===true&&JSON.stringify(repeated.d)===JSON.stringify(first.d)&&feedbackAudits.length===1&&(await reviews([a.id,b.id])).length===1)
  check('ordinary pending general and product-specific catalog review evidence is consistently nonverified, and genuine nonpurchase opinion remains allowed',pendingGeneric.d.verifiedPurchase===false&&pendingScoped.d.verifiedPurchase===false&&opinion.d.verifiedPurchase===false)
  const raceWinner=race.find(r=>r.s===201),raceRefused=race.find(r=>r.s===409)
  check('ordinary two-tab generic/product route submission observes the same atomic one-review rule and actual existing review reference',raceWinner&&raceRefused&&raceRows.length===1&&raceRefused.j.existingReviewId===raceRows[0].id&&raceWinner.d.id===raceRows[0].id,race.map(r=>r.s))
  check('actual genuine 5/3 top-level opinions and nonrating reply yield correct top-level count2 and average4 without deleting commentary',zRows.filter(r=>r.replyToId===null).length===2&&zRows.filter(r=>r.replyToId!==null).length===1&&zFacts.reviewCount===2&&zFacts.ratingAvg===4)
  const none=await peer('/api/orders/'+pendingOrder+'/feedback',intent)
  check('actual wholly pending order has no delivered products for order feedback; existing nonverified catalog opinions are not altered',none.s===409&&none.j.code==='ORDER_FEEDBACK_NO_DELIVERED_PRODUCTS'&&none.j.eligibleProductIds.length===0&&none.j.unavailableProductIds.length===2)
  await through(secondSeller,orderId,['delivered'])
  const afterDelivery=await commercial(),next=await feedback()
  assert.equal(next.s,200,JSON.stringify(next.j))
  const actualBoth=await reviews([a.id,b.id])
  check('after actual second supplier delivery a later default feedback creates just newly eligible product, retains original existing review without rewriting it',next.d.createdReviews.length===1&&next.d.createdReviews[0].productId===b.id&&next.d.createdReviews[0].verifiedPurchase===true&&next.d.existingReviews.some(r=>r.id===firstRows[0].id)&&next.d.unavailableProductIds.length===0&&actualBoth.length===2&&actualBoth.every(r=>r.verifiedPurchase)&&JSON.stringify(actualBoth.find(r=>r.id===firstRows[0].id))===JSON.stringify(firstRows[0])&&next.d.id!==first.d.id&&(await audits()).length===2&&await commercial()===afterDelivery)
  const nextReplay=await feedback(intent,peer),different=await feedback({...intent,overallRating:2,reviewText:'Synthetic deliberately changed review'})
  check('exact later receipt replays persisted actual IDs; differing already-reviewed content is not falsely accepted or audited',nextReplay.s===200&&nextReplay.j.replayed===true&&JSON.stringify(nextReplay.d)===JSON.stringify(next.d)&&different.s===409&&different.j.code==='ORDER_FEEDBACK_ALREADY_REVIEWED'&&different.j.data.existingReviews.length===2&&(await audits()).length===2&&(await reviews([a.id,b.id])).length===2)
  const deliveredOrder=await place([h.id],true);await through(seller,deliveredOrder,['confirmed','packed','shipped','delivered'])
  const reviewedState=await commercial(),verifiedGeneric=await general(h.id,5,'Synthetic actual delivered catalog review')
  check('actual delivered product general review correctly verified, no order/stock/payment/refund writes and no retroactive changes to other reviews',verifiedGeneric.s===201&&verifiedGeneric.d.verifiedPurchase===true&&await commercial()===reviewedState&&await db.refunds.count()===0&&(await reviews([c.id,d.id,e.id])).every(r=>!r.verifiedPurchase))
  console.log('TALLY',checks.length,'passed')
 }
}catch(error){console.error('DELIVERED REVIEW EVIDENCE STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
