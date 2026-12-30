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







 const p=await listing(seller,'actual original compact order address',[],{unit:'pcs',bundleSize:25,moq:1,stockQuantity:20})
 const placed=await buyer('/api/orders/create-direct',{productId:p.id,quantity:2,shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true});assert.equal(placed.s,201)
 const orderId=placed.d.orderId,original=await db.orders.findUniqueOrThrow({where:{id:orderId}})
 const snapshot=JSON.parse(original.shippingAddressSnapshot);assert.equal(snapshot.addressLine1,'Disposable QA only')

 const originalAddress = snapshot.addressLine1
 const shipment = await db.subOrders.findFirstOrThrow({where:{orderId}})
 const sample=await buyer('/api/samples',{productId:p.id,quantity:1,shippingAddressId:address.d.id});assert.equal(sample.s,201,JSON.stringify(sample.j))
 const rawSample=await db.sampleOrders.findFirstOrThrow({where:{productId:p.id}})
 const checkread=async()=>{
  const parent=await buyer('/api/orders'),pick=await seller('/api/supplier/orders/'+orderId),detail=await buyer('/api/orders/'+orderId),mySample=await buyer('/api/samples'),sellerSample=await seller('/api/supplier/samples')
  for(const r of [parent,pick,detail,mySample,sellerSample])assert.equal(r.s,200)
  return {list:parent.d.find(o=>o.id===orderId),pick:pick.d,detail:detail.d,buyerSample:mySample.d.samples.find(s=>s.id===rawSample.id),sellerSample:sellerSample.d.samples.find(s=>s.id===rawSample.id)}
 }
 const changed='Synthetic later warehouse area'
 const edit=await buyer('/api/addresses/'+address.d.id,{label:'New personal destination',addressLine1:changed,city:'Chattogram',district:'Chattogram',postalCode:'4000',country:'Bangladesh'},'PUT')
 assert.equal(edit.s,200);const after=await checkread()
 if(process.env.QA_ORDER_DESTINATION_BEFORE==='1'){
  assert.equal(after.list.shippingAddress.addressLine1,changed);assert.equal(after.pick.shippingAddress.addressLine1,changed)
  assert.equal(after.detail.shippingAddress.addressLine1,originalAddress);assert.equal(after.buyerSample.shippingAddress.addressLine1,originalAddress)
  console.log('BASELINE: same existing synthetic order showed the new address in generic buyer history and supplier picking but the original address in buyer detail and sample history.')
 }else{
  for(const r of [after.list,after.pick,after.detail,after.buyerSample,after.sellerSample])assert.equal(r.shippingAddress.addressLine1,originalAddress)
  for(const r of [after.list,after.pick])assert.equal(r.shippingAddressEvidence,'order_snapshot')
  const old=await db.orders.create({data:{buyerId:original.buyerId,orderNumber:'synthetic-legacy-'+tag,totalAmount:12,shippingAddressId:address.d.id,subOrders:{create:{supplierId:shipment.supplierId,subtotal:12}}}})
  const oldPick=await seller('/api/supplier/orders/'+old.id);assert.equal(oldPick.s,200);assert.equal(oldPick.d.shippingAddress,null);assert.equal(oldPick.d.shippingAddressEvidence,'not_recorded')
  const oldBuyer=(await buyer('/api/orders')).d.find(o=>o.id===old.id);assert.equal(oldBuyer.shippingAddress,null);assert.equal(oldBuyer.shippingAddressEvidence,'not_recorded')
  assert.equal((await buyer('/api/addresses/'+address.d.id,undefined,'DELETE')).s,200)
  const gone=await checkread()
  for(const r of [gone.list,gone.pick,gone.detail,gone.buyerSample,gone.sellerSample])assert.equal(r.shippingAddress.addressLine1,originalAddress)
  const persisted=await db.orders.findUniqueOrThrow({where:{id:orderId}}),savedSample=await db.sampleOrders.findUniqueOrThrow({where:{id:rawSample.id}})
  assert.equal(persisted.shippingAddressSnapshot,original.shippingAddressSnapshot);assert.equal(persisted.financialSnapshot,original.financialSnapshot)
  assert.equal(savedSample.shippingAddressSnapshot,rawSample.shippingAddressSnapshot);assert.equal(persisted.totalAmount,original.totalAmount)
  console.log('PASS real unpaid ordinary order + sample through buyer/seller reads, address-book edit/delete, no current contact substituted into supplier picking; legacy missing snapshot remains unrecorded and original snapshots unchanged.')
 }
}catch(error){console.error('ORDER DESTINATION STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
