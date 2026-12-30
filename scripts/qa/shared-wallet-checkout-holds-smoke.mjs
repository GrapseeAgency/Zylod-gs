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

 const other=await db.supplierProfiles.findFirstOrThrow({where:{user:{email:'supplier-other-'+tag+'@example.invalid'}}})
 // Normal pre-existing second role on the same synthetic user; no role switch,
 // no sharing of another user's profile, bank details or wallet.
 const own=await db.supplierProfiles.create({data:{userId,companyName:'Synthetic dual role',nidNumber:'',nidFrontImageUrl:'',nidBackImageUrl:'',tradeLicenseNumber:'',tradeLicenseImageUrl:'',tinNumber:'',bankAccountName:'',bankAccountNumber:'',bankName:'',branch:''}})
 const w=await db.wallets.upsert({where:{userId},create:{userId,balance:130.02,currency:'BDT'},update:{balance:130.02,currency:'BDT'}})
 const create=(p,amount)=>buyer(p,{amount,method:'bKash',accountNumber:'00000000000',holderName:'Test Fixture'})
 const bh=await create('/api/buyer/withdrawals',65.01);assert.equal(bh.s,201,JSON.stringify(bh.j))
 const sh=await create('/api/wallet/withdraw',55.01);assert.equal(sh.s,201,JSON.stringify(sh.j))
 await db.sellerPayouts.create({data:{supplierId:other.id,amount:125.01,status:'processing',method:'bank_transfer'}})
 await db.sellerPayouts.create({data:{supplierId:own.id,amount:200,status:'failed',method:'bank_transfer'}})
 const cart=await buyer('/api/cart',{productId:p.id,quantity:1});assert([200,201].includes(cart.s))
 const line=await db.cartItems.findFirstOrThrow({where:{productId:p.id}}),a={shippingAddressId:address.d.id,expectedShippingAddressRevision:address.d.revision,acceptSeparateShipping:true,paymentMethod:'wallet'}
 const paths=['/api/orders/reviewed-address','/api/orders/create-direct/reviewed-address'],bodies=[{...a,items:[{productId:p.id,quantity:1}],cartItemIds:[line.id]},{...a,productId:p.id,quantity:1}]
 const send=i=>buyer(paths[i],bodies[i],'POST',{'Idempotency-Key':randomUUID()}),preflight=()=>buyer('/api/orders/payment-options')
 const funds=await preflight();assert.equal(funds.s,200,JSON.stringify(funds.j));assert.equal(funds.d.wallet.available,10)
 for(const i of [0,1]){const r=await send(i);assert.equal(r.s,402,JSON.stringify(r.j));assert.equal(r.j.walletBalance,10)}
 assert.equal(await db.orders.count(),0);assert.equal(await db.walletTransactions.count(),0);assert.equal(await db.cartItems.count(),1)
 const first=await db.sellerPayouts.findUniqueOrThrow({where:{id:sh.d.payoutId}})
 await db.sellerPayouts.update({where:{id:first.id},data:{amount:55.011}})
 assert.equal((await preflight()).d.wallet.state,'unavailable');const blocked=await send(0);assert.equal(blocked.s,409);assert.equal(blocked.j.code,'wallet_balance_requires_review')
 await db.sellerPayouts.update({where:{id:first.id},data:{amount:first.amount}})
 const rejected=await admin('/api/admin/payouts/'+first.id,{action:'reject',note:'Local fixture release'},'PATCH');assert.equal(rejected.s,200,JSON.stringify(rejected.j))
 assert.equal((await preflight()).d.wallet.available,65.01)
 const good=await send(0);assert.equal(good.s,201,JSON.stringify(good.j))
 assert.equal((await preflight()).d.wallet.available,55);assert.equal((await db.wallets.findUniqueOrThrow({where:{id:w.id}})).balance,120.01)
 assert.equal((await db.buyerPayouts.findUniqueOrThrow({where:{id:bh.d.payoutId}})).status,'pending');assert.equal(await db.walletTransactions.count(),1)
 console.log('PASS same actual wallet held by buyer and supplier withdrawal rails: Android preflight and both checkout writers agreed on BDT 10.00, refused BDT 10.01, ignored unrelated/failed holds, a malformed open hold required reconciliation, explicit scoped rejection freed only its own hold, then one selected order left the other role’s BDT 65.01 intact.')
}finally{await db.$disconnect()}
