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

 // Normal pre-existing second role on the same synthetic user; no role switch,
 // no sharing of another user's profile, bank details or wallet.
 const own=await db.supplierProfiles.create({data:{userId,companyName:'Synthetic dual role',nidNumber:'',nidFrontImageUrl:'',nidBackImageUrl:'',tradeLicenseNumber:'',tradeLicenseImageUrl:'',tinNumber:'',bankAccountName:'',bankAccountNumber:'',bankName:'',branch:''}})
 const w=await db.wallets.upsert({where:{userId},create:{userId,balance:130.02,currency:'BDT'},update:{balance:130.02,currency:'BDT'}})
 const routes=['/api/buyer/withdrawals','/api/wallet/withdraw']
 const create=(path,amount)=>buyer(path,{amount,method:'bKash',accountNumber:'00000000000',holderName:'Test Fixture'})
 const state=async()=>({wallet:await db.wallets.findUniqueOrThrow({where:{id:w.id},select:{balance:true,currency:true}}),buyerPayouts:await db.buyerPayouts.count({where:{userId}}),sellerPayouts:await db.sellerPayouts.count({where:{supplierId:own.id}}),ledger:await db.walletTransactions.count({where:{walletId:w.id}}),evidence:await db.outboundTransferRecords.count(),notices:await db.notifications.count({where:{userId,type:'payment'}})})
 await db.wallets.update({where:{id:w.id},data:{currency:'USD'}})
 const start=await state()
 for(const path of routes){const read=await buyer(path);assert.equal(read.d.state,'incompatible');assert.equal(read.d.available,null);assert.equal(read.d.recordedBalance,130.02);assert.equal(read.d.currency,'USD');const denied=await create(path,50);assert.equal(denied.s,409,JSON.stringify(denied.j));assert.equal(denied.j.code,'wallet_currency_unsupported')}
 assert.deepEqual(await state(),start)
 await db.wallets.update({where:{id:w.id},data:{currency:'BDT'}})
 const amounts=[65.01,55.01],pending=[]
 for(let i=0;i<2;i++){const r=await create(routes[i],amounts[i]);assert.equal(r.s,201,JSON.stringify(r.j));pending.push(r.d.payoutId)}
 for(const path of routes){const read=await buyer(path);assert.deepEqual([read.d.state,read.d.buyerHeld,read.d.supplierHeld,read.d.onHold,read.d.available],['recorded',65.01,55.01,120.02,10]);assert.equal((await create(path,50)).s,400)}
 const adminPaths=['/api/admin/buyer-payouts/'+pending[0],'/api/admin/payouts/'+pending[1]],evidence=amounts.map(amount=>({amount,settledAt:new Date().toISOString(),statementLocator:'SYNTHETIC-FIXTURE-'+randomUUID(),beneficiaryConfirmed:true,completedExternally:true})),references=amounts.map(()=>randomUUID())
 const complete=i=>admin(adminPaths[i],{action:'complete',reference:references[i],transferEvidence:evidence[i]},'PATCH')
 for(const [currency,balance,code] of [['USD',130.02,'wallet_currency_unsupported'],['BDT',118,'withdrawal_holds_require_review']]){
  await db.wallets.update({where:{id:w.id},data:{currency,balance}});const unchanged=await state()
  for(let i=0;i<2;i++){const refusal=await complete(i);assert.equal(refusal.s,409,JSON.stringify(refusal.j));assert.equal(refusal.j.code,code)}
  assert.deepEqual(await state(),unchanged);assert.equal((await db.buyerPayouts.findUniqueOrThrow({where:{id:pending[0]}})).status,'pending');assert.equal((await db.sellerPayouts.findUniqueOrThrow({where:{id:pending[1]}})).status,'pending')
 }
 await db.wallets.update({where:{id:w.id},data:{balance:130.02}})
 for(let i=0;i<2;i++){const receipt=await complete(i);assert.equal(receipt.s,200,JSON.stringify(receipt.j));const ledger=await db.walletTransactions.findFirstOrThrow({where:{walletId:w.id,relatedEntityId:pending[i]}});assert.equal(ledger.amount,-amounts[i]);assert.equal(ledger.balanceAfter,i===0?65.01:10);assert.equal((await complete(i)).s,409)}
 const after=await state();assert.deepEqual(after.wallet,{balance:10,currency:'BDT'});assert.equal(after.ledger,2);assert.equal(after.evidence,2)
 for(const path of routes){const r=await buyer(path);assert.deepEqual([r.d.available,r.d.onHold,r.d.payouts.length],[10,0,1])}
 console.log('PASS actual buyer+supplier filing on a shared wallet reserved each amount once; both lists/requests saw combined holds, foreign/over-reserved wallets left existing filings and external-evidence rows untouched, BDT operator decisions posted exactly two historical payout-ID-linked debits; no real transfer or provider.')
}finally{await db.$disconnect()}
