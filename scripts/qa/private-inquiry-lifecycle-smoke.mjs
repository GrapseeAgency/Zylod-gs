// Local private product-linked buyer inquiry and actual supplier response, not public product Q&A.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
const base=new URL(process.env.QA_BASE??'http://127.0.0.1:3147')
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||base.protocol!=='http:'||!['127.0.0.1','localhost'].includes(base.hostname)||base.pathname!=='/'||base.username||base.password||base.search||base.hash||!process.env.ADMIN_BOOTSTRAP_SECRET)throw Error('Fresh disposable fixture, explicit administrator provisioning and loopback API required')
if(!process.env.QA_QUERY_SECONDARY_BASE)throw Error('Two independent loopback application processes sharing this disposable fixture are required for the normal retry checks')
const { PrismaClient }=await import('@prisma/client')
const { realpathSync }=await import('node:fs')
const file=(process.env.DATABASE_URL??'').slice(5)
const root=process.env.GITHUB_ACTIONS==='true' && process.env.RUNNER_TEMP?realpathSync(process.env.RUNNER_TEMP):'/tmp'
if(!file.startsWith(root+'/') || process.env.DATABASE_URL!=='file:'+realpathSync(file))throw Error('An isolated disposable SQLite database is required')
const db=new PrismaClient()
const pw='Local!Qa9-'+randomUUID(),tag=randomUUID(),checks=[]
function check(name,cond,detail=''){checks.push({name,ok:!!cond});console.log(`${cond?'PASS':'FAIL'} ${name} ${typeof detail==='string'?detail:JSON.stringify(detail)}`);assert(cond,name)}
function session(origin=base.origin){let token='';return async(path,body,method=body===undefined?'GET':'POST',extra={})=>{const r=await fetch(origin+path,{method,headers:{...extra,...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(95000)});const j=await r.json().catch(()=>({}));if(typeof j.token==='string')token=j.token;return {s:r.status,j,d:j.data??j}}}
const admin=session(),seller=session(),buyer=session(),guest=session()
async function register(role,ss,suffix){const email=role+'-'+suffix+'-'+tag+'@example.invalid';const r=await ss('/api/auth/register',{email,password:pw,authProvider:'email',userType:role,fullName:'Disposable '+suffix,businessName:'Disposable QA',...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})});assert.equal(r.s,201,JSON.stringify(r.j));assert.equal((await ss('/api/auth/login',{email,password:pw})).s,200)}
const getProduct=async id=>(await guest(`/api/products/${id}`)).d
try{
 for(const [r,ss,label] of [['admin',admin,'admin'],['supplier',seller,'seller'],['buyer',buyer,'buyer']])await register(r,ss,label)
 const category=await admin('/api/admin/categories',{name:'RFQ SKU fixture '+tag,isActive:true});assert.equal(category.s,201)
 const address=await buyer('/api/addresses',{label:'Local warehouse',addressLine1:'Disposable QA only',city:'Dhaka',district:'Dhaka',postalCode:'1200',country:'Bangladesh'});assert.equal(address.s,201)
 async function listing(ss,label,variants,extra={}){const r=await ss('/api/supplier/products',{name:'QA '+label+' '+tag,description:'Local synthetic catalog SKU',sku:'QA-'+label+'-'+tag,categoryId:category.d.id,unit:'box',moq:5,basePrice:100,stockQuantity:variants.length?variants.reduce((n,v)=>n+v.stockQuantity,0):20,priceTiers:[],images:[],videos:[],variants,...extra});assert.equal(r.s,201,JSON.stringify(r.j));const ap=await admin('/api/admin/products',{productId:r.d.id,action:'approve',reason:'Local QA'},'PATCH');assert.equal(ap.s,200,JSON.stringify(ap.j));return getProduct(r.d.id)}



 const p=await listing(seller,'private inquiry 25 pack',[],{unit:'pcs',bundleSize:25,moq:5,stockQuantity:20})
 const intent={productId:p.id,queryType:'pre_order',subject:'Confirm original pack and lead time',message:'Please confirm 25 pieces per carton and the current production lead time.'}
 const key=randomUUID(),file=(body,k)=>buyer('/api/queries',body,'POST',k?{'Idempotency-Key':k}:{})
 const secondary=process.env.QA_QUERY_SECONDARY_BASE
 let buyerPeer=buyer,sellerPeer=seller
 if(secondary){
  const u=new URL(secondary);assert(u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname)&&u.pathname==='/'&&!u.username&&!u.password&&!u.search&&!u.hash&&u.origin!==base.origin)
  buyerPeer=session(u.origin);sellerPeer=session(u.origin)
  assert.equal((await buyerPeer('/api/auth/login',{email:'buyer-buyer-'+tag+'@example.invalid',password:pw})).s,200)
  assert.equal((await sellerPeer('/api/auth/login',{email:'supplier-seller-'+tag+'@example.invalid',password:pw})).s,200)
 }
 const firstPair=await Promise.all([file(intent,key),buyerPeer('/api/queries',intent,'POST',{'Idempotency-Key':key})])
 const created=firstPair.find(r=>r.s===201),replay=firstPair.find(r=>r.s===200)
 assert(created&&replay,JSON.stringify(firstPair))
 const id=created.d.id
 check('the same explicit filing retry key in independent requests records one genuine inquiry, one audit and seller notice',replay.d.id===id&&await db.sellerCustomerQueries.count({where:{requestKey:key}})===1&&await db.auditLogs.count({where:{entityId:id,action:'buyer_query_created'}})===1&&await db.notifications.count({where:{relatedEntityId:id}})===1,firstPair.map(r=>r.s))
 const different=await file({...intent,message:'A different commercial question under the same retry key.'},key)
 check('a retry key cannot silently change the actual filed question',different.s===409)
 const distinct=await file(intent),emptyKey=await buyerPeer('/api/queries',intent,'POST',{'Idempotency-Key':''})
 check('separately filed identical-text questions with absent or empty optional key are legitimate separate inquiries, not a policy-driven merge',distinct.s===201&&emptyKey.s===201&&new Set([distinct.d.id,emptyKey.d.id,id]).size===3)
 const storeOnly=await buyerPeer('/api/queries',{supplierId:p.supplierId,queryType:'custom_request',subject:'Discuss a general store service',message:'Please describe your normal sample preparation service.'})
 assert.equal(storeOnly.s,201,JSON.stringify(storeOnly.j))
 const reply=(body,ss=seller)=>ss('/api/supplier/queries/'+id,body,'PATCH')
 const read=async (id,replyPage=1)=>(await buyer('/api/queries?'+new URLSearchParams({queryId:id,replyPage:String(replyPage)}))).d.queries[0]
 const noText=await reply({status:'replied'})
 check('status cannot claim a reply without any actual answer; a store-only filing has no fabricated catalog item',noText.s===400&&(await read(id)).status==='open'&&(await read(id)).replyMessage===null&&(await read(storeOnly.d.id)).productEvidence==='store_only'&&(await read(storeOnly.d.id)).filedProduct===null)
 const before='The pack contains 25 pieces; current indicative lead time is 9 days.'
 const after='Revised indicative production time is 12 days; the original 25-piece pack remains.'
 assert.equal((await reply({replyMessage:before})).s,200)
 const original=await read(id)
 const repeat=await Promise.all([reply({replyMessage:before}),reply({replyMessage:before},sellerPeer)])
 const repeated=await read(id),replyNotices=await db.notifications.count({where:{relatedEntityId:id,title:'The seller replied to your question'}})
 check('re-sending the same answer is a no-op: preserves original time, one genuine history row, audit and buyer notice',repeat.every(r=>r.s===200)&&original.repliedAt===repeated.repliedAt&&repeated.replyHistoryCount===1&&repeated.replyHistory[0].replyMessage===before&&replyNotices===1&&await db.auditLogs.count({where:{entityId:id,action:'seller_query_updated'}})===1)
 assert.equal((await reply({replyMessage:after})).s,200)
 const revised=await read(id),supplier=await seller('/api/supplier/queries/'+id)
 check('distinct later answer preserves the earlier actually sent terms, exact timestamps and observed sequence for both parties',revised.replyMessage===after&&revised.replyHistoryCount===2&&revised.replyHistory[0].sequence===2&&revised.replyHistory[0].replyMessage===after&&revised.replyHistory[1].replyMessage===before&&revised.replyHistory[1].sentAt===original.repliedAt&&JSON.stringify(supplier.d.replyHistory)===JSON.stringify(revised.replyHistory)&&revised.replyHistoryCoverage==='recorded_since_filing')
 assert.equal((await reply({status:'resolved'})).s,200);assert.equal((await reply({status:'open'})).s,200)
 const reopened=await read(id)
 check('existing resolved/reopened status changes preserve actual response history without fabricating a new reply',reopened.status==='open'&&reopened.replyHistoryCount===2&&reopened.repliedAt===revised.repliedAt&&reopened.replyMessage===after)
 const cont=await db.products.findUniqueOrThrow({where:{id:p.id}})
 await db.products.update({where:{id:p.id},data:{name:'Changed catalog pack',bundleSize:50,isActive:false}})
 const drift=await read(id),sellerView=await seller('/api/supplier/queries/'+id),sellerList=await seller('/api/supplier/queries')
 const historicalReplay=await buyerPeer('/api/queries',intent,'POST',{'Idempotency-Key':key})
 check('later catalog rename, repack and unavailability do not rewrite original filed SKU/bundle context and exact retry remains retrievable',drift.product.name===cont.name&&drift.filedProduct.bundleSize===25&&drift.filedProduct.unit==='bundle'&&drift.filedProduct.baseUnit==='pcs'&&sellerView.d.productName===cont.name&&sellerList.d.find(q=>q.id===id)?.filedProduct.bundleSize===25&&historicalReplay.s===200&&historicalReplay.d.id===id)
 // A preceding login's saved response is the only available historical text.
 const raw=await db.sellerCustomerQueries.findUniqueOrThrow({where:{id}})
 const legacy=await db.sellerCustomerQueries.create({data:{buyerId:raw.buyerId,supplierId:raw.supplierId,productId:p.id,queryType:'pre_order',subject:'Older saved inquiry',message:'The earlier thread is not fully recorded.',status:'replied',replyMessage:'Actual earlier saved answer.',repliedAt:null}})
 const old=await read(legacy.id)
 check('an old surviving answer is visible but prior history/filing and reply time remain unknown',old.replyHistoryCoverage==='legacy_prior_history_unknown'&&old.filedProduct===null&&old.productEvidence==='legacy_live_unverified'&&old.replyHistory.length===1&&old.replyHistory[0].sentAt===null&&old.replyHistory[0].sequence===null)
 assert.equal((await seller('/api/supplier/queries/'+legacy.id,{replyMessage:'New actual response to the older inquiry.'},'PATCH')).s,200)
 const archivedOld=await read(legacy.id)
 check('first updated legacy reply preserves its actual surviving previous text without inventing a date',archivedOld.replyHistoryCount===2&&archivedOld.replyHistory[1].source==='legacy_saved_reply'&&archivedOld.replyHistory[1].replyMessage==='Actual earlier saved answer.'&&archivedOld.replyHistory[1].sentAt===null&&archivedOld.replyHistoryCoverage==='legacy_prior_history_unknown')
 for(let i=0;i<19;i++){const res=await reply({replyMessage:'Documented clarification '+i});assert.equal(res.s,200,JSON.stringify(res.j))}
 const window=await read(id),more=await read(id,2),supplierMore=await seller('/api/supplier/queries/'+id+'?replyPage=2')
 check('older actual replies remain retrievable after the 20-row display window by the same exact historical query id',window.replyHistoryCount===21&&window.replyHistory.length===20&&window.replyHistoryHasMore&&more.replyHistory.length===1&&!more.replyHistoryHasMore&&more.replyHistory[0].replyMessage===before&&supplierMore.d.replyHistory[0].replyMessage===before)
 const final=await db.products.findUniqueOrThrow({where:{id:p.id}})
 check('inquiry and revisions are not a negotiated order or inventory reservation: no order/payment, unchanged actual quantities/revision',final.stockQuantity===cont.stockQuantity&&final.inventoryRevision===cont.inventoryRevision&&await db.orders.count()===0&&await db.payments.count()===0)
 console.log('TALLY',checks.length,'passed',secondary?'with independent application processes':'(single app process)')
}catch(error){console.error('PRIVATE INQUIRY LIFECYCLE STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
