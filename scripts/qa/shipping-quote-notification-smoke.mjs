// Real local configured quote and shipment notification fixture. No carrier,
// physical dispatch, outside messages, or payment provider calls.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {realpathSync} from 'node:fs'
import {dirname,isAbsolute,resolve} from 'node:path'
import {PrismaClient} from '@prisma/client'
const configured=process.env.DATABASE_URL??'',base=new URL(process.env.QA_BASE??'http://127.0.0.1:3147')
if(!configured.startsWith('file:/'))throw Error('Disposable SQLite DB required')
const file=realpathSync(configured.slice(5)),root=process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP?realpathSync(process.env.RUNNER_TEMP):'/tmp'
const media=process.env.KYC_PRIVATE_DIR??''
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||configured!=='file:'+file||!file.startsWith(root+'/')||!isAbsolute(media)||!resolve(media).startsWith(dirname(file)+'/')||base.protocol!=='http:'||!['127.0.0.1','localhost'].includes(base.hostname)||base.pathname!=='/'||base.username||base.password||base.search||base.hash)throw Error('Use a disposable local SQLite DB, private media and loopback only')
const db=new PrismaClient(),tag=randomUUID().slice(0,8),password=randomUUID()+'-Aa1!'
let count=0
async function call(token,path,method='GET',body,status=200,headers={}){
 const r=await fetch(base.origin+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body instanceof FormData?{}:{'Content-Type':'application/json'}),...headers},body:body===undefined?undefined:body instanceof FormData?body:JSON.stringify(body)})
 const json=await r.json();assert.equal(r.status,status,method+' '+path+' '+JSON.stringify(json));count++;return json
}
const reg=(role,i)=>call('','/api/auth/register','POST',{userType:role,authProvider:'email',email:role+'-'+tag+'@example.invalid',password,fullName:'Local shipping quote fixture',businessName:'Synthetic '+role,...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})},201,{'X-Forwarded-For':'192.0.2.'+(i+1)})
const getQuote=(district,weight,subtotal,expect=200)=>{
 const qs=new URLSearchParams({district,weightKg:weight})
 if(subtotal!==undefined)qs.set('subtotal',subtotal)
 return call('','/api/shipping/quote?'+qs,'GET',undefined,expect)
}
try{
 const admin=await reg('admin',0),supplier=await reg('supplier',1),buyer=await reg('buyer',2)
 // COD fixture prerequisites only: this freshly registered synthetic buyer
 // represents an already verified account, as in the existing finance QA.
 // No verification provider is invoked, and application auth is unchanged.
 await db.users.update({where:{id:buyer.user.id},data:{isEmailVerified:true}})
 const seller=await db.supplierProfiles.findUniqueOrThrow({where:{userId:supplier.user.id}})
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2RYAAAAASUVORK5CYII=','base64')
 for(const type of ['trade_license','tin_certificate','nid_front','bank_statement']){
  const f=new FormData();f.append('type',type);f.append('file',new Blob([png],{type:'image/png'}),'local-only.png')
  const doc=(await call(supplier.token,'/api/supplier/verification','POST',f,201)).data
  await call(admin.token,'/api/supplier/verification/'+doc.id,'PATCH',{status:'verified'})
 }
 await call(admin.token,'/api/admin/suppliers','PATCH',{supplierId:seller.id,action:'approve'})
 const cat=(await call(admin.token,'/api/admin/categories','POST',{name:'Shipping quote fixture '+tag,isActive:true},201)).data
 const product=(await call(supplier.token,'/api/supplier/products','POST',{name:'Synthetic freight SKU '+tag,description:'Only local test quantity and weight',categoryId:cat.id,unit:'box',weightKg:2.5,moq:1,basePrice:100,stockQuantity:100,images:[],priceTiers:[],variants:[]},201)).data
 await call(admin.token,'/api/admin/products','PATCH',{productId:product.id,action:'approve',reason:'Synthetic fixture'})
 await call(supplier.token,'/api/supplier/warehouses','POST',{name:'Synthetic listed location',addressLine1:'Local A',city:'Dhaka',district:'Dhaka'},201)
 const address=(await call(buyer.token,'/api/addresses','POST',{label:'Fixture',addressLine1:'Synthetic local address',city:'Dhaka',district:'Dhaka',postalCode:'1200'},201)).data
 const zone=(await call(admin.token,'/api/admin/shipping/zones','POST',{name:'Synthetic zone',districts:['Dhaka']},201)).data
 const method=(await call(admin.token,'/api/admin/shipping/methods','POST',{name:'Synthetic configured method',description:'Fixture-only transport description',estimatedDays:'Fixture operator estimate 4 days',isActive:true},201)).data
 const rate=(await call(admin.token,'/api/admin/shipping/rates','POST',{zoneId:zone.id,methodId:method.id,weightMin:0,weightMax:10,price:25.75,freeAbove:500},201)).data
 await call(admin.token,'/api/admin/shipping/methods','POST',{name:'Synthetic inactive method',isActive:false},201)
 await getQuote('Dhaka','',undefined,400)
 await getQuote('Dhaka','2.5','',400)
 await getQuote('Dhaka','100001',undefined,400)
 const paid=await getQuote('Dhaka','2.5','100')
 assert.equal(paid.count,1);assert.equal(paid.data[0].rateId,rate.id);assert.equal(paid.data[0].price,25.75);assert.equal(paid.data[0].estimatedDays,'Fixture operator estimate 4 days')
 const blank=await getQuote('Dhaka','2.5'),zero=await getQuote('Dhaka','2.5','0')
 assert.equal(blank.data[0].price,25.75);assert.equal(zero.data[0].price,25.75)
 const free=await getQuote('Dhaka','2.5','500');assert.equal(free.data[0].price,0);assert.equal(free.data[0].basePrice,25.75);assert.equal(free.data[0].freeShipping,true)
 assert.equal((await getQuote('Dhaka','10','100')).count,0)
 assert.equal((await getQuote('Uncovered fixture district','2.5','100')).count,0)
 // Operator-published words are preserved, and generic directory price/ETA
 // are historical/configuration metadata, not a zone quote.
 await db.legalDocuments.create({data:{docType:'shipping_policy',titleEn:'Synthetic published shipping policy',contentEn:'Fixture published wording.\nPreserve the second line exactly.',version:'fixture-1'}})
 await db.faqItems.create({data:{category:'shipping_policy',questionEn:'Synthetic published question?',answerEn:'Synthetic published answer exactly as recorded.'}})
 await db.deliveryMethods.create({data:{name:'Synthetic generic directory method',description:'Synthetic listed details',price:999,estimatedDelivery:'Unlinked generic estimate',isActive:true}})
 const legal=await call('','/api/legal/shipping_policy');assert.equal(legal.data.document.contentEn,'Fixture published wording.\nPreserve the second line exactly.')
 const faq=await call('','/api/legal/faq?docType=shipping_policy');assert.equal(faq.data[0].answerEn,'Synthetic published answer exactly as recorded.')
 assert.equal((await call('','/api/delivery-methods')).data[0].price,999)
 const locations=await call('','/api/warehouses');assert.equal(locations.data[0].name,'Synthetic listed location');assert.equal(locations.locationReservationsEnabled,false)
 // The normal seller fulfillment endpoint creates a real synthetic shipment
 // notification with parent order and exact related shipment. These are local
 // COD intents only, not a real dispatch or collection.
 const direct=methodId=>call(buyer.token,'/api/orders/create-direct','POST',{productId:product.id,quantity:1,shippingAddressId:address.id,paymentMethod:'cod',...(methodId?{shippingMethodId:methodId}:{acceptSeparateShipping:true})},201,{'Idempotency-Key':randomUUID()})
 const quoted=(await direct(method.id)).data.orderId,unquoted=(await direct()).data.orderId
 const quotedShip=await db.subOrders.findFirstOrThrow({where:{orderId:quoted}}), unquotedShip=await db.subOrders.findFirstOrThrow({where:{orderId:unquoted}})
 assert.equal(quotedShip.shippingMethodName,method.name);assert.equal(quotedShip.shippingCost,25.75);assert.equal(unquotedShip.shippingMethodName,null);assert.equal(unquotedShip.shippingCost,null)
 for(const [id,ref] of [[quoted,'LOCAL-QUOTED-'+tag],[unquoted,'LOCAL-SEPARATE-'+tag]])for(const status of ['confirmed','packed','shipped'])await call(supplier.token,'/api/supplier/orders/'+id,'PATCH',{status,...(status==='shipped'?{trackingNumber:ref}:{})})
 const milestones=await db.notifications.findMany({where:{userId:buyer.user.id,type:'order',relatedShipmentId:quotedShip.id}})
 assert(milestones.some(n=>n.title.includes('Packing Recorded')))
 assert(milestones.some(n=>n.body.includes('Dispatch status was recorded')))
 assert(milestones.every(n=>!/QC Passed|has been handed to the courier|started manufacturing/i.test(n.title+' '+n.body)))
 const records=await call(buyer.token,'/api/notifications/delivery-updates')
 for(const ship of [quotedShip,unquotedShip]){
  const row=records.data.find(n=>n.order?.subOrderId===ship.id)
  assert(row,'Missing exact linked shipment update')
  assert.equal(row.relatedId,ship.orderId);assert.equal(row.order.orderId,ship.orderId);assert.equal(row.order.status,'shipped')
  assert.equal(row.order.carrier,null);assert.equal(row.order.shippingMethodName,ship.shippingMethodName)
  assert(row.order.trackingNumber.startsWith('LOCAL-'));assert.match(row.message,/Recorded tracking reference/)
  assert.doesNotMatch(row.message,/real-time tracking is now active/i)
 }
 // Historic rows that linked to the shipment directly remain readable, and
 // a notice with no linked shipment must not invent a status.
 await db.notifications.create({data:{userId:buyer.user.id,type:'delivery',title:'Synthetic legacy shipment link',body:'Historical fixture text',relatedEntityId:quotedShip.id}})
 await db.notifications.create({data:{userId:buyer.user.id,type:'delivery',title:'Synthetic no shipment link',body:'No recorded shipment'}})
 const history=await call(buyer.token,'/api/notifications/delivery-updates')
 assert.equal(history.data.find(n=>n.title==='Synthetic legacy shipment link').order.subOrderId,quotedShip.id)
 assert.equal(history.data.find(n=>n.title==='Synthetic no shipment link').order,null)
 // A shipping channel setting is an owner-reviewed change, not marketing consent.
 const prefPath='/api/notifications/preferences',prior=(await call(buyer.token,prefPath)).data
 const key=randomUUID(),review={ownerId:buyer.user.id,changes:{pushDelivery:{expected:prior.fields.pushDelivery,value:false}},promotionDecisions:{}}
 await call(buyer.token,prefPath,'PATCH',{pushDelivery:false},428)
 const filed=(await call(buyer.token,prefPath,'PATCH',review,201,{'Idempotency-Key':key})).data
 assert.equal(filed.results.pushDelivery.value,false);assert.equal(filed.ownerId,buyer.user.id)
 const original=(await call(buyer.token,prefPath,'GET',undefined,200,{'Idempotency-Key':key})).data
 assert.deepEqual(original,filed)
 const current=(await call(buyer.token,prefPath)).data
 assert.equal(current.pushDelivery,false);assert.deepEqual(current.fields.pushDelivery,filed.results.pushDelivery)
 assert.deepEqual(current.fields.pushPromotions,prior.fields.pushPromotions)
 assert.deepEqual(current.fields.emailPromotions,prior.fields.emailPromotions)
 assert.equal(await db.payments.count({where:{orderId:{in:[quoted,unquoted]},status:'success'}}),0)
 console.log(`Shipping quote/notification regression: ${count} actual HTTP checks passed; exact configured rates, recorded policy, real shipment links without fabricated carrier, persisted preference, no payment.`)
}finally{await db.$disconnect()}
