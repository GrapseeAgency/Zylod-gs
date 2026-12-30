// Existing compact buyer order history reads original address, no guessed legacy terms. Disposable loopback only.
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








 const p=await listing(seller,'receiving desk compare',[],{unit:'box',moq:1,stockQuantity:20})
 const old=address.d.revision;assert.equal(typeof old,'string')
 const createdRfq=await buyer('/api/rfq',{title:'Reusable textile cartons',description:'Synthetic buyer request',quantity:1,unit:'box'});assert.equal(createdRfq.s,201,JSON.stringify(createdRfq.j))
 const q=await seller('/api/supplier/rfqs/'+createdRfq.d.id+'/quote',{pricePerUnit:55,offeredProductId:p.id});assert.equal(q.s,201,JSON.stringify(q.j))
 const award=await buyer('/api/rfq/'+createdRfq.d.id+'/quotes/'+q.d.id,{action:'accept',expectedRevision:q.d.revision},'PATCH');assert.equal(award.s,200,JSON.stringify(award.j))
 const added=await buyer('/api/cart',{productId:p.id,quantity:1});assert([200,201].includes(added.s))
 const line=(await buyer('/api/cart')).d.suppliers.flatMap(s=>s.items)[0];assert(line.id)
 const a={shippingAddressId:address.d.id}, common={...a,acceptSeparateShipping:true,paymentMethod:'bank_transfer'}
 const actions=[
  {path:'/api/orders/reviewed-address',body:{...common,items:[{productId:p.id,quantity:1}],cartItemIds:[line.id]},key:randomUUID()},
  {path:'/api/orders/create-direct/reviewed-address',body:{...common,productId:p.id,quantity:1},key:randomUUID()},
  {path:'/api/samples/reviewed-address',body:{...a,productId:p.id,quantity:1},key:randomUUID()},
  {path:'/api/rfq/'+createdRfq.d.id+'/convert-order/reviewed-address',body:{...a,shippingAgreedSeparately:true},key:null},
 ]
 const send=(action,revision,others={})=>buyer(action.path,{...action.body,...(revision?{expectedShippingAddressRevision:revision}:{}),...others},'POST',action.key?{'Idempotency-Key':action.key}:{})
 const updated=await buyer('/api/addresses/filings',{action:'edit',addressId:address.d.id,expectedRevision:old,address:{addressLine1:'Synthetic reviewed receiving dock B',upazila:'Synthetic upazila B'}},'POST',{'Idempotency-Key':randomUUID()});assert.equal(updated.s,200,JSON.stringify(updated.j));const rev=updated.d.revision
 const unchanged=async()=>({orders:await db.orders.count(),samples:await db.sampleOrders.count(),stock:(await db.products.findUniqueOrThrow({where:{id:p.id}})).stockQuantity,cart:await db.cartItems.count(),rfq:(await db.rfqRequests.findUniqueOrThrow({where:{id:createdRfq.d.id}})).convertedOrderId})
 const before=await unchanged()
 for(const a of actions){const missing=await send(a,null);assert.equal(missing.s,400);const stale=await send(a,old);assert.equal(stale.s,409,JSON.stringify(stale.j));assert.equal(stale.j.code,'shipping_address_changed')}
 assert.deepEqual(await unchanged(),before)
 const receipts=[]
 for(const a of actions){const current=await send(a,rev);assert.equal(current.s,201,JSON.stringify(current.j));receipts.push(current.d)}
 const final=await unchanged();assert.deepEqual([final.orders,final.samples,final.stock,final.cart],[3,1,17,0]);assert.equal(final.rfq,receipts[3].orderId)
 const records=await db.orders.findMany(), sample=await db.sampleOrders.findFirstOrThrow()
 for(const row of [...records,sample]){const destination=JSON.parse(row.shippingAddressSnapshot);assert.equal(destination.addressLine1,'Synthetic reviewed receiving dock B');assert.equal(destination.upazila,'Synthetic upazila B')}
 assert.equal((await buyer('/api/addresses/'+address.d.id,undefined,'DELETE')).s,200)
 for(const [i,a] of actions.slice(0,3).entries()){const historical=await send(a,rev,i===2?{recoverOnly:true}:{});assert.equal(historical.s,200,JSON.stringify(historical.j));if(i<2)assert.deepEqual(historical.d,receipts[i]);else {assert.equal(historical.d.sampleId,sample.id);assert.equal(historical.j.filingReceipt.id,sample.id);assert.equal(historical.d.sampleId,receipts[2].sampleId)}}
 assert.deepEqual(await unchanged(),final)
 console.log('PASS 4 real filing routes rejected stale/missing destination without order, sample, cart change, stock movement or RFQ conversion; after review, 3 synthetic unpaid orders and 1 sample captured the exact upazila and receiving desk; former checkout/sample receipts survived address deletion.')
}catch(error){console.error('REVIEWED SHIPPING DESTINATION STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
