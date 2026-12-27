// Existing supplier quote eligibility/discovery parity in an isolated fixture.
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
 const variants=[{variantName:'Finish',variantValue:'Natural',sku:'MAT-N',stockQuantity:15},{variantName:'Finish',variantValue:'White',sku:'MAT-W',stockQuantity:10}]
 const matA=await listing(seller,'A-woven-mats',variants,{unit:'set'}),bagA=await listing(seller,'A-raised-handles',[],{unit:'pcs',bundleSize:25})
 const matB=await listing(other,'B-flat-weave',variants,{unit:'set'}),bagB=await listing(other,'B-paper-handles',[],{unit:'pcs',bundleSize:25})
 // No third fixture listing is needed for history.
 const av=matA.variants.find(v=>v.variantValue==='Natural'),originalBv=matB.variants.find(v=>v.variantValue==='Natural'),bv=matB.variants.find(v=>v.variantValue==='White')
 const specs=[{productName:'Woven mat set',specifications:'Show the finish and dimensions of the actual model',quantity:3,unit:'set'},
  {productName:'Retail carry bags',specifications:'25 paper handled bags per purchasing bundle',quantity:2,unit:'bundle',baseUnit:'pcs',bundleSize:25}]
 const rfq=await createRfq({sourcingLines:specs,deadline:new Date(Date.now()+3600000).toISOString()})
 const set=rfq.items.find(i=>i.unit==='set').id,pack=rfq.items.find(i=>i.unit==='bundle').id
 const offer=(requestItemId,offeredProductId,pricePerUnit,offeredVariantId)=>({requestItemId,offeredProductId,pricePerUnit,...(offeredVariantId?{offeredVariantId}:{})})
 const A=[offer(set,matA.id,100,av.id),offer(pack,bagA.id,175)],B=[offer(set,matB.id,110,bv.id),offer(pack,bagB.id,165)]
 const inbox=async(ss,query='')=>ss('/api/supplier/rfqs'+(query?'?'+new URLSearchParams(query):''))
 const has=(res,id)=>res.d.some(x=>x.id===id)
 const initial=await inbox(other);assert.equal(initial.s,200);assert(has(initial,rfq.id))
 const qa=await quote(seller,rfq.id,{lines:A});assert.equal(qa.s,201)
 const afterFirst=await inbox(other)
 check('a sourcing basket remains discoverable to another supplier after first submission, with real stored quoted status',has(afterFirst,rfq.id)&&afterFirst.d.find(r=>r.id===rfq.id).status==='quoted'&&afterFirst.d.find(r=>r.id===rfq.id).submissionWindow==='open')
 const named=await inbox(other,{status:'accepting',q:rfq.title})
 check('named and default accepting-requests filters agree; explicit historical open/quoted filters retain literal statuses',has(named,rfq.id)&&!has(await inbox(other,{status:'open'}),rfq.id)&&has(await inbox(other,{status:'quoted'}),rfq.id))
 const qb=await quote(other,rfq.id,{lines:B});assert.equal(qb.s,201,JSON.stringify(qb.j));const myQ=(await inbox(other)).d.find(x=>x.id===rfq.id)
 check('second supplier can publish a real complete offer and keep a pending sheet visible for explicit revision',!!myQ&&(await other('/api/supplier/rfqs/'+rfq.id)).d.myQuote.id===qb.d.id)
 const reject=await buyer('/api/rfq/'+rfq.id+'/quotes/'+qb.d.id,{action:'reject',expectedRevision:qb.d.revision},'PATCH');assert.equal(reject.s,200)
 check('a supplier whose own sheet was decided no longer sees this as a submission opportunity; historical quoted view remains',!has(await inbox(other),rfq.id)&&has(await inbox(other,{status:'quoted'}),rfq.id)&&has(await inbox(seller),rfq.id))
 const linked=await createRfq({productId:matA.id,variantId:av.id,quantity:3,unit:'set'})
 const exactBasket=await createRfq({basketLines:[{productId:matA.id,variantId:av.id,quantity:3,unit:'set'},{productId:bagA.id,quantity:2,unit:'bundle'}]})
 const ownFeed=await inbox(seller),otherFeed=await inbox(other)
 check('exact linked and exact catalog baskets appear to the owning supplier rather than pretending a competitor can bid',has(ownFeed,linked.id)&&has(ownFeed,exactBasket.id)&&!has(otherFeed,linked.id)&&!has(otherFeed,exactBasket.id))
 // Apply an elapsed quoting instant in the disposable historical fixture,
 // leaving recorded RFQ status untouched. A quoting deadline is not award expiry.
 await db.rfqRequests.update({where:{id:rfq.id},data:{deadline:new Date(Date.now()-60000)}})
 const elapsed=await inbox(seller,{status:'quoted'}),past=elapsed.d.find(x=>x.id===rfq.id)
 check('elapsed deadline hides a new-quote opportunity but does not rewrite RFQ or previous submission history',!has(await inbox(seller),rfq.id)&&past.status==='quoted'&&past.submissionWindow==='deadline_passed'&&(await detail(rfq.id)).submissionWindow==='deadline_passed'&&(await quote(seller,rfq.id,{lines:A,expectedRevision:qa.d.revision})).s===409)
 assert.equal((await accept(rfq.id,qa.d)).s,200)
 const awarded=await detail(rfq.id)
 check('an existing exact offer may still be awarded after the submission deadline under existing policy; it is never auto-expired',awarded.status==='awarded'&&awarded.submissionWindow==='request_finished'&&!has(await inbox(seller),rfq.id)&&has(await inbox(seller,{status:'awarded'}),rfq.id)&&await db.orders.count()===0&&await db.payments.count()===0)
 const firstPage=await inbox(seller,{status:'accepting',limit:'1',page:'1',q:'RFQ'}),secondPage=await inbox(seller,{status:'accepting',limit:'1',page:'2',q:'RFQ'})
 check('supplier-specific filter and exact total apply before pagination and searchable pages do not duplicate a request',firstPage.d.length===1&&secondPage.d.length===1&&firstPage.d[0].id!==secondPage.d[0].id&&firstPage.j.pagination.total===secondPage.j.pagination.total&&firstPage.j.pagination.total>=2)
 const pastLink=await admin('/api/admin/products',{productId:matA.id,action:'reject',reason:'Disposable unavailable listing'},'PATCH');assert.equal(pastLink.s,200)
 const updated=await inbox(seller),archive=await inbox(seller,{status:'open'})
 check('a withdrawn exact listing removes linked and catalog-sheet submissions from the opportunity feed only, without erasing their stored requests',!has(updated,linked.id)&&!has(updated,exactBasket.id)&&has(archive,linked.id)&&has(archive,exactBasket.id)&&(await buyer('/api/rfq/'+exactBasket.id)).d.status==='open')
 console.log('TALLY',checks.length,'passed')
}catch(error){console.error('RFQ OPPORTUNITY REGRESSION STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
