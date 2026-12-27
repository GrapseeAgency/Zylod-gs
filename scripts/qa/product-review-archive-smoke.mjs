// Ordinary existing public product review archive over actual stored synthetic top-level ratings/media.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
const base=new URL(process.env.QA_BASE??'http://127.0.0.1:3147')
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||base.protocol!=='http:'||!['127.0.0.1','localhost'].includes(base.hostname)||base.pathname!=='/'||base.username||base.password||base.search||base.hash||!process.env.ADMIN_BOOTSTRAP_SECRET)throw Error('Fresh disposable fixture, explicit administrator provisioning and loopback API required')
const { PrismaClient }=await import('@prisma/client')
const { realpathSync,readFileSync }=await import('node:fs')
const { dirname,join,resolve,basename }=await import('node:path')
const file=(process.env.DATABASE_URL??'').slice(5)
const root=process.env.GITHUB_ACTIONS==='true' && process.env.RUNNER_TEMP?realpathSync(process.env.RUNNER_TEMP):'/tmp'
if(!file.startsWith(root+'/') || process.env.DATABASE_URL!=='file:'+realpathSync(file))throw Error('An isolated disposable SQLite database is required')
const db=new PrismaClient()
const pw='Local!Qa9-'+randomUUID(),tag=randomUUID(),checks=[]
function check(name,cond,detail=''){checks.push({name,ok:!!cond});console.log(`${cond?'PASS':'FAIL'} ${name} ${typeof detail==='string'?detail:JSON.stringify(detail)}`);assert(cond,name)}
function session(origin=base.origin){let token='';return async(path,body,method=body===undefined?'GET':'POST',extra={})=>{const r=await fetch(origin+path,{method,headers:{...extra,...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined||body instanceof FormData?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:body instanceof FormData||typeof body==='string'?body:JSON.stringify(body),signal:AbortSignal.timeout(95000)});const j=await r.json().catch(()=>({}));if(typeof j.token==='string')token=j.token;return {s:r.status,j,d:j.data??j}}}
const admin=session(),seller=session(),buyer=session(),otherBuyer=session(),guest=session()
async function register(role,ss,suffix){const email=role+'-'+suffix+'-'+tag+'@example.invalid';const r=await ss('/api/auth/register',{email,password:pw,authProvider:'email',userType:role,fullName:'Disposable '+suffix,businessName:'Disposable QA',...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})});assert.equal(r.s,201,JSON.stringify(r.j));assert.equal((await ss('/api/auth/login',{email,password:pw})).s,200)}
const getProduct=async id=>(await guest(`/api/products/${id}`)).d
try{
 for(const [r,ss,label] of [['admin',admin,'admin'],['supplier',seller,'seller'],['buyer',buyer,'buyer'],['buyer',otherBuyer,'other-buyer']])await register(r,ss,label)
 const category=await admin('/api/admin/categories',{name:'RFQ SKU fixture '+tag,isActive:true});assert.equal(category.s,201)
 const address=await buyer('/api/addresses',{label:'Local warehouse',addressLine1:'Disposable QA only',city:'Dhaka',district:'Dhaka',postalCode:'1200',country:'Bangladesh'});assert.equal(address.s,201)
 async function listing(ss,label,variants,extra={}){const r=await ss('/api/supplier/products',{name:'QA '+label+' '+tag,description:'Local synthetic catalog SKU',sku:'QA-'+label+'-'+tag,categoryId:category.d.id,unit:'box',moq:5,basePrice:100,stockQuantity:variants.length?variants.reduce((n,v)=>n+v.stockQuantity,0):20,priceTiers:[],images:[],videos:[],variants,...extra});assert.equal(r.s,201,JSON.stringify(r.j));const ap=await admin('/api/admin/products',{productId:r.d.id,action:'approve',reason:'Local QA'},'PATCH');assert.equal(ap.s,200,JSON.stringify(ap.j));return getProduct(r.d.id)}







 const uploadDir=process.env.UPLOAD_DIR
 assert(uploadDir&&resolve(uploadDir).startsWith(dirname(file)+'/')&&resolve(uploadDir)!==dirname(file),'Isolated review-media upload directory required')
 const p=await listing(seller,'actual product with older review media',[],{unit:'box',moq:1,stockQuantity:20})
 const placed=await buyer('/api/orders/create-direct',{productId:p.id,quantity:1,shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true});assert.equal(placed.s,201)
 const payment=await buyer('/api/orders/'+placed.d.orderId+'/payment-submit',{method:'bank_transfer',transactionId:'QA-'+randomUUID(),amount:placed.d.totalAmount});assert.equal(payment.s,201)
 assert.equal((await admin('/api/admin/payments/'+payment.d.paymentId+'/verify',{action:'verify'})).s,200)
 for(const status of ['confirmed','packed','shipped','delivered'])assert.equal((await seller('/api/supplier/orders/'+placed.d.orderId,{status,...(status==='shipped'?{trackingNumber:'QA-'+randomUUID()}: {})},'PATCH')).s,200)
 const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZBf8AAAAASUVORK5CYII=','base64')
 async function upload(ss){
  const form=new FormData();form.append('file',new Blob([bytes],{type:'image/png'}),'synthetic-local-review.png');form.append('productId',p.id)
  const r=await ss('/api/uploads/review-media',form);assert.equal(r.s,201,JSON.stringify(r.j))
  assert.deepEqual(readFileSync(join(uploadDir,basename(r.d.url))),bytes);return r.d.url
 }
 const imageA=await upload(buyer),imageB=await upload(otherBuyer)
 const older=await buyer('/api/reviews',{productId:p.id,rating:5,comment:'Actual delivered original media review',images:[imageA]})
 const other=await otherBuyer('/api/reviews',{productId:p.id,rating:3,comment:'Actual nonverified local media opinion',images:[imageB]})
 assert.equal(older.s,201);assert.equal(older.d.verifiedPurchase,true);assert.equal(other.s,201);assert.equal(other.d.verifiedPurchase,false)
 const reply=await buyer('/api/products/'+p.id+'/reviews',{replyToId:older.d.id,comment:'Actual follow-up with same recorded review media',images:[imageA]});assert.equal(reply.s,201)
 const sellerReply=await seller('/api/products/'+p.id+'/reviews',{replyToId:older.d.id,comment:'Actual local supplier response to original delivered review'});assert.equal(sellerReply.s,201)
 const prior=await db.reviews.findMany({where:{productId:p.id,replyToId:null}})
 const latest=new Date(Math.max(...prior.map(r=>r.createdAt.getTime()))+1),prefix='z-'+tag
 // Explicit distinct synthetic historical public-root cardinality rows.
 // They are not live reviews or actual user accounts/purchases. One old
 // stored verified marker and several malformed legacy media fields are
 // intentionally retained as evidence; never infer a new purchase or image.
 async function seed(start,count,at,forcedRating){
  const users=[],profiles=[],reviews=[]
  for(let n=start;n<start+count;n++){
   const ref=prefix+'-'+String(n).padStart(4,'0'),userId=ref+'-buyer'
   users.push({id:userId,userType:'buyer',authProvider:'email',email:ref+'@example.invalid'})
   profiles.push({id:ref+'-profile',userId,fullName:'Synthetic archive reviewer '+n,businessName:'Disposable archive'})
   reviews.push({id:ref+'-review',productId:p.id,buyerId:userId,rating:forcedRating??(n%5+1),comment:'Synthetic separate historical review '+n,images:null,verifiedPurchase:n===31,createdAt:at})
  }
  await db.$transaction(async tx=>{await tx.users.createMany({data:users});await tx.buyerProfiles.createMany({data:profiles});await tx.reviews.createMany({data:reviews})})
 }
 await seed(0,32,latest)
 const aggregate=await db.reviews.aggregate({where:{productId:p.id,replyToId:null},_avg:{rating:true},_count:{id:true}})
 await db.products.update({where:{id:p.id},data:{ratingAvg:Math.round((aggregate._avg.rating??0)*10)/10,reviewCount:aggregate._count.id}})
 const path='/api/products/'+p.id+'/reviews'
 const previewBefore=await guest('/api/products/'+p.id)
 assert.equal(previewBefore.s,200,JSON.stringify(previewBefore.j))
 const preview=previewBefore.d
 // Explicit historical malformed media records (not new input) reproduce
 // ordinary read projection inconsistency without altering any actual
 // uploaded reference or genuine purchased/verified review.
 const malformed=['not json','{"url":"legacy"}','[]','[null,123,""]']
 for(let n=0;n<malformed.length;n++)await db.reviews.update({where:{id:prefix+'-'+String(n).padStart(4,'0')+'-review'},data:{images:malformed[n]}})
 const previewMalformed=await guest('/api/products/'+p.id)
 const all=await guest(path),combined=await guest(path+'?verified=true&withMedia=true&rating=5&limit=10'),allArchive=await guest(path+'?limit=100'),genericArchive=await guest('/api/reviews?productId='+encodeURIComponent(p.id))
 assert.equal(all.s,200);assert.equal(combined.s,200);assert.equal(allArchive.s,200)
 const ids=r=>r.d.reviews.map(row=>row.id)
 if(process.env.QA_EXPECT_OLD_REVIEW_ARCHIVE==='1'){
  check('existing product preview has only newest 10, so actual older verified/media reviews disappear from preview-only filtering',preview.reviews.length===10&&!preview.reviews.some(r=>r.id===older.d.id)&&!preview.reviews.some(r=>r.id===other.d.id)&&all.d.summary.totalReviews===34)
  check('previous dedicated archive ignores verified and media filters despite actually stored matching older review, and has no keyset continuation',combined.j.pagination.total>1&&combined.d.reviews.some(r=>r.id!==older.d.id)&&!Object.hasOwn(combined.j.pagination,'nextCursor'))
  check('prior actual historical malformed media field makes PDP and generic review read fail500 and dedicated archive can emit nonarray data',previewMalformed.s===500&&genericArchive.s===500&&!Array.isArray(allArchive.d.reviews.find(r=>r.id===prefix+'-0001-review').images))
  console.log('BASELINE TALLY',checks.length,'passed')
 }else{
  const page=r=>r.j.pagination,good=(r,total,limit,count)=>r.s===200&&r.d.reviews.length===count&&page(r).total===total&&page(r).limit===limit&&page(r).totalPages===Math.ceil(total/limit)
  check('existing default root review page, newest10 preview and actual all-root summary preserved with full archive continuation',good(all,34,10,10)&&all.d.summary.totalReviews===34&&all.d.summary.ratingDistribution.reduce((n,x)=>n+x.count,0)===34&&all.d.summary.avgRating===Math.round((aggregate._avg.rating??0)*10)/10&&preview.reviews.length===10&&!preview.reviews.some(r=>r.id===older.d.id)&&page(all).hasMore&&typeof page(all).nextCursor==='string')
  const verified=await guest(path+'?verified=true'),media=await guest(path+'?withMedia=true')
  check('server finds actual older verified review and existing historical stored verified marker before paging, does not infer marker from a different current order',good(verified,2,10,2)&&ids(verified).includes(older.d.id)&&ids(verified).includes(prefix+'-0031-review')&&verified.d.reviews.every(r=>r.verifiedPurchase)&&verified.d.summary.totalReviews===34)
  const ar=media.d.reviews.find(r=>r.id===older.d.id),br=media.d.reviews.find(r=>r.id===other.d.id)
  check('recorded media filter uses actual stored local uploaded references, excludes malformed/empty/nonstring history and nonrating replies, preserves actual verified/nonverified marker',good(media,2,10,2)&&ar?.images[0]===imageA&&ar.verifiedPurchase===true&&br?.images[0]===imageB&&br.verifiedPurchase===false&&media.d.summary.totalReviews===34)
  const only=combined.d.reviews[0]
  check('combined exact rating+verified+media filters find real older matching root with both actual nested buyer and seller replies, not a counted reply rating',good(combined,1,10,1)&&only.id===older.d.id&&only.rating===5&&only.verifiedPurchase&&only.replies.some(r=>r.id===reply.d.id)&&only.replies.some(r=>r.id===sellerReply.d.id)&&combined.d.summary.totalReviews===34)
  const firstMedia=await guest(path+'?withMedia=true&limit=1')
  const nextMedia=await guest(path+'?withMedia=true&limit=1&cursor='+encodeURIComponent(page(firstMedia).nextCursor))
  check('filtered older media continuation reaches both genuine roots exactly once',good(firstMedia,2,1,1)&&good(nextMedia,2,1,1)&&new Set([...ids(firstMedia),...ids(nextMedia)]).size===2&&[...ids(firstMedia),...ids(nextMedia)].includes(older.d.id)&&!page(nextMedia).hasMore&&page(nextMedia).nextCursor===null)
  const malformedIds=malformed.map((_,n)=>prefix+'-'+String(n).padStart(4,'0')+'-review')
  check('ordinary historical malformed media no longer fails PDP or generic archive, all public review projections return valid actual string arrays without rewriting stored history',previewMalformed.s===200&&genericArchive.s===200&&genericArchive.d.length===34&&allArchive.d.reviews.filter(r=>malformedIds.includes(r.id)).every(r=>Array.isArray(r.images)&&r.images.length===0)&&genericArchive.d.filter(r=>malformedIds.includes(r.id)).every(r=>Array.isArray(r.images)&&r.images.length===0)&&previewMalformed.d.reviews.every(r=>Array.isArray(r.images))&&(await db.reviews.findMany({where:{id:{in:malformedIds}},orderBy:{id:'asc'}})).map(r=>r.images).every((raw,n)=>raw===malformed[n]))
  const sorts=['newest','highest','lowest'],windows={}
  for(const sort of sorts){
   const u=path+'?sortBy='+sort+'&limit=5',start=await guest(u),numbered=await guest(u+'&page=2'),next=await guest(u+'&cursor='+encodeURIComponent(page(start).nextCursor))
   assert(good(start,34,5,5)&&good(next,34,5,5),sort);assert.deepEqual(ids(numbered),ids(next),sort);assert(ids(start).every(id=>!ids(next).includes(id)),sort)
   if(sort==='highest')assert(start.d.reviews.every((r,i)=>i===0||r.rating<=start.d.reviews[i-1].rating))
   if(sort==='lowest')assert(start.d.reviews.every((r,i)=>i===0||r.rating>=start.d.reviews[i-1].rating))
   windows[sort]={u,start,next}
  }
  check('existing newest/highest/lowest sorts use stable numbered and cursor tie order on actual same-time/rating roots',true)
  await seed(32,1,new Date(latest.getTime()+1),5)
  await seed(33,1,new Date(latest.getTime()+2),1)
  for(const sort of sorts){
   const w=windows[sort],next=await guest(w.u+'&cursor='+encodeURIComponent(page(w.start).nextCursor))
   assert(good(next,36,5,5),sort);assert.deepEqual(ids(next),ids(w.next),sort)
  }
  const fresh=await guest(path+'?limit=5'),freshHigh=await guest(path+'?sortBy=highest&limit=5'),freshLow=await guest(path+'?sortBy=lowest&limit=5')
  check('actual later inserted newer reviews ahead of each old sort anchor do not displace older continuation',fresh.d.reviews[0].id===prefix+'-0033-review'&&freshHigh.d.reviews[0].id===prefix+'-0032-review'&&freshLow.d.reviews[0].id===prefix+'-0033-review')
  let cursor=windows.newest.start,seen=new Set(ids(cursor))
  while(page(cursor).hasMore){cursor=await guest(windows.newest.u+'&cursor='+encodeURIComponent(page(cursor).nextCursor));assert.equal(cursor.s,200);for(const id of ids(cursor)){assert(!seen.has(id));seen.add(id)}}
  check('full continued oldest original history reaches all 34 original root rows exactly once, not later new rows before old anchor',seen.size===34&&seen.has(older.d.id)&&seen.has(other.d.id)&&!seen.has(prefix+'-0032-review')&&!seen.has(reply.d.id)&&!seen.has(sellerReply.d.id))
  const empty=await guest(path+'?withMedia=true&rating=1')
  const changed=await guest(path+'?verified=true&limit=1&cursor='+encodeURIComponent(page(firstMedia).nextCursor))
  check('ordinary empty filter stays zero and old cursor is not reused under a different selection',good(empty,0,10,0)&&empty.d.summary.totalReviews===36&&page(empty).nextCursor===null&&changed.s===400)
  const state=async()=>JSON.stringify({reviews:await db.reviews.findMany({where:{productId:p.id},orderBy:{id:'asc'}}),product:await db.products.findUniqueOrThrow({where:{id:p.id},select:{ratingAvg:true,reviewCount:true,inventoryRevision:true,stockQuantity:true}}),payments:await db.payments.count(),refunds:await db.refunds.count()})
  const before=await state();await guest(path+'?verified=true&withMedia=true');await guest('/api/products/'+p.id);await guest('/api/reviews?productId='+encodeURIComponent(p.id))
  check('public archive and malformed-reference projection are read-only, historical markers/content/media and actual uploaded bytes remain unchanged',await state()===before&&await db.refunds.count()===0&&readFileSync(join(uploadDir,basename(imageA))).equals(bytes)&&readFileSync(join(uploadDir,basename(imageB))).equals(bytes))
  console.log('TALLY',checks.length,'passed')
  console.log('FIXTURE_PRODUCT',p.id,'UPLOADED',imageA,imageB)
 }
}catch(error){console.error('PRODUCT REVIEW ARCHIVE STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
