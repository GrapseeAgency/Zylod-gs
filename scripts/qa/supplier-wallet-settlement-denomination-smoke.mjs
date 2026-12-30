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








 const p=await listing(seller,'wallet catalog',[],{unit:'box',moq:1,basePrice:10.01,stockQuantity:20})
 const buyerRecord=await db.users.findUniqueOrThrow({where:{email:'buyer-buyer-'+tag+'@example.invalid'}}),userId=buyerRecord.id
 const sellerAccount=await db.users.findUniqueOrThrow({where:{email:'supplier-seller-'+tag+'@example.invalid'}})
 await db.wallets.upsert({where:{userId},create:{userId,balance:55.03,currency:'BDT'},update:{balance:55.03,currency:'BDT'}})
 const w=await db.wallets.upsert({where:{userId:sellerAccount.id},create:{userId:sellerAccount.id,balance:7.13,currency:'USD'},update:{balance:7.13,currency:'USD'}})
 const order=await buyer('/api/orders/create-direct',{productId:p.id,quantity:1,shippingAddressId:address.d.id,acceptSeparateShipping:true,paymentMethod:'wallet'},'POST',{'Idempotency-Key':randomUUID()});assert.equal(order.s,201,JSON.stringify(order.j))
 const row=await db.orders.findFirstOrThrow({where:{buyerId:userId}}),shipment=await db.subOrders.findFirstOrThrow({where:{orderId:row.id}})
 for(const status of ['confirmed','packed','shipped','delivered']){const moved=await seller('/api/supplier/orders/'+row.id,{status,...(status==='shipped'?{trackingNumber:'FIXTURE-'+randomUUID()}:{})},'PATCH');assert([200,201].includes(moved.s),JSON.stringify(moved.j))}
 const confirm=()=>buyer('/api/orders/'+row.id+'/confirm-receipt',{subOrderId:shipment.id})
 const read=async()=>({wallet:await db.wallets.findUniqueOrThrow({where:{id:w.id},select:{currency:true,balance:true}}),receipts:await db.auditLogs.count({where:{action:'buyer_receipt_confirmed',entityId:shipment.id}}),release:await db.auditLogs.count({where:{action:'escrow_buyer_confirmed_release',entityId:row.id}}),ledger:await db.walletTransactions.count({where:{walletId:w.id}}),hold:(await db.escrowAccounts.findFirstOrThrow({where:{orderId:row.id}})).status})
 const before=await read();assert.deepEqual(before,{wallet:{balance:7.13,currency:'USD'},receipts:0,release:0,ledger:0,hold:'held'})
 const record=await confirm();assert.equal(record.s,200,JSON.stringify(record.j));assert.equal(record.d.confirmed,true)
 if(process.env.QA_ESCROW_UNIT_BEFORE){assert.equal(record.d.releasedAmount,10.01);assert.equal((await read()).hold,'released');console.log('BASELINE: genuine buyer confirmation released BDT 10.01 to the seller’s existing USD wallet instead of keeping settlement on hold.')}
 else{
   assert.equal(record.d.releasedAmount,0);assert.equal(record.d.settlementStatus,'held_for_reconciliation');assert.equal(record.d.settlementCode,'wallet_currency_unsupported')
   const deferred={...before,receipts:1};assert.deepEqual(await read(),deferred);await confirm();assert.deepEqual(await read(),deferred)
   await db.wallets.update({where:{id:w.id},data:{currency:'BDT'}})
   const released=await confirm();assert.equal(released.s,200,JSON.stringify(released.j));assert.equal(released.d.releasedAmount,10.01);assert.equal(released.d.settlementStatus,'released')
   const after={wallet:{balance:17.14,currency:'BDT'},receipts:1,release:1,ledger:1,hold:'released'};assert.deepEqual(await read(),after)
   const again=await confirm();assert.equal(again.d.releasedAmount,0);assert.deepEqual(await read(),after)
   console.log('PASS genuine paid checkout and four seller shipment transitions; buyer confirmed once despite restored USD seller wallet, funded escrow stayed held, no ledger or release created until fixture reconciliation, retry released exactly BDT 10.01 once. No actual provider, shipment or money.')
 }
}finally{await db.$disconnect()}
