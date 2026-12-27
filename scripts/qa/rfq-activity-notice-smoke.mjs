// Capture normal fixture app output from the producer; no socket subscriptions, access checks or external delivery.
import {createServer} from 'node:http'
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
const origin=new URL(process.env.DELIVERY_SOCKET_URL??'')
if(origin.protocol!=='http:'||origin.hostname!=='127.0.0.1'||!origin.port||origin.pathname!=='/'||origin.username||origin.password||origin.search||origin.hash)throw Error('Explicit local event fixture required')
const events=[]
const sink=createServer(async(req,res)=>{
 if(req.method!=='POST'||req.url!=='/broadcast'){res.writeHead(404).end();return}
 try{const chunks=[];for await(const c of req)chunks.push(c);events.push(JSON.parse(Buffer.concat(chunks).toString()));res.writeHead(200).end('ok')}
 catch{res.writeHead(400).end()}
})
await new Promise((ok,fail)=>{sink.once('error',fail);sink.listen(Number(origin.port),'127.0.0.1',ok)})
async function waitFor(fn){for(let n=0;n<60;n++){if(fn())return;await new Promise(r=>setTimeout(r,50))}assert(fn(),'Expected ordinary loopback application notice')}
try{
 for(const [r,ss,label] of [['admin',admin,'admin'],['supplier',seller,'seller'],['supplier',other,'other'],['buyer',buyer,'buyer']])await register(r,ss,label)
 const category=await admin('/api/admin/categories',{name:'RFQ SKU fixture '+tag,isActive:true});assert.equal(category.s,201)
 const address=await buyer('/api/addresses',{label:'Local warehouse',addressLine1:'Disposable QA only',city:'Dhaka',district:'Dhaka',postalCode:'1200',country:'Bangladesh'});assert.equal(address.s,201)
 const convert=id=>buyer(`/api/rfq/${id}/convert-order`,{shippingAddressId:address.d.id,shippingAgreedSeparately:true})
 async function listing(ss,label,variants,extra={}){const r=await ss('/api/supplier/products',{name:'QA '+label+' '+tag,description:'Local synthetic catalog SKU',sku:'QA-'+label+'-'+tag,categoryId:category.d.id,unit:'box',moq:5,basePrice:100,stockQuantity:variants.length?variants.reduce((n,v)=>n+v.stockQuantity,0):20,priceTiers:[],images:[],videos:[],variants,...extra});assert.equal(r.s,201,JSON.stringify(r.j));const ap=await admin('/api/admin/products',{productId:r.d.id,action:'approve',reason:'Local QA'},'PATCH');assert.equal(ap.s,200,JSON.stringify(ap.j));return getProduct(r.d.id)}
 const pa=await listing(seller,'A sample pack',[],{moq:1,unit:'box',stockQuantity:20}),pb=await listing(other,'B sample pack',[],{moq:1,unit:'box',stockQuantity:20})
 const rfq=await createRfq({quantity:3,unit:'box'})
 const ar=await quote(seller,rfq.id,{pricePerUnit:41,offeredProductId:pa.id,deliveryDays:5,message:'Exact A supplier terms'}),br=await quote(other,rfq.id,{pricePerUnit:37,offeredProductId:pb.id,deliveryDays:6,message:'Exact B supplier terms'})
 assert.equal(ar.s,201,JSON.stringify(ar.j));assert.equal(br.s,201)
 const shared=()=>events.filter(e=>e.room==='rfq:'+rfq.id)
 await waitFor(()=>shared().filter(e=>e.event==='rfq:new-quote').length===2)
 check('each new supplier submission produces an RFQ refresh signal, not a quotation sheet',shared().every(e=>Object.keys(e.data).sort().join(',')==='rfqId'&&e.data.rfqId===rfq.id))
 const details=await detail(rfq.id)
 check('buyer still sees both exact supplier sheets through the normal request detail',details.quotes.find(q=>q.id===ar.d.id).offer.totalPrice===123&&details.quotes.find(q=>q.id===br.d.id).offer.totalPrice===111)
 const rejected=await buyer('/api/rfq/'+rfq.id+'/quotes/'+br.d.id,{action:'reject',expectedRevision:br.d.revision},'PATCH');assert.equal(rejected.s,200)
 assert.equal((await accept(rfq.id,ar.d)).s,200)
 await waitFor(()=>shared().some(e=>e.event==='rfq:quote-accepted')&&shared().some(e=>e.event==='rfq:quote-rejected')&&events.some(e=>e.room==='seller:'+ar.d.supplierId&&e.event==='rfq:quote-accepted'))
 check('shared decision events retain lifecycle names and request identity only; each affected supplier keeps its own exact decision reference',shared().every(e=>Object.keys(e.data).join(',')==='rfqId')&&events.some(e=>e.room==='seller:'+ar.d.supplierId&&e.event==='rfq:quote-accepted'&&e.data.quoteId===ar.d.id&&e.data.revision===ar.d.revision)&&events.some(e=>e.room==='seller:'+br.d.supplierId&&e.event==='rfq:quote-rejected'&&e.data.quoteId===br.d.id))
 const order=await convert(rfq.id);assert.equal(order.s,201,JSON.stringify(order.j))
 await waitFor(()=>shared().some(e=>e.event==='rfq:converted')&&events.some(e=>e.room==='seller:'+ar.d.supplierId&&e.event==='order:new'))
 const converted=shared().find(e=>e.event==='rfq:converted'),privateOrder=events.find(e=>e.room==='seller:'+ar.d.supplierId&&e.event==='order:new')
 check('shared conversion notice is neither a receipt nor a disclosed price; winning supplier receives its own real order notice',Object.keys(converted.data).join(',')==='rfqId'&&converted.data.rfqId===rfq.id&&privateOrder.data.orderId===order.d.orderId&&privateOrder.data.totalAmount===123)
 const owner=(await buyer('/api/orders/'+order.d.orderId)).d,fulfiller=(await seller('/api/supplier/orders/'+order.d.orderId)).d
 check('buyer/supplier order detail retains the agreed revision and exact order lines; notices cause no extra order, stock or payment mutation',owner.procurement.quote.revision===ar.d.revision&&fulfiller.procurement.lines[0].offer.totalPrice===123&&await db.orders.count()===1&&await db.payments.count()===0&&(await db.products.findUniqueOrThrow({where:{id:pa.id}})).stockQuantity===17&&(await db.products.findUniqueOrThrow({where:{id:pb.id}})).stockQuantity===20)
 console.log('TALLY',checks.length,'passed')
}catch(error){console.error('RFQ ACTIVITY NOTICE REGRESSION STOPPED:',error);process.exitCode=1}finally{await db.$disconnect();await new Promise(ok=>sink.close(ok))}
