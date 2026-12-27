// Discovery of actual buyer RFQ history beyond its first page. Disposable loopback application only.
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
const admin=session(),seller=session(),buyer=session(),guest=session()
async function register(role,ss,suffix){const email=role+'-'+suffix+'-'+tag+'@example.invalid';const r=await ss('/api/auth/register',{email,password:pw,authProvider:'email',userType:role,fullName:'Disposable '+suffix,businessName:'Disposable QA',...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})});assert.equal(r.s,201,JSON.stringify(r.j));assert.equal((await ss('/api/auth/login',{email,password:pw})).s,200)}
const quote=(ss,id,body)=>ss(`/api/supplier/rfqs/${id}/quote`,body)
const accept=(id,q,revision=q.revision)=>buyer(`/api/rfq/${id}/quotes/${q.id}`,{action:'accept',expectedRevision:revision},'PATCH')
const detail=async id=>(await buyer(`/api/rfq/${id}`)).d
const createRfq=async body=>{const r=await buyer('/api/rfq',{title:'RFQ '+randomUUID(),description:'Disposable wholesale fixture',...body});assert.equal(r.s,201,JSON.stringify(r.j));return r.d}
const getProduct=async id=>(await guest(`/api/products/${id}`)).d
try{
 for(const [r,ss,label] of [['admin',admin,'admin'],['supplier',seller,'seller'],['buyer',buyer,'buyer']])await register(r,ss,label)
 const category=await admin('/api/admin/categories',{name:'RFQ SKU fixture '+tag,isActive:true});assert.equal(category.s,201)
 const address=await buyer('/api/addresses',{label:'Local warehouse',addressLine1:'Disposable QA only',city:'Dhaka',district:'Dhaka',postalCode:'1200',country:'Bangladesh'});assert.equal(address.s,201)
 const convert=id=>buyer(`/api/rfq/${id}/convert-order`,{shippingAddressId:address.d.id,shippingAgreedSeparately:true})
 async function listing(ss,label,variants,extra={}){const r=await ss('/api/supplier/products',{name:'QA '+label+' '+tag,description:'Local synthetic catalog SKU',sku:'QA-'+label+'-'+tag,categoryId:category.d.id,unit:'box',moq:5,basePrice:100,stockQuantity:variants.length?variants.reduce((n,v)=>n+v.stockQuantity,0):20,priceTiers:[],images:[],videos:[],variants,...extra});assert.equal(r.s,201,JSON.stringify(r.j));const ap=await admin('/api/admin/products',{productId:r.d.id,action:'approve',reason:'Local QA'},'PATCH');assert.equal(ap.s,200,JSON.stringify(ap.j));return getProduct(r.d.id)}


 const p=await listing(seller,'history-reference',[],{unit:'kg',moq:1})
 const actual=await createRfq({productId:p.id,quantity:2,unit:'kg'})
 const bid=await quote(seller,actual.id,{offeredProductId:p.id,pricePerUnit:88});assert.equal(bid.s,201,JSON.stringify(bid.j));assert.equal((await accept(actual.id,bid.d)).s,200)
 const cv=await convert(actual.id);assert.equal(cv.s,201,JSON.stringify(cv.j));const order=cv.d
 const now=Date.now(),history=Array.from({length:36},(_,i)=>({id:'history-'+String(i).padStart(2,'0')+'-'+tag,buyerId:actual.buyerId,
  title:i===0?'Cotton 100%_খাঁটি archival request':i===1?'Cotton 100X খাঁটি historical request':'Historical carton '+i,
  description:'Historical inquiry for procurement archive',status:i===2?'closed':'open',createdAt:new Date(now-24*60*60000),updatedAt:new Date(now-24*60*60000)}))
 await db.rfqRequests.createMany({data:history})
 const page=(params={})=>buyer('/api/rfq?'+new URLSearchParams({role:'buyer',limit:'30',...params}))
 const first=await page();assert.equal(first.s,200,JSON.stringify(first.j));assert.equal(first.d.length,30)
 const meta=first.j.pagination
 check('first web-sized page has a true filtered total, actual extra row and continuation',meta.total===37&&meta.totalPages===2&&meta.hasMore===true&&typeof meta.nextCursor==='string'&&first.d[0].id===actual.id)
 const sorted=[actual.id,...history.map(r=>r.id).sort().reverse()]
 const second=await page({page:'2'})
 check('old numbered clients still get the complete stable second page, including equal-timestamp IDs in descending order',JSON.stringify([...first.d,...second.d].map(r=>r.id))===JSON.stringify(sorted)&&second.j.pagination.hasMore===false&&second.j.pagination.nextCursor===null)
 const previousCursor=Buffer.from(JSON.stringify([1,first.d.at(-1).id,'',''])).toString('base64url'),previousContinuation=await page({cursor:previousCursor})
 check('a buyer continuation issued by the previously published archive remains usable after sharing the paging implementation',previousContinuation.s===200&&JSON.stringify(previousContinuation.d.map(r=>r.id))===JSON.stringify(second.d.map(r=>r.id)))
 const exact=await page({q:history[0].id}),partial=await page({q:history[0].id.slice(0,-5)})
 check('an exact older RFQ ID is found beyond the first 30 without confusing partial IDs for references',exact.j.pagination.total===1&&exact.d[0]?.id===history[0].id&&partial.d.length===0)
 const literal=await page({q:'100%_খাঁটি'}),text=await page({q:'  coTTon '})
 check('literal title search supports case, Bengali text and ordinary percent/underscore punctuation without wildcard matches',literal.j.pagination.total===1&&literal.d[0].id===history[0].id&&text.j.pagination.total===2)
 for(const q of [order.orderId,order.orderNumber.toLowerCase()]){
  const matched=await page({q})
  check('exact converted order '+(q===order.orderId?'ID':'number')+' returns the original awarded RFQ and its existing shipment projection',matched.j.pagination.total===1&&matched.d[0].id===actual.id&&matched.d[0].convertedFulfillment?.status==='pending'&&matched.d[0].convertedFulfillment.orderId===order.orderId)
 }
 const filtered=await page({q:'historical carton',status:'closed'}),none=await page({q:'not a matching title or reference'})
 check('status and title search combine before count/page, with honest empty results',filtered.d.length===1&&filtered.d[0].id===history[2].id&&none.j.pagination.total===0&&none.d.length===0&&none.j.pagination.nextCursor===null)
 const fresh=await createRfq({title:'Incoming fresh procurement request',description:'A later unrelated inquiry'})
 const after=await page({cursor:meta.nextCursor}),next=after.j.pagination
 check('a newer real RFQ arriving between pages cannot duplicate, skip or replace any older row in continuation',next.total===38&&after.d.length===7&&next.hasMore===false&&next.nextCursor===null&&!after.d.some(r=>r.id===fresh.id)&&JSON.stringify([...first.d,...after.d].map(r=>r.id))===JSON.stringify(sorted))
 const reset=await page({q:'other title',cursor:meta.nextCursor}),otherStatus=await page({status:'closed',cursor:meta.nextCursor})
 check('a continuation from a different query or status asks for a fresh first page rather than silently skipping its matches',reset.s===400&&otherStatus.s===400)
 const malformed=await page({page:'not-a-number',limit:'bad'})
 check('ordinary malformed paging falls back to the established first page size instead of an internal error',malformed.s===200&&malformed.j.pagination.page===1&&malformed.j.pagination.limit===20)
 const count=await db.rfqRequests.count(),orders=await db.orders.count(),stock=await db.products.findUniqueOrThrow({where:{id:p.id}})
 await page({q:order.orderNumber});await page({q:'carton',limit:'2'});const current=await db.products.findUniqueOrThrow({where:{id:p.id}})
 check('searching and paging never change requests, orders, product balances or inventory revision',await db.rfqRequests.count()===count&&await db.orders.count()===orders&&current.stockQuantity===stock.stockQuantity&&current.inventoryRevision===stock.inventoryRevision)
 console.log('TALLY',checks.length,'passed')
}catch(error){console.error('RFQ HISTORY DISCOVERY STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
