// Read-only current fulfillment evidence of a previously converted RFQ; local unpaid fixtures only.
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
const detail=async id=>(await buyer(`/api/rfq/${id}`)).d
const createRfq=async body=>{const r=await buyer('/api/rfq',{title:'RFQ '+randomUUID(),description:'Disposable wholesale fixture',...body});assert.equal(r.s,201,JSON.stringify(r.j));return r.d}
const getProduct=async id=>(await guest(`/api/products/${id}`)).d
try{
 for(const [r,ss,label] of [['admin',admin,'admin'],['supplier',seller,'seller'],['supplier',other,'other'],['buyer',buyer,'buyer']])await register(r,ss,label)
 const category=await admin('/api/admin/categories',{name:'RFQ SKU fixture '+tag,isActive:true});assert.equal(category.s,201)
 const address=await buyer('/api/addresses',{label:'Local warehouse',addressLine1:'Disposable QA only',city:'Dhaka',district:'Dhaka',postalCode:'1200',country:'Bangladesh'});assert.equal(address.s,201)
 const convert=id=>buyer(`/api/rfq/${id}/convert-order`,{shippingAddressId:address.d.id,shippingAgreedSeparately:true})
 async function listing(ss,label,variants,extra={}){const r=await ss('/api/supplier/products',{name:'QA '+label+' '+tag,description:'Local synthetic catalog SKU',sku:'QA-'+label+'-'+tag,categoryId:category.d.id,unit:'box',moq:5,basePrice:100,stockQuantity:variants.length?variants.reduce((n,v)=>n+v.stockQuantity,0):20,priceTiers:[],images:[],videos:[],variants,...extra});assert.equal(r.s,201,JSON.stringify(r.j));const ap=await admin('/api/admin/products',{productId:r.d.id,action:'approve',reason:'Local QA'},'PATCH');assert.equal(ap.s,200,JSON.stringify(ap.j));return getProduct(r.d.id)}

 const a=await listing(seller,'fulfill-box',[],{unit:'box'}),b=await listing(seller,'fulfill-set',[],{unit:'set'}),
  c=await listing(other,'other-box',[],{unit:'box'}),d=await listing(other,'other-set',[],{unit:'set'})
 const request=await createRfq({sourcingLines:[{productName:'Shipping box',specifications:'Seller supplies actual catalog paper box',quantity:1,unit:'box'},{productName:'Divider set',specifications:'One complete divider set for samples',quantity:2,unit:'set'}]})
 const supplier=(s)=>s('/api/supplier/rfqs/'+request.id)
 const bid=(s,ps,price)=>quote(s,request.id,{lines:request.items.map((it,i)=>({requestItemId:it.id,offeredProductId:ps[i].id,pricePerUnit:price}))})
 const one=await bid(seller,[a,b],99),two=await bid(other,[c,d],102)
 assert.equal(one.s,201,JSON.stringify(one.j));assert.equal(two.s,201,JSON.stringify(two.j));assert.equal((await accept(request.id,one.d)).s,200)
 const before=await detail(request.id),preWinner=(await supplier(seller)).d
 check('an accepted but unconverted quote does not pretend there is a shipment',before.convertedOrderId===null&&before.convertedFulfillment===null&&preWinner.convertedFulfillment===null)
 const cv=await convert(request.id);assert.equal(cv.s,201,JSON.stringify(cv.j))
 const o=cv.d,shipment=await db.subOrders.findFirstOrThrow({where:{orderId:o.orderId}})
 const page=async()=>(await buyer('/api/rfq?role=buyer&limit=50')).d.find(r=>r.id===request.id)
 const shape=(v,status)=>v?.evidence==='verified_shipment'&&v.orderId===o.orderId&&v.orderNumber===o.orderNumber&&v.shipmentId===shipment.id&&v.status===status&&Object.keys(v).sort().join(',')==='evidence,orderId,orderNumber,shipmentId,status'
 const active=await detail(request.id),winner=(await supplier(seller)).d
 check('buyer detail and paged history bind the actual newly created pending order/ship IDs',shape(active.convertedFulfillment,'pending')&&shape((await page()).convertedFulfillment,'pending'))
 check('the winning seller can follow its own accepted quote to its actual shipment',winner.myQuote?.id===one.d.id&&shape(winner.convertedFulfillment,'pending'))
 const otherOffer=(await supplier(other)).d
 check('the other normal supplier sees its own rejected quote, not the winning shipment or status',otherOffer.myQuote?.id===two.d.id&&otherOffer.myQuote?.status==='rejected'&&otherOffer.convertedFulfillment===null)
 const cancel=await buyer('/api/orders/'+o.orderId+'/cancel',{});assert.equal(cancel.s,200,JSON.stringify(cancel.j))
 const cancelled=await detail(request.id),closedWinner=(await supplier(seller)).d
 check('after actual buyer cancellation the buyer detail/list and winning supplier all say cancelled for the same linked order and shipment',shape(cancelled.convertedFulfillment,'cancelled')&&shape((await page()).convertedFulfillment,'cancelled')&&shape(closedWinner.convertedFulfillment,'cancelled')&&(await db.subOrders.findUniqueOrThrow({where:{id:shipment.id}})).status==='cancelled')
 const snapshot=async()=>JSON.stringify({counts:[await db.orders.count(),await db.orderItems.count(),await db.payments.count(),await db.auditLogs.count()],stock:await db.products.findMany({where:{id:{in:[a.id,b.id]}},orderBy:{id:'asc'},select:{stockQuantity:true,soldCount:true,inventoryRevision:true}}),request:await db.rfqRequests.findUniqueOrThrow({where:{id:request.id},select:{convertedOrderId:true,status:true}})})
 const stable=await snapshot()
 await detail(request.id);await supplier(seller);await page()
 check('read projections do not reopen or reassign an awarded request, mutate stock/payment, or create another order',await snapshot()===stable&&cancelled.status===active.status&&cancelled.convertedOrderId===o.orderId&&cancelled.quotes.find(q=>q.id===one.d.id)?.status==='accepted'&&cancelled.quotes.find(q=>q.id===two.d.id)?.status==='rejected')
 const ev=await db.auditLogs.findFirstOrThrow({where:{action:'rfq_converted_to_order',entityId:request.id}})
 // Model an older conversion without its receipt evidence in this disposable fixture only.
 await db.auditLogs.update({where:{id:ev.id},data:{metadata:'{}'}})
 const legacy=await detail(request.id),legacyWinner=(await supplier(seller)).d
 const unknown=v=>v?.evidence==='unknown'&&v.status===null&&v.orderId===null&&v.orderNumber===null&&v.shipmentId===null
 check('unproven history is explicit unknown instead of inferring a shipment from an order number, while the original buyer link remains',unknown(legacy.convertedFulfillment)&&unknown((await page()).convertedFulfillment)&&unknown(legacyWinner.convertedFulfillment)&&legacy.convertedOrderId===o.orderId&&legacy.convertedOrder.orderNumber===o.orderNumber)
 assert.equal((await supplier(other)).d.convertedFulfillment,null)
 console.log('TALLY',checks.length,'passed')
}catch(error){console.error('RFQ FULFILLMENT PROJECTION STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
