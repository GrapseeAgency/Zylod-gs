// Buyer and supplier private inquiry archive continuation, not public Q&A.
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
function session(origin=base.origin){let token='';return async(path,body,method=body===undefined?'GET':'POST',extra={})=>{const r=await fetch(origin+path,{method,headers:{...extra,...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(95000)});const j=await r.json().catch(()=>({}));if(typeof j.token==='string')token=j.token;return {s:r.status,j,d:j.data??j}}}
const admin=session(),seller=session(),secondSeller=session(),buyer=session(),guest=session()
async function register(role,ss,suffix){const email=role+'-'+suffix+'-'+tag+'@example.invalid';const r=await ss('/api/auth/register',{email,password:pw,authProvider:'email',userType:role,fullName:'Disposable '+suffix,businessName:'Disposable QA',...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})});assert.equal(r.s,201,JSON.stringify(r.j));assert.equal((await ss('/api/auth/login',{email,password:pw})).s,200)}
const getProduct=async id=>(await guest(`/api/products/${id}`)).d
try{
 for(const [r,ss,label] of [['admin',admin,'admin'],['supplier',seller,'seller'],['supplier',secondSeller,'second'],['buyer',buyer,'buyer']])await register(r,ss,label)
 const category=await admin('/api/admin/categories',{name:'RFQ SKU fixture '+tag,isActive:true});assert.equal(category.s,201)
 const address=await buyer('/api/addresses',{label:'Local warehouse',addressLine1:'Disposable QA only',city:'Dhaka',district:'Dhaka',postalCode:'1200',country:'Bangladesh'});assert.equal(address.s,201)
 async function listing(ss,label,variants,extra={}){const r=await ss('/api/supplier/products',{name:'QA '+label+' '+tag,description:'Local synthetic catalog SKU',sku:'QA-'+label+'-'+tag,categoryId:category.d.id,unit:'box',moq:5,basePrice:100,stockQuantity:variants.length?variants.reduce((n,v)=>n+v.stockQuantity,0):20,priceTiers:[],images:[],videos:[],variants,...extra});assert.equal(r.s,201,JSON.stringify(r.j));const ap=await admin('/api/admin/products',{productId:r.d.id,action:'approve',reason:'Local QA'},'PATCH');assert.equal(ap.s,200,JSON.stringify(ap.j));return getProduct(r.d.id)}




 const p=await listing(seller,'archived original carton',[],{unit:'pcs',bundleSize:25,moq:5,stockQuantity:20})
 const intent={productId:p.id,queryType:'pre_order',subject:'Confirmed original order packaging',message:'Please explain the 25-piece pack.'}
 const filed=await buyer('/api/queries',intent);assert.equal(filed.s,201,JSON.stringify(filed.j));const id=filed.d.id
 const current=await db.sellerCustomerQueries.findUniqueOrThrow({where:{id}})
 const oldAnswer='Original indicative lead time six days, SKU ARCHIVE-A.'
 const newerAnswer='Revised lead time eight days, original carton unchanged.'
 assert.equal((await seller('/api/supplier/queries/'+id,{replyMessage:oldAnswer},'PATCH')).s,200)
 assert.equal((await seller('/api/supplier/queries/'+id,{replyMessage:newerAnswer},'PATCH')).s,200)
 const when=new Date(Date.now()-86400000)
 const history=Array.from({length:105},(_,i)=>({id:'inquiry-'+String(i).padStart(3,'0')+'-'+tag,buyerId:current.buyerId,supplierId:current.supplierId,productId:p.id,queryType:'pre_order',
  subject:i===0?'Older exact 100%_খাঁটি procurement question':i===1?'Older similar 100X খাঁটি question':'Older procurement '+i,
  message:'Historical purchasing inquiry number '+i,status:i===0?'closed':i===1?'resolved':'open',createdAt:when,updatedAt:when}))
 await db.sellerCustomerQueries.createMany({data:history})
 const buyerPage=(params={})=>buyer('/api/queries?'+new URLSearchParams(params))
 const sellerPage=(params={})=>seller('/api/supplier/queries?'+new URLSearchParams(params))
 const peerProduct=await listing(secondSeller,'own different store carton',[],{unit:'pcs',moq:5})
 const peerFiled=await buyer('/api/queries',{productId:peerProduct.id,queryType:'custom_request',subject:'Separate supplier inquiry',message:'Please explain your ordinary sample packing service.'});assert.equal(peerFiled.s,201,JSON.stringify(peerFiled.j))
 const first=await buyerPage(),sellerFirst=await sellerPage()
 assert.equal(first.s,200,JSON.stringify(first.j));assert.equal(sellerFirst.s,200,JSON.stringify(sellerFirst.j))
 const allBuyer=[peerFiled.d.id,id,...history.map(r=>r.id).sort().reverse()],allSeller=[id,...history.map(r=>r.id).sort().reverse()]
 const bm=first.j.pagination,sm=sellerFirst.j.pagination
 check('both existing first-page shapes and default size remain, now with honest complete counts and continuation',first.d.queries.length===100&&sellerFirst.d.length===100&&bm.total===107&&sm.total===106&&bm.hasMore&&sm.hasMore&&bm.totalPages===2&&sm.totalPages===2)
 const bSecond=await buyerPage({page:'2'}),sSecond=await sellerPage({page:'2'})
 check('backward-compatible numbered pages return all actual buyer inquiries and supplier own inquiries in deterministic tied timestamp order',JSON.stringify([...first.d.queries,...bSecond.d.queries].map(r=>r.id))===JSON.stringify(allBuyer)&&JSON.stringify([...sellerFirst.d,...sSecond.d].map(r=>r.id))===JSON.stringify(allSeller)&&!bSecond.j.pagination.hasMore&&!sSecond.j.pagination.hasMore)
 const older=await buyerPage({q:history[0].id}),sellerOlder=await sellerPage({q:history[0].id})
 check('exact archived inquiry reference returns the older question beyond both default first 100',older.j.pagination.total===1&&older.d.queries[0].id===history[0].id&&sellerOlder.j.pagination.total===1&&sellerOlder.d[0].id===history[0].id&&(await buyerPage({q:history[0].id.slice(0,-5)})).d.queries.length===0)
 const literal=await buyerPage({q:'100%_খাঁটি'}),sellerLiteral=await sellerPage({q:'100%_খাঁটি'})
 check('literal title search preserves ordinary percent/underscore and Bengali text instead of wildcard matching',literal.j.pagination.total===1&&literal.d.queries[0].id===history[0].id&&sellerLiteral.j.pagination.total===1&&sellerLiteral.d[0].id===history[0].id)
 const prior=await buyerPage({q:'archive-a'}),sellerPrior=await sellerPage({q:'ARCHIVE-A'})
 check('a genuinely sent earlier response can be found by text while current response remains the later actual one',prior.j.pagination.total===1&&prior.d.queries[0].replyMessage===newerAnswer&&prior.d.queries[0].replyHistory.some(r=>r.replyMessage===oldAnswer)&&sellerPrior.j.pagination.total===1&&sellerPrior.d[0].replyMessage===newerAnswer)
 const original=await db.products.findUniqueOrThrow({where:{id:p.id}})
 await db.products.update({where:{id:p.id},data:{name:'Changed listing display',bundleSize:50}})
 const byName=await buyerPage({q:original.name}),bySku=await sellerPage({q:original.sku})
 check('search uses the genuine original filing name and SKU, not a later renamed/repacked catalog description',byName.j.pagination.total===1&&byName.d.queries[0].filedProduct.bundleSize===25&&bySku.j.pagination.total===1&&bySku.d[0].productName===original.name)
 const filtered=await buyerPage({status:'closed',q:'older'}),sFiltered=await sellerPage({status:'resolved',q:'older'}),none=await buyerPage({q:'No matching historical procurement question'})
 check('actual request status and text are applied before total and paging, with honest empty results',filtered.j.pagination.total===1&&filtered.d.queries[0].id===history[0].id&&sFiltered.j.pagination.total===1&&sFiltered.d[0].id===history[1].id&&none.j.pagination.total===0&&none.j.pagination.nextCursor===null)
 const peerList=await secondSeller('/api/supplier/queries')
 check('second ordinary supplier sees its own separate recorded inquiry in the existing customer inbox',peerList.s===200&&peerList.j.pagination.total===1&&peerList.d[0].id===peerFiled.d.id)
 const newOne=await buyer('/api/queries',{...intent,subject:'New inquiry during ordinary archive paging'});assert.equal(newOne.s,201)
 const bMore=await buyerPage({cursor:bm.nextCursor}),sMore=await sellerPage({cursor:sm.nextCursor})
 check('newer ordinary filing cannot duplicate or skip any older row when either participant loads more',bMore.j.pagination.total===108&&sMore.j.pagination.total===107&&!bMore.j.pagination.hasMore&&!sMore.j.pagination.hasMore&&JSON.stringify([...first.d.queries,...bMore.d.queries].map(r=>r.id))===JSON.stringify(allBuyer)&&JSON.stringify([...sellerFirst.d,...sMore.d].map(r=>r.id))===JSON.stringify(allSeller))
 check('changing filter/query requires a fresh first page, not a stale mismatched archive position',(await buyerPage({q:'archive',cursor:bm.nextCursor})).s===400&&(await sellerPage({status:'closed',cursor:sm.nextCursor})).s===400)
 const exactOld=await buyerPage({queryId:history[0].id,replyPage:'1'}),sellerDetail=await seller('/api/supplier/queries/'+id+'?replyPage=1')
 check('existing exact inquiry/detail reply-history retrieval remains intact regardless of archive pagination',exactOld.d.queries.length===1&&exactOld.d.queries[0].id===history[0].id&&sellerDetail.d.replyHistoryCount===2&&!exactOld.j.pagination)
 const snapshot=async()=>JSON.stringify([await db.sellerCustomerQueries.count(),await db.sellerQueryReplies.count(),await db.notifications.count(),await db.orders.count(),await db.payments.count(),await db.products.findUniqueOrThrow({where:{id:p.id},select:{stockQuantity:true,inventoryRevision:true}})])
 const before=await snapshot();await buyerPage({q:'pack'});await sellerPage({page:'2',limit:'15'})
 check('archive reads never change questions, replies, notices, stock, revision, order or payment state',await snapshot()===before)
 console.log('TALLY',checks.length,'passed')

}catch(error){console.error('INQUIRY ARCHIVE STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
