// Real local configuration concurrency and conflict-safe quote/order proof.
// Only synthetic accounts, rate records, orders and media in disposable DB.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {realpathSync} from 'node:fs'
import {dirname,isAbsolute,resolve} from 'node:path'
import {PrismaClient} from '@prisma/client'
const configured=process.env.DATABASE_URL??'',base=new URL(process.env.QA_BASE??'http://127.0.0.1:3147')
if(!configured.startsWith('file:/'))throw Error('Disposable SQLite required')
const file=realpathSync(configured.slice(5)),root=process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP?realpathSync(process.env.RUNNER_TEMP):'/tmp',media=process.env.KYC_PRIVATE_DIR??''
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||configured!=='file:'+file||!file.startsWith(root+'/')||!isAbsolute(media)||!resolve(media).startsWith(dirname(file)+'/')||base.protocol!=='http:'||!['127.0.0.1','localhost'].includes(base.hostname)||base.pathname!=='/'||base.username||base.password||base.search||base.hash)throw Error('Disposable SQLite, private media and loopback only')
const db=new PrismaClient(),tag=randomUUID().slice(0,8)
let checks=0
async function request(token,path,method='GET',body,headers={}){
 const r=await fetch(base.origin+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body instanceof FormData?{}:{'Content-Type':'application/json'}),...headers},body:body===undefined?undefined:body instanceof FormData?body:JSON.stringify(body)})
 checks++;return {status:r.status,json:await r.json()}
}
async function call(token,path,method='GET',body,expect=200,headers={}){
 const r=await request(token,path,method,body,headers);assert.equal(r.status,expect,method+' '+path+' '+JSON.stringify(r.json));return r.json
}
const reg=(role,i)=>call('','/api/auth/register','POST',{userType:role,authProvider:'email',email:role+'-'+tag+'-'+i+'@example.invalid',password:randomUUID()+'-Aa1!',fullName:'Local shipping concurrency fixture',businessName:'Synthetic '+i,...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})},201,{'X-Forwarded-For':'192.0.2.'+(i+1)})
const one=(results,success)=>{
 assert.deepEqual(results.map(r=>r.status).sort((a,b)=>a-b),[success,409])
 return results.find(r=>r.status===success).json.data
}
const q=(district,weight,expect=200)=>call('','/api/shipping/quote?'+new URLSearchParams({district,weightKg:String(weight),subtotal:'100'}),'GET',undefined,expect)
try{
 const admin=await reg('admin',0),supplier=await reg('supplier',1),buyer=await reg('buyer',2),a=admin.token
 const zonePath='/api/admin/shipping/zones',methodPath='/api/admin/shipping/methods',ratePath='/api/admin/shipping/rates'
 const winningZone=one(await Promise.all([request(a,zonePath,'POST',{name:'Synthetic competing coverage A',districts:['Dhaka']}),request(a,zonePath,'POST',{name:'Synthetic competing coverage B',districts:['dhaka']})]),201)
 assert.equal(await db.shippingZones.count({where:{isActive:true}}),1)
 assert.equal(await db.auditLogs.count({where:{action:'shipping_zone_created'}}),1)
 // Inactive preparation does not promise coverage until explicitly activated.
 const inactive=(await call(a,zonePath,'POST',{name:'Synthetic staged zone',districts:['Dhaka'],isActive:false},201)).data
 await call(a,zonePath+'/'+inactive.id,'PATCH',{isActive:true},409)
 assert.equal((await db.shippingZones.findUniqueOrThrow({where:{id:inactive.id}})).isActive,false)
 const stagedA=(await call(a,zonePath,'POST',{name:'Synthetic activation A',districts:['Synthetic activation district'],isActive:false},201)).data
 const stagedB=(await call(a,zonePath,'POST',{name:'Synthetic activation B',districts:['Synthetic activation district'],isActive:false},201)).data
 one(await Promise.all([request(a,zonePath+'/'+stagedA.id,'PATCH',{isActive:true}),request(a,zonePath+'/'+stagedB.id,'PATCH',{isActive:true})]),200)
 assert.equal(await db.shippingZones.count({where:{districts:'Synthetic activation district',isActive:true}}),1)
 const winningMethod=one(await Promise.all([request(a,methodPath,'POST',{name:'Synthetic same method'}),request(a,methodPath,'POST',{name:'synthetic same method'})]),201)
 assert.equal(await db.shippingMethods.count(),1)
 assert.equal(await db.auditLogs.count({where:{action:'shipping_method_created'}}),1)
 const baseRate={zoneId:winningZone.id,methodId:winningMethod.id,price:25.75}
 const winningRate=one(await Promise.all([request(a,ratePath,'POST',{...baseRate,weightMin:0,weightMax:10}),request(a,ratePath,'POST',{...baseRate,weightMin:5,weightMax:15})]),201)
 assert.equal(await db.shippingRates.count(),1)
 const adjacent=(await call(a,ratePath,'POST',{...baseRate,weightMin:winningRate.weightMax,weightMax:null,price:12.5},201)).data
 const middle=await q('Dhaka',7);assert.equal(middle.count,1);assert.equal(middle.data[0].rateId,winningRate.id);assert.equal(middle.data[0].price,25.75)
 const boundary=await q('Dhaka',winningRate.weightMax);assert.equal(boundary.count,1);assert.equal(boundary.data[0].rateId,adjacent.id)
 await call(a,ratePath+'/'+winningRate.id,'PATCH',{weightMax:winningRate.weightMax+1},409)
 assert.equal((await db.shippingRates.findUniqueOrThrow({where:{id:winningRate.id}})).weightMax,winningRate.weightMax)
 // Seed only an explicitly disposable historical ambiguity, to represent
 // pre-guard records. Public quote/checkout must fail closed, not select
 // one of the conflicting prices. No actual operator data is modified.
 const legacyZone=await db.shippingZones.create({data:{name:'Synthetic historical conflict',districts:'Dhaka',isActive:true}})
 assert.equal((await q('Dhaka',7,409)).code,'SHIPPING_CONFIGURATION_CONFLICT')
 const seller=await db.supplierProfiles.findUniqueOrThrow({where:{userId:supplier.user.id}})
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2RYAAAAASUVORK5CYII=','base64')
 for(const type of ['trade_license','tin_certificate','nid_front','bank_statement']){
  const f=new FormData();f.append('type',type);f.append('file',new Blob([png],{type:'image/png'}),'local-only.png')
  const doc=(await call(supplier.token,'/api/supplier/verification','POST',f,201)).data
  await call(a,'/api/supplier/verification/'+doc.id,'PATCH',{status:'verified'})
 }
 await call(a,'/api/admin/suppliers','PATCH',{supplierId:seller.id,action:'approve'})
 const cat=(await call(a,'/api/admin/categories','POST',{name:'Synthetic conflict '+tag,isActive:true},201)).data.id
 const p=(await call(supplier.token,'/api/supplier/products','POST',{name:'Synthetic quoted stock '+tag,description:'Only local synthetic checkout',categoryId:cat,unit:'box',weightKg:7,moq:1,basePrice:100,stockQuantity:10,images:[],priceTiers:[],variants:[]},201)).data
 await call(a,'/api/admin/products','PATCH',{productId:p.id,action:'approve',reason:'Synthetic fixture'})
 const addr=(await call(buyer.token,'/api/addresses','POST',{label:'Fixture',addressLine1:'Synthetic local address',city:'Dhaka',district:'Dhaka',postalCode:'1200'},201)).data.id
 const direct=expect=>call(buyer.token,'/api/orders/create-direct','POST',{productId:p.id,quantity:1,shippingAddressId:addr,paymentMethod:'bank_transfer',shippingMethodId:winningMethod.id},expect,{'Idempotency-Key':randomUUID()})
 const standard=expect=>call(buyer.token,'/api/orders','POST',{items:[{productId:p.id,quantity:1}],shippingAddressId:addr,paymentMethod:'bank_transfer',shippingChoices:[{supplierId:seller.id,methodId:winningMethod.id}]},expect,{'Idempotency-Key':randomUUID()})
 await direct(409);await standard(409)
 assert.equal((await db.products.findUniqueOrThrow({where:{id:p.id}})).stockQuantity,10)
 assert.equal(await db.orders.count(),0);assert.equal(await db.payments.count(),0)
 // Explicit operator correction removes ambiguity, not auto deletion.
 await call(a,zonePath+'/'+legacyZone.id,'PATCH',{isActive:false})
 assert.equal((await q('Dhaka',7)).data[0].price,25.75)
 // A historical overlapping band fails both quote and checkout as well.
 const legacyRate=await db.shippingRates.create({data:{...baseRate,weightMin:6,weightMax:8,price:19}})
 assert.equal((await q('Dhaka',7,409)).code,'SHIPPING_CONFIGURATION_CONFLICT');await direct(409)
 await call(a,ratePath+'/'+legacyRate.id,'DELETE')
 const extraMethod=(await call(a,methodPath,'POST',{name:'Synthetic historical precision method'},201)).data
 const fractionalLegacy=await db.shippingRates.create({data:{zoneId:winningZone.id,methodId:extraMethod.id,weightMin:0,weightMax:null,price:19.123}})
 assert.equal((await q('Dhaka',7,409)).code,'SHIPPING_CONFIGURATION_CONFLICT')
 await call(a,ratePath+'/'+fractionalLegacy.id,'PATCH',{price:19.12})
 assert.equal((await q('Dhaka',7)).data.find(r=>r.rateId===fractionalLegacy.id).price,19.12)
 await call(a,ratePath+'/'+fractionalLegacy.id,'DELETE')
 const valid=(await direct(201)).data;assert.equal(valid.totalAmount,125.75)
 const validCart=(await standard(201)).data;assert.equal(validCart.totalAmount,125.75)
 assert.equal((await db.products.findUniqueOrThrow({where:{id:p.id}})).stockQuantity,8)
 assert.equal(await db.orders.count(),2);assert.equal(await db.payments.count({where:{status:'success'}}),0)
 assert.equal(await db.auditLogs.count({where:{action:'shipping_rate_created'}}),2)
 assert.equal(await db.auditLogs.count({where:{action:'shipping_rate_updated',entityId:winningRate.id}}),0)
 console.log(`Shipping price-book concurrency: ${checks} actual HTTP checks passed; one valid concurrent zone/method/band, historic conflicts refuse quotes and both checkout paths, explicit correction restores exact charges.`)
}finally{await db.$disconnect()}
