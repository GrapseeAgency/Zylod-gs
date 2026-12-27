// Synthetic recorded showcase regression. No external streaming, chat, sale or payment.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {realpathSync} from 'node:fs'
import {dirname,isAbsolute,resolve} from 'node:path'
import {PrismaClient} from '@prisma/client'
const configured=process.env.DATABASE_URL??'',base=new URL(process.env.QA_BASE??'http://127.0.0.1:3147')
if(!configured.startsWith('file:/'))throw Error('Disposable SQLite DB required')
const file=realpathSync(configured.slice(5)),root=process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP?realpathSync(process.env.RUNNER_TEMP):'/tmp'
const media=process.env.KYC_PRIVATE_DIR??''
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||configured!=='file:'+file||!file.startsWith(root+'/')||!isAbsolute(media)||
 !resolve(media).startsWith(dirname(file)+'/')||base.protocol!=='http:'||!['127.0.0.1','localhost'].includes(base.hostname)||
 base.pathname!=='/'||base.username||base.password||base.search||base.hash)throw Error('Use a disposable local DB/private media and exact loopback origin')
const db=new PrismaClient()
const tag=randomUUID().slice(0,8),password=randomUUID()+'-Aa1!'
let assertions=0
async function request(token,path,method='GET',body,headers={}){
 const res=await fetch(base.origin+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body instanceof FormData?{}:{'Content-Type':'application/json'}),...headers},body:body===undefined?undefined:body instanceof FormData?body:JSON.stringify(body)})
 const j=await res.json().catch(()=>null);return {status:res.status,j,headers:res.headers}
}
async function call(token,path,method='GET',body,expect=200,headers={}){
 const r=await request(token,path,method,body,headers);assert.equal(r.status,expect,method+' '+path+' '+JSON.stringify(r.j));assertions++;return r.j
}
const register=(role,i)=>call('', '/api/auth/register','POST',{userType:role,authProvider:'email',email:role+'-'+tag+'-'+i+'@example.invalid',password,fullName:'Local delivery fixture',businessName:'Synthetic '+i,...(role==='admin'&&process.env.ADMIN_BOOTSTRAP_SECRET?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})},201,{'X-Forwarded-For':'192.0.2.'+(i+1)})
const route=(orderId,shipmentId)=>'/api/orders/'+orderId+'/shipments/'+shipmentId+'/delivery-agreement'
const proposal=(expectedRevision,amount,extra={})=>({expectedRevision,amount,currency:'BDT',terms:'Synthetic seller-arranged delivery fee and separate terms; not an actual shipment.',...extra})
const decide=(q,action='accept')=>({action,quoteId:q.id,revision:q.revision})
async function snapshot(orderId){
 const [order,shipments,payments,escrow,wallets]=await Promise.all([
  db.orders.findUniqueOrThrow({where:{id:orderId}}),
  db.subOrders.findMany({where:{orderId},orderBy:{id:'asc'}}),
  db.payments.findMany({where:{orderId},orderBy:{id:'asc'}}),
  db.escrowAccounts.findMany({where:{orderId},orderBy:{id:'asc'}}),
  db.wallets.findMany({orderBy:{id:'asc'}}),
 ])
 return {order,shipments,payments,escrow,wallets}
}
try {
 const admin=await register('admin',0), sellerA=await register('supplier',1),sellerB=await register('supplier',2),buyer=await register('buyer',3),foreignBuyer=await register('buyer',4)
 const supplier=async(s)=>{
  const p=await db.supplierProfiles.findUniqueOrThrow({where:{userId:s.user.id}})
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2RYAAAAASUVORK5CYII=','base64')
  for(const type of ['trade_license','tin_certificate','nid_front','bank_statement']){
   const f=new FormData();f.append('type',type);f.append('file',new Blob([png],{type:'image/png'}),'local-only.png')
   const doc=(await call(s.token,'/api/supplier/verification','POST',f,201)).data
   await call(admin.token,'/api/supplier/verification/'+doc.id,'PATCH',{status:'verified'})
  }
  await call(admin.token,'/api/admin/suppliers','PATCH',{supplierId:p.id,action:'approve'})
  return p
 }
 const sa=await supplier(sellerA),sb=await supplier(sellerB)
 const cid=(await call(admin.token,'/api/admin/categories','POST',{name:'Synthetic delivery '+tag,isActive:true},201)).data.id
 async function product(s,amount){
  const p=(await call(s.token,'/api/supplier/products','POST',{name:'Local delivery '+randomUUID(),description:'Synthetic non-dispatch fixture',categoryId:cid,unit:'box',weightKg:1,moq:1,basePrice:amount,stockQuantity:100,images:[],priceTiers:[],variants:[]},201)).data
  await call(admin.token,'/api/admin/products','PATCH',{productId:p.id,action:'approve',reason:'Local QA'})
  return p.id
 }
 const pA=await product(sellerA,100),pB=await product(sellerB,200)
 const addr=(await call(buyer.token,'/api/addresses','POST',{label:'Fixture',addressLine1:'Synthetic local address',city:'Dhaka',district:'Dhaka',postalCode:'1200'},201)).data.id
 const standard=(items)=>call(buyer.token,'/api/orders','POST',{items,shippingAddressId:addr,paymentMethod:'bank_transfer',acceptSeparateShipping:true},201,{'Idempotency-Key':randomUUID()})
 const direct=(productId,extra={})=>call(buyer.token,'/api/orders/create-direct','POST',{productId,quantity:1,shippingAddressId:addr,paymentMethod:'bank_transfer',acceptSeparateShipping:true,...extra},201,{'Idempotency-Key':randomUUID()})
 const planned=new Date(Date.now()+86400000).toISOString(),title='Synthetic supplier showcase '+tag
 const created=(await call(sellerA.token,'/api/live-shopping','POST',{title,description:'Local synthetic featured listing',scheduledAt:planned,streamUrl:'https://example.invalid/local-showcase',featuredProductIds:[pA,pA]},201)).data
 assert.equal(created.isLive,false);assert.equal(created.broadcastAvailable,false);assert.equal(created.streamUrl,null);assert.equal(created.viewerCount,null)
 const stored=await db.liveStreams.findUniqueOrThrow({where:{id:created.id}});assert.equal(stored.featuredProductIds,pA);assert.equal(stored.streamUrl,'https://example.invalid/local-showcase');assert.equal(stored.isLive,false)
 assert.equal(await db.auditLogs.count({where:{entityId:created.id,action:'live_showcase_recorded',actorId:sellerA.user.id}}),1)
 const empty=(await call(sellerB.token,'/api/live-shopping','POST',{title:'Synthetic no featured listing '+tag,description:'Explicitly no featured product',scheduledAt:planned},201)).data
 await call(sellerA.token,'/api/live-shopping','POST',{title:'Synthetic foreign product '+tag,description:'Foreign listing must not be attributed',featuredProductIds:[pB]},403)
 assert.deepEqual((await call('','/api/live-shopping/'+empty.id)).data.featuredProducts,[])
 const list=await call('','/api/live-shopping');assert.equal(list.program.available,false);assert.equal(list.data.length,2);assert(list.data.every(s=>!s.isLive&&s.streamUrl===null&&s.playbackUrl===null&&s.viewerCount===null&&!s.viewerCountMeasured))
 const detail=(await call('','/api/live-shopping/'+created.id)).data;assert.equal(detail.purchaseMode,'ordinary_catalog_only');assert.equal(detail.broadcastDiscountAvailable,false);assert.deepEqual(detail.liveMessages,[]);assert.equal(detail.featuredProducts.length,1);assert.equal(detail.featuredProducts[0].id,pA);assert.equal(detail.featuredProducts[0].basePrice,100);assert.equal(detail.featuredProducts[0].stockQuantity,100)
 const before=await db.liveStreams.findUniqueOrThrow({where:{id:created.id}});await call(sellerA.token,'/api/live-shopping/'+created.id,'PATCH',{action:'start'},409);assert.deepEqual(await db.liveStreams.findUniqueOrThrow({where:{id:created.id}}),before)
 // Legacy stored flag/counter and unrelated featured id cannot be presented
 // as a verified broadcast, real viewer count, or the host's catalog.
 await db.liveStreams.update({where:{id:created.id},data:{isLive:true,viewerCount:77,playbackUrl:'https://example.invalid/local-history',featuredProductIds:pA+','+pB}})
 const legacyList=(await call('','/api/live-shopping')).data.find(s=>s.id===created.id);assert.equal(legacyList.isLive,false);assert.equal(legacyList.broadcastState,'unverified_record');assert.equal(legacyList.viewerCount,null);assert.equal(legacyList.streamUrl,null);assert.equal(legacyList.playbackUrl,null)
 const legacyDetail=(await call('','/api/live-shopping/'+created.id)).data;assert.equal(legacyDetail.isLive,false);assert.deepEqual(legacyDetail.featuredProducts.map(p=>p.id),[pA]);assert.equal(legacyDetail.viewerCount,null)
 const owner=(await call(sellerA.token,'/api/supplier/live-shopping')).data.streams.find(s=>s.id===created.id);assert.equal(owner.recordedLiveFlag,true);assert.equal(owner.isLive,false);assert.equal(owner.viewerCount,null);assert.equal(owner.recordedStreamUrl,'https://example.invalid/local-showcase');assert.deepEqual(owner.featuredProducts.map(p=>p.id),[pA])
 const closed=await call(sellerA.token,'/api/live-shopping/'+created.id,'PATCH',{action:'end'});assert.equal(closed.recordClosed,true);assert.equal(closed.data.broadcastState,'recorded_ended');assert.equal(closed.data.isLive,false)
 const historical=await db.liveStreams.findUniqueOrThrow({where:{id:created.id}});assert.equal(historical.isLive,false);assert(historical.endedAt);assert.equal(historical.viewerCount,77);assert.equal(historical.streamUrl,'https://example.invalid/local-showcase');assert.equal(historical.featuredProductIds,pA+','+pB)
 const closure=await db.auditLogs.findFirstOrThrow({where:{entityId:created.id,action:'live_stream_record_closed',actorId:sellerA.user.id}});assert.equal(JSON.parse(closure.metadata).providerContacted,false)
 await call(sellerA.token,'/api/live-shopping/'+created.id,'PATCH',{action:'end'},409)
 await db.products.update({where:{id:pA},data:{stockQuantity:0}});const unavailable=(await call('','/api/live-shopping/'+created.id)).data.featuredProducts;assert.equal(unavailable.length,1);assert.equal(unavailable[0].stockQuantity,0)
 await db.products.update({where:{id:pA},data:{isActive:false}});assert.deepEqual((await call('','/api/live-shopping/'+created.id)).data.featuredProducts,[])
 assert.equal(await db.liveStreams.count(),2);assert.equal(await db.orders.count(),0);assert.equal(await db.payments.count(),0)
 console.log('PASS genuine recorded showcase and exact own product links, no unrelated fallback, stock/unavailable visibility, no fake live state/viewers/stream URLs, no start without provider, auditable historical flag closure; assertions='+assertions)
} finally {await db.$disconnect()}
