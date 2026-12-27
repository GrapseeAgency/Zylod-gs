// Ordinary combined own product-root/store review archive continuation; disposable loopback only.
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







 const p=await listing(seller,'older actual seller root',[],{unit:'box',moq:1,stockQuantity:20})
 const filler=await listing(seller,'separate synthetic review archive product',[],{unit:'box',moq:1,stockQuantity:20})
 const placed=await buyer('/api/orders/create-direct',{productId:p.id,quantity:1,shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true});assert.equal(placed.s,201)
 const payment=await buyer('/api/orders/'+placed.d.orderId+'/payment-submit',{method:'bank_transfer',transactionId:'QA-'+randomUUID(),amount:placed.d.totalAmount});assert.equal(payment.s,201)
 assert.equal((await admin('/api/admin/payments/'+payment.d.paymentId+'/verify',{action:'verify'})).s,200)
 for(const status of ['confirmed','packed','shipped','delivered'])assert.equal((await seller('/api/supplier/orders/'+placed.d.orderId,{status,...(status==='shipped'?{trackingNumber:'QA-'+randomUUID()}: {})},'PATCH')).s,200)
 const rootReview=await buyer('/api/reviews',{productId:p.id,rating:5,comment:'Actual older delivered product review'});assert.equal(rootReview.s,201)
 const store=await buyer('/api/suppliers/'+p.supplierId+'/reviews',{rating:4,comment:'Actual separate older store review'});assert.equal(store.s,201,JSON.stringify(store.j))
 const original=await db.reviews.findUniqueOrThrow({where:{id:rootReview.d.id}}),oldStore=await db.supplierReviews.findUniqueOrThrow({where:{id:store.d.id}})
 const sameDate=new Date(Math.max(original.createdAt.getTime(),oldStore.createdAt.getTime())+1),prefix='z-'+tag
 async function seed(start,count,at,storeCount=0){
  // Explicit distinct synthetic historical fixture roots. These are not
  // actual marketplace reviews or purchases; no external party is contacted.
  const users=[],profiles=[],roots=[],stores=[]
  for(let n=start;n<start+count;n++){
   const ref=prefix+'-'+String(n).padStart(4,'0'),uid=ref+'-buyer'
   users.push({id:uid,userType:'buyer',authProvider:'email',email:ref+'@example.invalid'})
   profiles.push({id:ref+'-profile',userId:uid,fullName:'Synthetic archive buyer '+n})
   roots.push({id:ref+'-product',productId:filler.id,buyerId:uid,rating:4,comment:'Synthetic historical product root '+n,createdAt:at})
   if(n-start<storeCount)stores.push({id:ref+'-store',supplierId:p.supplierId,buyerId:uid,rating:3,comment:'Synthetic earlier separate store rating '+n,createdAt:at})
  }
  await db.$transaction(async tx=>{await tx.users.createMany({data:users});await tx.buyerProfiles.createMany({data:profiles});await tx.reviews.createMany({data:roots});if(stores.length)await tx.supplierReviews.createMany({data:stores})})
 }
 await seed(0,55,sameDate,5)
 const reply=await seller('/api/products/'+p.id+'/reviews',{replyToId:rootReview.d.id,comment:'Actual ordinary supplier reply'});assert.equal(reply.s,201)
 const path='/api/supplier/reviews',all=await seller(path),second=await seller(path+'?limit=10&page=2'),storeFilter=await seller(path+'?kind=store&limit=10')
 const exact=await seller(path+'?productId='+encodeURIComponent(p.id)+'&reviewId='+encodeURIComponent(rootReview.d.id))
 assert.equal(all.s,200);assert.equal(second.s,200);assert.equal(storeFilter.s,200);assert.equal(exact.s,200)
 const keys=r=>r.d.reviews.map(row=>row.kind+':'+row.id)
 if(process.env.QA_EXPECT_OLD_SELLER_REVIEW_ARCHIVE==='1'){
  check('current corrected root-only default recent50/global distinct counts are accurate but actual older review is not in recent view, only exact reference reachable',all.d.reviews.length===50&&all.d.totalReviews===56&&all.d.storeTotalReviews===6&&!keys(all).includes('product:'+rootReview.d.id)&&!keys(all).includes('store:'+store.d.id)&&exact.d.reviews[0].id===rootReview.d.id)
  check('previous recent-only queue ignores ordinary requested page/limit/kind, returns same default50 and provides no continuation',second.d.reviews.length===50&&JSON.stringify(keys(second))===JSON.stringify(keys(all))&&storeFilter.d.reviews.some(r=>r.kind==='product')&&!all.j.pagination)
  console.log('BASELINE TALLY',checks.length,'passed')
 }else{
  const page=r=>r.j.pagination,good=(r,total,limit,count)=>r.s===200&&r.d.reviews.length===count&&page(r).total===total&&page(r).limit===limit&&page(r).totalPages===Math.ceil(total/limit)
  const global=(r,products=56,stores=6)=>r.d.totalReviews===products&&r.d.storeTotalReviews===stores&&r.d.averageRating===Math.round((5+4*(products-1))/products*10)/10&&r.d.storeAverageRating===Math.round((4+3*(stores-1))/stores*10)/10
  check('default recent50 remains, true separate global product/store aggregate counts and combined matching total enable continuation',good(all,62,50,50)&&global(all)&&all.d.listScope==='recent'&&all.d.displayedCount===50&&page(all).hasMore&&!keys(all).includes('product:'+reply.d.id))
  const oldPage=await seller(path+'?cursor='+encodeURIComponent(page(all).nextCursor))
  check('actual oldest product and distinct store reviews are reachable from default combined cursor without counting reply or repeating any root',good(oldPage,62,50,12)&&keys(oldPage).includes('product:'+rootReview.d.id)&&keys(oldPage).includes('store:'+store.d.id)&&keys(oldPage).every(key=>!keys(all).includes(key))&&!page(oldPage).hasMore)
  const products=await seller(path+'?kind=product&limit=10'),exactStore=await seller(path+'?kind=store&reviewId='+encodeURIComponent(store.d.id)),productOnly=await seller(path+'?productId='+encodeURIComponent(p.id))
  check('explicit product/store kind, actual older product root/store exact refs and product selection match before page; global aggregate counts remain separate',[products,storeFilter,exactStore,productOnly,exact].every(r=>global(r))&&good(products,56,10,10)&&products.d.reviews.every(r=>r.kind==='product')&&good(storeFilter,6,10,6)&&storeFilter.d.reviews.every(r=>r.kind==='store'&&r.productId===null&&r.replyCount===null)&&good(exactStore,1,50,1)&&exactStore.d.reviews[0].id===store.d.id&&good(productOnly,1,50,1)&&good(exact,1,50,1)&&exact.d.reviews[0].id===rootReview.d.id&&exact.d.reviews[0].replyCount===1)
  const start=await seller(path+'?limit=10'),cursorSecond=await seller(path+'?limit=10&cursor='+encodeURIComponent(page(start).nextCursor))
  check('same-time mixed product/store roots sort deterministically across numbered and cursor pages, with exact kind/id identities',good(start,62,10,10)&&good(second,62,10,10)&&good(cursorSecond,62,10,10)&&JSON.stringify(keys(second))===JSON.stringify(keys(cursorSecond))&&keys(start).every(k=>!keys(second).includes(k)))
  await seed(55,1,new Date(sameDate.getTime()+1),1)
  const next=await seller(path+'?limit=10&cursor='+encodeURIComponent(page(start).nextCursor)),fresh=await seller(path+'?limit=10')
  check('two later roots ahead of old anchor across both existing rails do not displace older continuation, actual full counts refresh',good(next,64,10,10)&&global(next,57,7)&&JSON.stringify(keys(next))===JSON.stringify(keys(second))&&fresh.d.reviews.slice(0,2).every(r=>r.id.startsWith(prefix+'-0055-')))
  let cursor=start,seen=new Set(keys(start))
  while(page(cursor).hasMore){cursor=await seller(path+'?limit=10&cursor='+encodeURIComponent(page(cursor).nextCursor));assert.equal(cursor.s,200);for(const key of keys(cursor)){assert(!seen.has(key));seen.add(key)}}
  check('full old combined history continuation reaches every original product root and store review exactly once while excluding later inserted roots and replies',seen.size===62&&seen.has('product:'+rootReview.d.id)&&seen.has('store:'+store.d.id)&&![...seen].some(k=>k.includes(prefix+'-0055-'))&&!seen.has('product:'+reply.d.id))
  const noMatch=await seller(path+'?productId='+encodeURIComponent(p.id)+'&kind=store'),wrongFilter=await seller(path+'?kind=product&limit=10&cursor='+encodeURIComponent(page(start).nextCursor))
  check('ordinary empty incompatible selection returns truthful zero, and changing selection starts a new cursor',good(noMatch,0,50,0)&&global(noMatch,57,7)&&!page(noMatch).hasMore&&page(noMatch).nextCursor===null&&wrongFilter.s===400)
  const snapshot=async()=>JSON.stringify({productReviews:await db.reviews.findMany({where:{product:{supplierId:p.supplierId}},orderBy:{id:'asc'}}),storeReviews:await db.supplierReviews.findMany({where:{supplierId:p.supplierId},orderBy:{id:'asc'}}),payments:await db.payments.count(),refunds:await db.refunds.count()})
  const before=await snapshot();await seller(path+'?kind=store');await seller(path+'?productId='+encodeURIComponent(p.id)+'&reviewId='+encodeURIComponent(rootReview.d.id))
  check('combined archive reads keep actual distinct stored historical product/store review content, seller reply and monetary facts unchanged',await snapshot()===before&&await db.refunds.count()===0)
  console.log('TALLY',checks.length,'passed')
  console.log('FIXTURE_PRODUCT',p.id,'ROOT',rootReview.d.id,'STORE',store.d.id,'SUPPLIER',p.supplierId)
 }
}catch(error){console.error('SELLER REVIEW ARCHIVE STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
