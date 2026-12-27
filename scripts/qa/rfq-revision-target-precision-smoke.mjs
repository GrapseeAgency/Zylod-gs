// Exact original non-binding buyer revision target price on actual quoted basket, disposable local only.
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
function session(origin=base.origin){let token='';return async(path,body,method=body===undefined?'GET':'POST')=>{const r=await fetch(origin+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:typeof body==='string'?body:JSON.stringify(body),signal:AbortSignal.timeout(95000)});const j=await r.json().catch(()=>({}));if(typeof j.token==='string')token=j.token;return {s:r.status,j,d:j.data??j}}}
const admin=session(),seller=session(),other=session(),buyer=session(),guest=session()
async function register(role,ss,suffix){const email=role+'-'+suffix+'-'+tag+'@example.invalid';const r=await ss('/api/auth/register',{email,password:pw,authProvider:'email',userType:role,fullName:'Disposable '+suffix,businessName:'Disposable QA',...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})});assert.equal(r.s,201,JSON.stringify(r.j));assert.equal((await ss('/api/auth/login',{email,password:pw})).s,200)}
const statuses=(...res)=>res.map(r=>r.s).sort((a,b)=>a-b).join(',')
const quote=(ss,id,body)=>ss(`/api/supplier/rfqs/${id}/quote`,body)
const accept=(id,q,revision=q.revision)=>buyer(`/api/rfq/${id}/quotes/${q.id}`,{action:'accept',expectedRevision:revision},'PATCH')
const detail=async id=>(await buyer(`/api/rfq/${id}`)).d
const createRfq=async body=>{const r=await buyer('/api/rfq',{title:'RFQ '+randomUUID(),description:'Disposable wholesale fixture',...body});assert.equal(r.s,201,JSON.stringify(r.j));return r.d}
const getProduct=async id=>(await guest(`/api/products/${id}`)).d
try{
 for(const [r,ss,label] of [['admin',admin,'admin'],['supplier',seller,'seller'],['supplier',other,'other'],['buyer',buyer,'buyer']])await register(r,ss,label)
 const category=await admin('/api/admin/categories',{name:'RFQ SKU fixture '+tag,isActive:true});assert.equal(category.s,201)
 const address=await buyer('/api/addresses',{label:'Local warehouse',addressLine1:'Disposable QA only',city:'Dhaka',district:'Dhaka',postalCode:'1200',country:'Bangladesh'});assert.equal(address.s,201)
 const convert=id=>buyer(`/api/rfq/${id}/convert-order`,{shippingAddressId:address.d.id,shippingAgreedSeparately:true})
 async function listing(ss,label,variants,extra={}){const r=await ss('/api/supplier/products',{name:'QA '+label+' '+tag,description:'Local synthetic catalog SKU',sku:'QA-'+label+'-'+tag,categoryId:category.d.id,unit:'box',moq:5,basePrice:100,stockQuantity:variants.length?variants.reduce((n,v)=>n+v.stockQuantity,0):20,priceTiers:[],images:[],videos:[],variants,...extra});assert.equal(r.s,201,JSON.stringify(r.j));const ap=await admin('/api/admin/products',{productId:r.d.id,action:'approve',reason:'Local QA'},'PATCH');assert.equal(ap.s,200,JSON.stringify(ap.j));return getProduct(r.d.id)}
 const p=await listing(seller,'actual revision target box',[],{unit:'box'}),pack=await listing(seller,'actual revision target bundle',[],{unit:'pcs',bundleSize:25})
 const basketLines=[{productId:p.id,quantity:2,unit:'box'},{productId:pack.id,quantity:2,unit:'bundle'}]
 async function quoted(){const request=await createRfq({basketLines});const prices=request.items.map(i=>({requestItemId:i.id,pricePerUnit:i.unit==='box'?10:20}));const proposal=await quote(seller,request.id,{lines:prices});assert.equal(proposal.s,201,JSON.stringify(proposal.j));return {request,q:proposal.d,packId:request.items.find(i=>i.unit==='bundle').id}}
 const {request,q,packId}=await quoted()
 const url=(req,offer)=>'/api/rfq/'+req.id+'/quotes/'+offer.id+'/revision-request'
 const raw=(offer,line,target,note='Actual non-binding buyer target.')=>'{"expectedRevision":'+offer.revision+',"note":'+JSON.stringify(note)+',"targets":[{"requestItemId":'+JSON.stringify(line)+',"targetPricePerUnit":'+target+'}]}'
 const snapshot=async()=>JSON.stringify({requests:await db.rfqRequests.findMany({orderBy:{id:'asc'}}),quotes:await db.rfqQuotes.findMany({orderBy:{id:'asc'}}),targets:await db.rfqQuoteRevisionRequests.findMany({orderBy:{id:'asc'}}),audit:await db.auditLogs.findMany({orderBy:{id:'asc'}}),notices:await db.notifications.findMany({orderBy:{id:'asc'}}),stock:await db.products.findMany({orderBy:{id:'asc'}}),orders:await db.orders.count(),payments:await db.payments.count(),escrow:await db.escrowAccounts.count()})
 const commerce=async()=>JSON.stringify({stock:await db.products.findMany({orderBy:{id:'asc'}}),orders:await db.orders.count(),payments:await db.payments.count(),escrow:await db.escrowAccounts.count()})
 const originalCommerce=await commerce()
 const before=await snapshot(),bad=await buyer(url(request,q),raw(q,packId,'12.34000000000000001'))
 if(process.env.QA_EXPECT_OLD_RFQ_REVISION_TARGET_PRECISION==='1'){
  check('prior actual non-binding revision target loses meaningful raw digits and records different target amount at real quoted revision, despite unchanged supplier price',bad.s===201&&bad.d.targets[0].targetPricePerUnit===12.34&&bad.d.targets[0].quotedPricePerUnit===20&&bad.d.targets[0].quantity===2&&bad.d.targets[0].bundleSize===25&&(await detail(request.id)).quotes[0].totalPrice===q.totalPrice)
  console.log('BASELINE TALLY',checks.length,'passed')
 }else{
  const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
  const ordinaryThird=await buyer(url(request,q),raw(q,packId,'12.345'))
  check('actual hidden meaningful raw and ordinary third-decimal revision targets reject before request/quote/notice/audit/stock/order/finance mutation',bad.s===400&&ordinaryThird.s===400&&await snapshot()===before)
  const valid=await buyer(url(request,q),raw(q,packId,'12.3400'))
  assert.equal(valid.s,201,JSON.stringify(valid.j))
  const actualSupplier=(await seller('/api/supplier/rfqs/'+request.id)).d.myQuote
  const quoteState=async()=>JSON.stringify({quote:await db.rfqQuotes.findUniqueOrThrow({where:{id:q.id}}),targets:await db.rfqQuoteRevisionRequests.findMany({where:{quoteId:q.id}}),audit:await db.auditLogs.findMany({orderBy:{id:'asc'}}),notices:await db.notifications.findMany({orderBy:{id:'asc'}}),commerce:await commerce()})
  const validState=await quoteState()
  const exactRetry=await buyer(url(request,q),raw(q,packId,'1234e-2'))
  check('actual exact trailing-zero target and equivalent exponent retry preserve same private non-binding target, exact requested quantity/unit/pack and unchanged original quote',valid.d.targets[0].targetPricePerUnit===12.34&&valid.d.targets[0].quotedPricePerUnit===20&&valid.d.targets[0].quantity===2&&valid.d.targets[0].bundleSize===25&&valid.d.quoteRevision===q.revision&&actualSupplier.revision===q.revision&&actualSupplier.totalPrice===q.totalPrice&&actualSupplier.revisionRequest.id===valid.d.id&&exactRetry.s===200&&exactRetry.d.id===valid.d.id&&await quoteState()===validState)
  const beforeHiddenAgain=await snapshot(),hiddenAgain=await buyer(url(request,q),raw(q,packId,'12.34000000000000001'))
  check('unsupported raw target after a real pending valid request is still 400, not mistaken for its exact retry; no new or changed state',hiddenAgain.s===400&&await snapshot()===beforeHiddenAgain)
  const declined=await seller(url(request,q),{action:'decline',expectedRevision:q.revision,note:'Actual local supplier keeps original quote.'},'PATCH')
  const reviewed=(await detail(request.id)).quotes[0],history=(await buyer(url(request,q))).d.history
  check('existing supplier decline and private historical target unchanged; buyer can review actual original price and target separately',declined.s===200&&declined.d.status==='declined'&&reviewed.status==='pending'&&reviewed.totalPrice===q.totalPrice&&reviewed.revision===q.revision&&history[0].targets[0].targetPricePerUnit===12.34)
  const accepted=await accept(request.id,q)
  check('actual buyer may still explicitly award original reviewed quote at unchanged price, no nonbinding target becomes acceptance or reservation',accepted.s===200&&(await detail(request.id)).quotes[0].status==='accepted'&&(await detail(request.id)).quotes[0].totalPrice===q.totalPrice&&await commerce()===originalCommerce)
  const noteOnlyOffer=await quoted()
  const noteOnly=await buyer(url(noteOnlyOffer.request,noteOnlyOffer.q),{expectedRevision:noteOnlyOffer.q.revision,note:'Actual existing note-only revision request.'})
  check('existing valid note-only non-binding request remains supported with no invented price targets',noteOnly.s===201&&Array.isArray(noteOnly.d.targets)&&noteOnly.d.targets.length===0)
  const previous=process.env.QA_RFQ_REVISION_TARGET_PREVIOUS_BASE
  if(previous){
   const u=new URL(previous);assert(u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname)&&u.pathname==='/'&&u.origin!==base.origin&&!u.username&&!u.password&&!u.search&&!u.hash)
   const oldBuyer=session(u.origin);assert.equal((await oldBuyer('/api/auth/login',{email:'buyer-buyer-'+tag+'@example.invalid',password:pw})).s,200)
   const earlier=await quoted(),old=await oldBuyer(url(earlier.request,earlier.q),raw(earlier.q,earlier.packId,'12.34000000000000001'))
   assert.equal(old.s,201,JSON.stringify(old.j))
   const historicBefore=await snapshot(),oldCurrent=await buyer(url(earlier.request,earlier.q))
   check('authentic earlier-handler recorded nonbinding target is visible as the actual persisted historical amount, no read reconstruction or rewrite',old.d.targets[0].targetPricePerUnit===12.34&&oldCurrent.d.history[0].targets[0].targetPricePerUnit===12.34&&equal(oldCurrent.d.history[0],old.d)&&await snapshot()===historicBefore)
  }
  check('no ordinary revision target, decline, history or award action changes inventory, orders, payments or escrow',await commerce()===originalCommerce)
  console.log('TALLY',checks.length,'passed',previous?'with authentic prior handler':'')
 }
}catch(error){console.error('RFQ REVISION TARGET PRECISION STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
