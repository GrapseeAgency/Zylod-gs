// Existing buyer resolution rating actual terminal-state and integer-star validation; disposable local only.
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







 const p=await listing(seller,'actual linked order support product',[],{unit:'box',moq:1,stockQuantity:20})
 const placed=await buyer('/api/orders/create-direct',{productId:p.id,quantity:1,shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true});assert.equal(placed.s,201)
 const commerce=async()=>JSON.stringify({orders:await db.orders.findMany({orderBy:{id:'asc'}}),payments:await db.payments.findMany({orderBy:{id:'asc'}}),refunds:await db.refunds.findMany({orderBy:{id:'asc'}}),stock:await db.products.findMany({orderBy:{id:'asc'},select:{id:true,stockQuantity:true,inventoryRevision:true}})})
 const originalCommerce=await commerce()
 const file=async(label)=>{
  const r=await buyer('/api/support/tickets',{category:'order_issue',subject:'Actual resolution rating QA '+label,description:'Disposable local buyer support resolution question.',priority:'medium',relatedOrderId:placed.d.orderId})
  assert.equal(r.s,201,JSON.stringify(r.j));return r.d.id
 }
 const open=await file('open'),resolved=await file('resolved'),closed=await file('closed')
 assert.equal((await admin('/api/support/tickets/'+resolved,{status:'resolved'},'PATCH')).s,200)
 assert.equal((await buyer('/api/support/tickets/'+closed,{status:'closed'},'PATCH')).s,200)
 const row=id=>db.supportTickets.findUniqueOrThrow({where:{id}})
 const rate=(id,body,ss=buyer)=>ss('/api/support/tickets/'+id+'/rate',body)
 const state=async()=>JSON.stringify({tickets:await db.supportTickets.findMany({orderBy:{id:'asc'}}),notices:await db.notifications.findMany({orderBy:{id:'asc'}}),audit:await db.auditLogs.findMany({orderBy:{id:'asc'}}),reviews:await db.reviews.count(),storeReviews:await db.supplierReviews.count(),commerce:await commerce()})
 const beforeInvalid=await state()
 const openAttempt=await rate(open,{rating:4,ratingComment:'Actual ordinary rating before resolution.'})
 const fraction=await rate(resolved,{rating:3.5,ratingComment:'Actual fractional stars.'})
 const hidden=await rate(closed,'{"rating":3.00000000000000001,"ratingComment":"Actual hidden fractional stars."}')
 const o=await row(open),r=await row(resolved),c=await row(closed)
 if(process.env.QA_EXPECT_OLD_SUPPORT_RATING==='1'){
  check('prior existing buyer resolution rating accepts an ordinary open ticket despite no resolution and stores a rating',openAttempt.s===200&&o.status==='open'&&o.rating===4)
  check('prior actual fractional star request returns 200 and Prisma Int truncates 3.5 to a different stored rating of 3',fraction.s===200&&r.rating===3,{status:fraction.s,stored:r.rating})
  check('prior meaningful raw fractional star token is silently converted to integer and recorded',hidden.s===200&&c.rating===3&&c.status==='closed')
  console.log('BASELINE TALLY',checks.length,'passed')
 }else{
  check('normal open support ticket rejects a resolution rating with actual current status and no mutation',openAttempt.s===409&&openAttempt.j.status==='open'&&o.rating===null)
  check('actual resolved ticket rejects ordinary fractional stars rather than a truncated integer, and hidden meaningful raw fractional token rejected on actual closed ticket',fraction.s===400&&hidden.s===400&&r.rating===null&&c.rating===null&&await state()===beforeInvalid)
  const first=await rate(resolved,{rating:1,ratingComment:'  Actual eligible initial satisfaction note.  '})
  const edited=await rate(resolved,{rating:5,ratingComment:'Actual eligible revised satisfaction note.'})
  check('actual eligible resolved ticket preserves integer endpoints and existing rating edit policy, actual note normalization unchanged',first.s===200&&first.d.rating===1&&first.d.ratingComment==='Actual eligible initial satisfaction note.'&&edited.s===200&&edited.d.rating===5&&edited.d.ratingComment==='Actual eligible revised satisfaction note.'&&(await row(resolved)).rating===5)
  const onClosed=await rate(closed,'{"rating":4.0000,"ratingComment":"Actual exact closed rating."}')
  check('existing closed terminal state and genuine whole-star raw trailing-zero amount remain accepted with actual rating/comment',onClosed.s===200&&onClosed.d.rating===4&&onClosed.d.status==='closed'&&onClosed.d.ratingComment==='Actual exact closed rating.')
  assert.equal((await admin('/api/support/tickets/'+resolved,{status:'open'},'PATCH')).s,200)
  const reopened=await row(resolved),beforeReopened=await state(),notEligible=await rate(resolved,{rating:2,ratingComment:'Not yet re-resolved'})
  check('genuine reopen makes a new resolution rating ineligible without erasing the historical actual rating or comment; no state write',notEligible.s===409&&notEligible.j.status==='open'&&reopened.rating===5&&reopened.ratingComment==='Actual eligible revised satisfaction note.'&&await state()===beforeReopened)
  assert.equal((await admin('/api/support/tickets/'+resolved,{status:'resolved'},'PATCH')).s,200)
  const reRate=await rate(resolved,'{"rating":3e0,"ratingComment":"Actual later eligible rating."}')
  check('existing eligible later re-resolution permits valid integer exponent rating edit, no invented one-rating restriction',reRate.s===200&&reRate.d.rating===3&&reRate.d.ratingComment==='Actual later eligible rating.')
  const previous=process.env.QA_SUPPORT_RATING_PREVIOUS_BASE
  if(previous){
   const u=new URL(previous);assert(u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname)&&u.pathname==='/'&&u.origin!==base.origin&&!u.username&&!u.password&&!u.search&&!u.hash)
   const oldBuyer=session(u.origin);assert.equal((await oldBuyer('/api/auth/login',{email:'buyer-buyer-'+tag+'@example.invalid',password:pw})).s,200)
   const legacyOpen=await file('authentic historical open'),legacyResolved=await file('authentic historical fractional')
   assert.equal((await admin('/api/support/tickets/'+legacyResolved,{status:'resolved'},'PATCH')).s,200)
   const oldOpen=await rate(legacyOpen,{rating:4,ratingComment:'Earlier actual open rating'},oldBuyer),oldFraction=await rate(legacyResolved,{rating:3.5,ratingComment:'Earlier actual fractional rating'},oldBuyer)
   assert.equal(oldOpen.s,200);assert.equal(oldFraction.s,200)
   const x=await row(legacyOpen),y=await row(legacyResolved),readState=await state(),viewX=await buyer('/api/support/tickets/'+legacyOpen),viewY=await buyer('/api/support/tickets/'+legacyResolved)
   check('actual prior-handler open/rounded rating records remain visible as originally stored; read does not rewrite invalid past evidence',x.rating===4&&x.status==='open'&&y.rating===3&&viewX.d.rating===4&&viewY.d.rating===3&&await state()===readState)
  }
  check('support resolution ratings remain private ticket fields only, not public product/store reviews, order payments, stock or external communications',await db.reviews.count()===0&&await db.supplierReviews.count()===0&&await db.supportTicketMessages.count()===0&&await db.sellerSupportMessages.count()===0&&await commerce()===originalCommerce)
  console.log('TALLY',checks.length,'passed',previous?'with authentic prior handler':'')
 }
}catch(error){console.error('SUPPORT RESOLUTION RATING STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
