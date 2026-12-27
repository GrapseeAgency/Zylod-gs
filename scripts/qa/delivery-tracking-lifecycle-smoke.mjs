// Actual ordinary driver assignment, recorded GPS and terminal lifecycle. Synthetic local commerce only.
// Disposable SQLite, private KYC and exact loopback only.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {realpathSync} from 'node:fs'
import {dirname,isAbsolute,resolve} from 'node:path'
import {PrismaClient} from '@prisma/client'
const url=new URL(process.env.QA_BASE??'http://127.0.0.1:3147'),dbUrl=process.env.DATABASE_URL??'',privateDir=process.env.KYC_PRIVATE_DIR??''
const root=process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP?realpathSync(process.env.RUNNER_TEMP):'/tmp'
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!dbUrl.startsWith('file:/')||dbUrl!=='file:'+realpathSync(dbUrl.slice(5))||!dbUrl.slice(5).startsWith(root+'/')||!isAbsolute(privateDir)||!resolve(privateDir).startsWith(dirname(dbUrl.slice(5))+'/')||url.protocol!=='http:'||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/'||url.search||url.hash||url.username||url.password)throw Error('Disposable SQLite, private KYC and loopback only')
if(process.env.OSRM_BASE_URL)throw Error('Routing provider must be unconfigured for disposable delivery tracking checks')
const base=url.origin,db=new PrismaClient(),tag=randomUUID().slice(0,8)
let checks=0
async function call(token,path,method='GET',body,expect=200,key){
 const res=await fetch(base+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body instanceof FormData?{}:{'Content-Type':'application/json'}),...(key?{'Idempotency-Key':key}:{}),'X-Forwarded-For':'192.0.2.'+((checks%100)+1)},body:body===undefined?undefined:body instanceof FormData?body:JSON.stringify(body)})
 checks++;const json=await res.json();assert.equal(res.status,expect,JSON.stringify({status:res.status,path,error:json.error,code:json.code}));return json
}
const reg=role=>call('','/api/auth/register','POST',{userType:role,authProvider:'email',email:role+'-'+tag+'-'+randomUUID().slice(0,6)+'@example.invalid',password:randomUUID()+'-Aa1!',fullName:'Synthetic driver tracking',businessName:'Synthetic '+role,...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})},201)

try{
 const admin=await reg('admin'),s1=await reg('supplier'),s2=await reg('supplier'),buyer=await reg('buyer'),a=admin.token,b=buyer.token
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2RYAAAAASUVORK5CYII=','base64')
 const categoryId=(await call(a,'/api/admin/categories','POST',{name:'Synthetic delivery '+tag,isActive:true},201)).data.id
 const sellers=[]
 for(const seller of [s1,s2]){
  const profile=await db.supplierProfiles.findUniqueOrThrow({where:{userId:seller.user.id}})
  for(const type of ['trade_license','tin_certificate','nid_front','bank_statement']){
   const f=new FormData();f.append('type',type);f.append('file',new Blob([png],{type:'image/png'}),'synthetic.png')
   const doc=(await call(seller.token,'/api/supplier/verification','POST',f,201)).data;await call(a,'/api/supplier/verification/'+doc.id,'PATCH',{status:'verified'})
  }
  await call(a,'/api/admin/suppliers','PATCH',{supplierId:profile.id,action:'approve'})
  const p=(await call(seller.token,'/api/supplier/products','POST',{name:'Synthetic shipment '+sellers.length,categoryId,description:'Noncommercial local fixture',unit:'kg',moq:1,basePrice:100,stockQuantity:30,images:[],variants:[],priceTiers:[]},201)).data
  await call(a,'/api/admin/products','PATCH',{productId:p.id,action:'approve',reason:'Synthetic fixture'})
  sellers.push({token:seller.token,profile,product:p})
 }
 const addr=(await call(b,'/api/addresses','POST',{label:'Synthetic no geocode',addressLine1:'No real location',city:'Synthetic City',district:'Dhaka',postalCode:'1200'},201)).data.id
 const order=(await call(b,'/api/orders','POST',{items:sellers.map(s=>({productId:s.product.id,quantity:1})),shippingAddressId:addr,paymentMethod:'bank_transfer',acceptSeparateShipping:true},201,randomUUID())).data
 const claim=(await call(b,'/api/orders/'+order.orderId+'/payment-submit','POST',{method:'bank_transfer',transactionId:'SYNTHETIC-'+randomUUID(),amount:order.totalAmount},201)).data
 await call(a,'/api/admin/payments/'+claim.paymentId+'/verify','POST',{action:'verify'})
 const legs=await db.subOrders.findMany({where:{orderId:order.orderId}})
 const first=legs.find(l=>l.supplierId===sellers[0].profile.id),second=legs.find(l=>l.supplierId===sellers[1].profile.id)
 for(const status of ['confirmed','packed','shipped'])await call(s1.token,'/api/supplier/orders/'+order.orderId,'PATCH',{status,subOrderId:first.id,...(status==='shipped'?{trackingNumber:'SYNTHETIC-'+tag}:{})})
 const drivers=[]
 for(let i=0;i<2;i++){
  const email='driver-'+tag+'-'+i+'@example.invalid',password=randomUUID()+'-Aa1!'
  const d=(await call(a,'/api/admin/deliveries/drivers','POST',{email,password},201)).driver
  const login=(await call('','/api/auth/login','POST',{email,password}));drivers.push({id:d.id,token:login.token})
 }
 const assign=async(leg,driver)=>call(a,'/api/admin/deliveries/assignments','POST',{subOrderId:leg.id,driverId:driver.id})
 const path='/api/delivery/orders/'+order.orderId+'/live'
 const aa=(await assign(first,drivers[0])).assignment,bb=(await assign(second,drivers[1])).assignment
 const empty=await call(b,path);assert.equal(empty.live,true);assert.equal(empty.trackingStatus,'waiting_for_position');assert(empty.legs.every(l=>l.positionState==='waiting_for_position'&&l.latestPing===null))
 const snapshot=await db.orders.findUniqueOrThrow({where:{id:order.orderId}})
 let socket=undefined,pushCount=0,resolvePush
 if(process.env.QA_DELIVERY_SOCKET_TEST==='1'){
  const socketBase=process.env.QA_DELIVERY_SOCKET_BASE
  if(!socketBase||!/^http:\/\/127\.0\.0\.1:[0-9]+$/.test(socketBase))throw Error('Local socket fixture only')
  const {io}=await import('socket.io-client')
  const room=await call(b,'/api/delivery/orders/'+order.orderId+'/room-token')
  socket=io(socketBase,{path:'/',transports:['polling'],reconnection:false})
  await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('Local socket subscribe timeout')),10000);socket.on('connect',()=>socket.emit('subscribe',{orderId:order.orderId,token:room.token}));socket.on('subscribe:ok',()=>{clearTimeout(t);resolve()});socket.on('connect_error',reject)})
  socket.on('delivery:ping',event=>{pushCount++;resolvePush?.(event)})
 }
 try{
 const promise=socket?new Promise((resolve,reject)=>{resolvePush=resolve;setTimeout(()=>reject(Error('Local driver push not observed')),5000).unref()}):null
 const ping=await call(drivers[0].token,'/api/delivery/suborders/'+first.id+'/location','POST',{lat:0.123,lng:0.456,accuracy:5,speed:0})
 if(promise){const event=await promise;assert.equal(event.subOrderId,first.id);assert.equal(event.recordedAt,ping.recordedAt);assert.equal(pushCount,1);socket.disconnect()}
 const fresh=await call(b,path);assert.equal(fresh.trackingStatus,'fresh');assert.equal(fresh.positionSubOrderId,first.id);assert.equal(fresh.legs.find(l=>l.subOrderId===first.id).latestPing.recordedAt,ping.recordedAt);assert.equal(fresh.legs.find(l=>l.subOrderId===second.id).positionState,'waiting_for_position')
 const auditBefore=await db.auditLogs.count({where:{entityId:aa.id,action:'delivery.assignment.create'}})
 const same=await assign(first,drivers[0]);assert.equal(same.assignment.id,aa.id);assert.equal(same.replayed,true)
 const race=await Promise.all([assign(first,drivers[0]),assign(first,drivers[0])]);assert(race.every(r=>r.replayed&&r.assignment.id===aa.id))
 assert.equal(await db.deliveryAssignments.count({where:{subOrderId:first.id}}),1);assert.equal(await db.auditLogs.count({where:{entityId:aa.id,action:'delivery.assignment.create'}}),auditBefore)
 const retained=await call(b,path);assert.equal(retained.legs.find(l=>l.subOrderId===first.id).latestPing.recordedAt,ping.recordedAt)
 const ping2=await call(drivers[0].token,'/api/delivery/suborders/'+first.id+'/location','POST',{lat:0.124,lng:0.457,accuracy:4,speed:0})
 const recovered=await call(b,path);assert.equal(recovered.legs.find(l=>l.subOrderId===first.id).latestPing.recordedAt,ping2.recordedAt)
 await db.orderTracking.updateMany({where:{subOrderId:first.id,status:'gps_ping'},data:{trackedAt:new Date(Date.now()-360000)}})
 const stale=await call(b,path);assert.equal(stale.trackingStatus,'stale');assert.equal(stale.legs.find(l=>l.subOrderId===first.id).positionState,'stale');assert.equal(stale.routing,null);assert(stale.notes.some(x=>x.includes('last known')))
 // Model later address-book geocode change in fixture. Never substitute it
 // for the immutable original shipment destination.
 await db.addresses.update({where:{id:addr},data:{lat:1.234,lng:2.345}})
 const drift=await call(b,path);assert.equal(drift.destination,null);assert.equal(drift.routing,null)
 const reassigned=(await assign(first,drivers[1])).assignment;assert.notEqual(reassigned.id,aa.id)
 assert.equal((await db.deliveryAssignments.findUniqueOrThrow({where:{id:aa.id}})).status,'cancelled')
 assert.equal(await db.orderTracking.count({where:{driverSessionId:aa.id,status:'gps_ping'}}),2)
 const waiting=await call(b,path);assert.equal(waiting.legs.find(l=>l.subOrderId===first.id).latestPing,null);assert.equal(waiting.trackingStatus,'waiting_for_position')
 const newPing=await call(drivers[1].token,'/api/delivery/suborders/'+first.id+'/location','POST',{lat:0.125,lng:0.458,accuracy:3,speed:0})
 const newLive=await call(b,path);assert.equal(newLive.legs.find(l=>l.subOrderId===first.id).assignmentId,reassigned.id);assert.equal(newLive.legs.find(l=>l.subOrderId===first.id).latestPing.recordedAt,newPing.recordedAt)
 await call(s1.token,'/api/supplier/orders/'+order.orderId,'PATCH',{status:'delivered',subOrderId:first.id})
 const complete=await call(b,path);assert.equal(complete.legs.some(l=>l.subOrderId===first.id),false);assert.equal(complete.legs[0].subOrderId,second.id);assert.equal((await db.deliveryAssignments.findUniqueOrThrow({where:{id:reassigned.id}})).status,'completed')
 const orderStatus=(await call(b,'/api/orders/'+order.orderId)).data
 assert.equal(orderStatus.subOrders.find(l=>l.id===first.id).status,'delivered');assert.equal(orderStatus.subOrders.find(l=>l.id===second.id).status,'pending')
 assert(orderStatus.subOrders.find(l=>l.id===first.id).tracking.some(e=>e.status==='delivered'))
 assert(!orderStatus.subOrders.flatMap(l=>l.tracking).some(e=>e.status==='gps_ping'))
 assert.equal((await db.orders.findUniqueOrThrow({where:{id:order.orderId}})).shippingAddressSnapshot,snapshot.shippingAddressSnapshot)
 assert.equal((await db.orders.findUniqueOrThrow({where:{id:order.orderId}})).financialSnapshot,snapshot.financialSnapshot)
 const unpaid=(await call(b,'/api/orders/create-direct','POST',{productId:sellers[0].product.id,quantity:1,shippingAddressId:addr,paymentMethod:'bank_transfer',acceptSeparateShipping:true},201,randomUUID())).data
 const pending=await db.subOrders.findFirstOrThrow({where:{orderId:unpaid.orderId}})
 const pre=(await assign(pending,drivers[0])).assignment
 // This new order captures the actual synthetic stored coordinate at order
 // time; later editing the address-book row must not redirect it.
 await db.addresses.update({where:{id:addr},data:{lat:3.456,lng:4.567}})
 await call(drivers[0].token,'/api/delivery/suborders/'+pending.id+'/location','POST',{lat:0.126,lng:0.459,accuracy:7,speed:0})
 const withDestination=await call(b,'/api/delivery/orders/'+unpaid.orderId+'/live')
 assert.deepEqual([withDestination.destination.lat,withDestination.destination.lng],[1.234,2.345]);assert(withDestination.routing.straightLineM>0);assert.equal(withDestination.routing.durationS,null);assert.equal(withDestination.routing.distanceM,null);assert.equal(withDestination.routing.provider,null);assert(withDestination.notes.some(x=>x.includes('not configured')))
 await call(b,'/api/orders/'+unpaid.orderId+'/cancel','POST',{})
 const closed=await call(b,'/api/delivery/orders/'+unpaid.orderId+'/live');assert.equal(closed.live,false);assert.equal(closed.trackingStatus,'inactive');assert.equal((await db.deliveryAssignments.findUniqueOrThrow({where:{id:pre.id}})).status,'cancelled')
 const adminUnpaid=(await call(b,'/api/orders/create-direct','POST',{productId:sellers[1].product.id,quantity:1,shippingAddressId:addr,paymentMethod:'bank_transfer',acceptSeparateShipping:true},201,randomUUID())).data
 const adminPending=await db.subOrders.findFirstOrThrow({where:{orderId:adminUnpaid.orderId}}),adminPre=(await assign(adminPending,drivers[1])).assignment
 await call(a,'/api/admin/orders/'+adminUnpaid.orderId+'/cancel','POST',{reason:'Synthetic cancellation'})
 assert.equal((await db.deliveryAssignments.findUniqueOrThrow({where:{id:adminPre.id}})).status,'cancelled')
 assert.equal((await call(b,'/api/delivery/orders/'+adminUnpaid.orderId+'/live')).live,false)
 const history=await call(a,'/api/admin/deliveries/assignments')
 assert.equal(history.activeCount,1);assert.equal(history.totalCount,5);assert.equal(history.assignments.filter(x=>x.trackingActive).length,1)
 assert.equal(await db.payments.count({where:{status:'success'}}),1)
 console.log('PASS recorded driver assignment lifecycle: '+checks+' actual HTTP; normal same-driver retry preserves active ping and audit, separate reassignment closes old session, actual current/stale/unrecorded-destination states, immutable newly captured coordinate, no configured routing/ETA, buyer+admin terminal cancellation and delivered assignment closure, actual mixed shipment milestone history, '+(socket?'normal local socket delivery then disconnected REST recovery':'persistent REST snapshots')+', no external provider or real location.')
 }finally{socket?.disconnect()}
}finally{await db.$disconnect()}
