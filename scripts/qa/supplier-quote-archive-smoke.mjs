// Ordinary supplier archive of its own submitted RFQ offers; no conversion, settlement or live providers.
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
function session(){let token='';return async(path,body,method=body===undefined?'GET':'POST')=>{const r=await fetch(base.origin+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(95000)});const j=await r.json().catch(()=>({}));if(typeof j.token==='string')token=j.token;return {s:r.status,j,d:j.data??j}}}
const admin=session(),seller=session(),other=session(),buyer=session(),guest=session()
async function register(role,ss,suffix){const email=role+'-'+suffix+'-'+tag+'@example.invalid';const r=await ss('/api/auth/register',{email,password:pw,authProvider:'email',userType:role,fullName:'Disposable '+suffix,businessName:'Disposable QA',...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})});assert.equal(r.s,201,JSON.stringify(r.j));assert.equal((await ss('/api/auth/login',{email,password:pw})).s,200)}
const quote=(ss,id,body)=>ss(`/api/supplier/rfqs/${id}/quote`,body)
const accept=(id,q,revision=q.revision)=>buyer(`/api/rfq/${id}/quotes/${q.id}`,{action:'accept',expectedRevision:revision},'PATCH')
const createRfq=async body=>{const r=await buyer('/api/rfq',{title:'RFQ '+randomUUID(),description:'Disposable wholesale fixture',...body});assert.equal(r.s,201,JSON.stringify(r.j));return r.d}
const getProduct=async id=>(await guest(`/api/products/${id}`)).d
try{
 for(const [r,ss,label] of [['admin',admin,'admin'],['supplier',seller,'seller'],['supplier',other,'other'],['buyer',buyer,'buyer']])await register(r,ss,label)
 const category=await admin('/api/admin/categories',{name:'RFQ SKU fixture '+tag,isActive:true});assert.equal(category.s,201)
 async function listing(ss,label,variants,extra={}){const r=await ss('/api/supplier/products',{name:'QA '+label+' '+tag,description:'Local synthetic catalog SKU',sku:'QA-'+label+'-'+tag,categoryId:category.d.id,unit:'box',moq:5,basePrice:100,stockQuantity:variants.length?variants.reduce((n,v)=>n+v.stockQuantity,0):20,priceTiers:[],images:[],videos:[],variants,...extra});assert.equal(r.s,201,JSON.stringify(r.j));const ap=await admin('/api/admin/products',{productId:r.d.id,action:'approve',reason:'Local QA'},'PATCH');assert.equal(ap.s,200,JSON.stringify(ap.j));return getProduct(r.d.id)}

 const a=await listing(seller,'fulfill-box',[],{unit:'box'}),b=await listing(seller,'fulfill-set',[],{unit:'set'}),
  c=await listing(other,'other-box',[],{unit:'box'}),d=await listing(other,'other-set',[],{unit:'set'})

 const requirements=[{productName:'Archive box',specifications:'Box for a sourcing sample',quantity:1,unit:'box'},{productName:'Archive set',specifications:'Set of sample dividers',quantity:2,unit:'set'}]
 const request=title=>createRfq({title,sourcingLines:requirements})
 const bid=(ss,rfq,ps,price,expectedRevision)=>quote(ss,rfq.id,{...(expectedRevision===undefined?{}:{expectedRevision}),lines:rfq.items.map((it,i)=>({requestItemId:it.id,offeredProductId:ps[i].id,pricePerUnit:price}))})
 const won=await request('Won purchase reference'),lost=await request('Lost competitive RFQ'),declined=await request('Declined paper quote'),open=await request('Pending quote 100%_খাঁটি')
 const ownWon=await bid(seller,won,[a,b],90),peerWon=await bid(other,won,[c,d],110)
 assert.equal(ownWon.s,201);assert.equal(peerWon.s,201);assert.equal((await accept(won.id,ownWon.d)).s,200)
 const ownLost=await bid(seller,lost,[a,b],115),peerLost=await bid(other,lost,[c,d],98)
 assert.equal(ownLost.s,201);assert.equal(peerLost.s,201);assert.equal((await accept(lost.id,peerLost.d)).s,200)
 const individual=await bid(seller,declined,[a,b],145);assert.equal(individual.s,201)
 const refused=await buyer('/api/rfq/'+declined.id+'/quotes/'+individual.d.id,{action:'reject',expectedRevision:individual.d.revision},'PATCH');assert.equal(refused.s,200,JSON.stringify(refused.j))
 const pending=await bid(seller,open,[a,b],160),revised=await bid(seller,open,[a,b],144,pending.d.revision)
 assert.equal(pending.s,201);assert.equal(revised.s,201,JSON.stringify(revised.j))
 const historical=Array.from({length:32},(_,i)=>({id:'legacy-rfq-'+String(i).padStart(2,'0')+'-'+tag,buyerId:open.buyerId,title:i===0?'Old quote without a decision reason':'Older submitted carton '+i,description:'Old purchasing inquiry',status:'quoted',createdAt:new Date(Date.now()-86400000),updatedAt:new Date(Date.now()-86400000)}))
 const moment=new Date(Date.now()-86400000);for(const r of historical){r.createdAt=moment;r.updatedAt=moment}
 await db.rfqRequests.createMany({data:historical})
 const oldQuotes=historical.map((r,i)=>({id:'legacy-quote-'+String(i).padStart(2,'0')+'-'+tag,rfqId:r.id,supplierId:ownWon.d.supplierId,totalPrice:50+i,status:i===0?'rejected':'pending',createdAt:moment,revision:0,offerMode:'inquiry'}))
 await db.rfqQuotes.createMany({data:oldQuotes})
 const archive=(ss,params={})=>ss('/api/supplier/quotes?'+new URLSearchParams({limit:'30',...params}))
 const ask=await buyer('/api/rfq/'+open.id+'/quotes/'+revised.d.id+'/revision-request',{expectedRevision:revised.d.revision,targets:[{requestItemId:open.items[0].id,targetPricePerUnit:120}]})
 assert([200,201].includes(ask.s),JSON.stringify(ask.j))
 const first=await archive(seller);assert.equal(first.s,200,JSON.stringify(first.j))
 const meta=first.j.pagination,second=await archive(seller,{page:'2'})
 const expected=(await db.rfqQuotes.findMany({where:{supplierId:ownWon.d.supplierId},orderBy:[{createdAt:'desc'},{id:'desc'}],select:{id:true}})).map(r=>r.id)
 check('36 submitted quotes use their own first-submission order with stable tied IDs, true total and numbered pages',meta.total===36&&meta.hasMore&&first.d.length===30&&second.d.length===6&&JSON.stringify([...first.d,...second.d].map(r=>r.quoteId))===JSON.stringify(expected))
 const view=async(params)=>{const r=await archive(seller,params);assert.equal(r.s,200,JSON.stringify(r.j));return r}
 const byQuote=await view({q:revised.d.id}),row=byQuote.d[0],byRequest=await view({q:open.id}),byTitle=await view({q:'100%_খাঁটি'})
 check('exact own quote/RFQ references and literal Bengali/punctuation title locate the same revised sheet',byQuote.j.pagination.total===1&&row.quoteId===revised.d.id&&byRequest.d[0].quoteId===row.quoteId&&byTitle.j.pagination.total===1&&byTitle.d[0].rfqId===open.id)
 check('current own revision and basket total are real; the submitted-at field is the original submission, not a fabricated revision time',row.revision===revised.d.revision&&row.totalPrice===432&&row.pricePerUnit===null&&row.offerMode==='basket'&&row.firstSubmittedAt===pending.d.createdAt&&row.quoteStatus==='pending'&&row.revisionRequested===true&&row.decisionReason===null&&row.submissionWindow==='open')
 const accepted=await view({outcome:'accepted'}),rejected=await view({outcome:'rejected'}),pendingRows=await view({outcome:'pending'})
 check('quote disposition is independent of request status: accepted one, rejected three and pending 32',accepted.j.pagination.total===1&&accepted.d[0].quoteId===ownWon.d.id&&accepted.d[0].decisionReason==='accepted'&&accepted.d[0].requestStatus==='awarded'&&rejected.j.pagination.total===3&&pendingRows.j.pagination.total===32)
 const declinedRows=await view({outcome:'declined'}),notSelected=await view({outcome:'not_selected'})
 check('recorded individual decline and non-selection are separable, without naming the other offer',declinedRows.j.pagination.total===1&&declinedRows.d[0].quoteId===individual.d.id&&declinedRows.d[0].decisionReason==='declined'&&notSelected.j.pagination.total===1&&notSelected.d[0].quoteId===ownLost.d.id&&notSelected.d[0].decisionReason==='not_selected'&&!('quotes' in notSelected.d[0])&&!('supplierId' in notSelected.d[0]))
 const legacy=await view({q:oldQuotes[0].id})
 check('a historical rejection without its own decision notice remains rejected with unknown reason, not a guessed loss',legacy.d[0].quoteStatus==='rejected'&&legacy.d[0].decisionReason===null)
 const peer=await archive(other,{outcome:'all'})
 check('the second ordinary supplier sees its own distinct pair of accepted/not-selected sheets on the shared requests',peer.j.pagination.total===2&&peer.d.some(r=>r.quoteId===peerLost.d.id&&r.decisionReason==='accepted')&&peer.d.some(r=>r.quoteId===peerWon.d.id&&r.decisionReason==='not_selected'))
 const later=await request('New submitted sheet during pagination'),laterBid=await bid(seller,later,[a,b],81);assert.equal(laterBid.s,201)
 const more=await view({cursor:meta.nextCursor})
 check('a new quote during Load more does not repeat or skip any original archived row',more.j.pagination.total===37&&more.j.pagination.nextCursor===null&&JSON.stringify([...first.d,...more.d].map(r=>r.quoteId))===JSON.stringify(expected))
 check('changing outcome/filter resets continuation rather than showing a partial unrelated archive',(await archive(seller,{outcome:'pending',cursor:meta.nextCursor})).s===400)
 const opportunities=await seller('/api/supplier/rfqs?status=accepting'),op=opportunities.d.find(r=>r.id===open.id)
 check('the existing opportunities feed is still request-based and independent of archived awards',opportunities.s===200&&!!op&&!opportunities.d.some(r=>r.id===won.id))
 const snapshot=async()=>JSON.stringify([await db.rfqQuotes.count(),await db.rfqRequests.count(),await db.notifications.count(),await db.orders.count(),await db.payments.count(),await db.products.findMany({where:{id:{in:[a.id,b.id,c.id,d.id]}},orderBy:{id:'asc'},select:{stockQuantity:true,inventoryRevision:true}})])
 const before=await snapshot();await view({q:won.id});await view({outcome:'declined'});await view({page:'2'})
 check('archive reads create no quote/order/notice and change no stock or payment',await snapshot()===before&&await db.orders.count()===0&&await db.payments.count()===0)
 console.log('TALLY',checks.length,'passed')
}catch(error){console.error('SUPPLIER QUOTE ARCHIVE STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
