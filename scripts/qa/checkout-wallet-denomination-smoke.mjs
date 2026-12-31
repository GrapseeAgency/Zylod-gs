// Genuine cart and direct wallet debits, their original currency, recovery and read-only evidence. Disposable loopback only.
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
 const w=await db.wallets.upsert({where:{userId},create:{userId,balance:55.03,currency:'USD'},update:{balance:55.03,currency:'USD'}})
 const hold=await db.buyerPayouts.create({data:{userId,amount:35.01,status:'pending',method:'bank_transfer'}})
 const basket=await buyer('/api/cart',{productId:p.id,quantity:1});assert([200,201].includes(basket.s),JSON.stringify(basket.j))
 const line=await db.cartItems.findFirstOrThrow({where:{productId:p.id}})
 const common={shippingAddressId:address.d.id,expectedShippingAddressRevision:address.d.revision,acceptSeparateShipping:true,paymentMethod:'wallet'}
 const selected={...common,items:[{productId:p.id,quantity:1}],cartItemIds:[line.id]},direct={...common,productId:p.id,quantity:1}
 const paths=['/api/orders/reviewed-address','/api/orders/create-direct/reviewed-address'],bodies=[selected,direct],keys=[randomUUID(),randomUUID()]
 const send=(i,key=keys[i],body=bodies[i])=>buyer(paths[i],body,'POST',{'Idempotency-Key':key})
 const state=async()=>({wallet:await db.wallets.findUniqueOrThrow({where:{id:w.id},select:{currency:true,balance:true}}),hold:(await db.buyerPayouts.findUniqueOrThrow({where:{id:hold.id}})).status,stock:(await db.products.findUniqueOrThrow({where:{id:p.id}})).stockQuantity,cart:await db.cartItems.count(),orders:await db.orders.count(),payments:await db.payments.count(),ledger:await db.walletTransactions.count(),escrows:await db.escrowAccounts.count()})
 if(process.env.QA_WALLET_UNIT_BEFORE){for(let i=0;i<2;i++){const out=await send(i);assert.equal(out.s,201,JSON.stringify(out.j))};const before=await state();assert.equal(before.orders,2);assert.equal(before.wallet.currency,'USD');console.log('BASELINE: both actual BDT checkouts consumed a restored USD wallet balance nominally, marking two synthetic orders paid.')}
 else{
  for(const code of ['USD','']){await db.wallets.update({where:{id:w.id},data:{currency:code}});const before=await state();for(let i=0;i<2;i++){const result=await send(i);assert.equal(result.s,409,JSON.stringify(result.j));assert.equal(result.j.code,'wallet_currency_unsupported');assert(!Object.hasOwn(result.j,'walletBalance'))};assert.deepEqual(await state(),before)}
  await db.wallets.update({where:{id:w.id},data:{currency:'BDT',balance:45.01}})
  for(let i=0;i<2;i++){const short=await send(i);assert.equal(short.s,402);assert.equal(short.j.walletBalance,10)}
  await db.wallets.update({where:{id:w.id},data:{balance:55.03}})
  const receipts=[]
  for(let i=0;i<2;i++){const accepted=await send(i);assert.equal(accepted.s,201,JSON.stringify(accepted.j));receipts.push(accepted.d)}
  const posted=await state();assert.equal(posted.wallet.balance,35.01);assert.equal(posted.hold,'pending');assert.equal(posted.orders,2);assert.equal(posted.stock,18);assert.equal(posted.cart,0);assert.equal(posted.ledger,2);assert.equal(posted.payments,2)
  assert.deepEqual((await db.walletTransactions.findMany({orderBy:{createdAt:'asc'},select:{balanceAfter:true}})).map(x=>x.balanceAfter),[45.02,35.01])
  const records=await db.payments.findMany({where:{method:'wallet'},orderBy:{paidAt:'asc'}})
  assert.equal(records.length,2)
  const evidence=async(record,session=buyer)=>{
    const data=await session('/api/orders/'+record.orderId)
    assert.equal(data.s,200)
    return data.d.payments.find(x=>x.id===record.id)?.walletDebitEvidence??null
  }
  const postings=[]
  for(const record of records){
    const debit=await db.walletTransactions.findFirstOrThrow({where:{relatedEntityId:record.orderId,type:'payment'}})
    const proof={source:'wallet_ledger',walletTransactionId:debit.id,orderId:record.orderId,paymentId:record.id,amount:10.01,currency:'BDT',recordedAt:debit.createdAt.toISOString()}
    assert.equal(debit.orderDebitCurrency,'BDT');assert.equal(debit.amount,-10.01);assert.equal(debit.walletId,w.id)
    assert.equal(JSON.parse(record.gatewayResponse).currencyAtDebit,'BDT')
    const unchanged=await state();assert.deepEqual(await evidence(record),proof);assert.deepEqual(await state(),unchanged)
    assert.equal(await evidence(record,admin),null)
    const participating=await seller('/api/orders/'+record.orderId);assert.equal(participating.s,200);assert.deepEqual(participating.d.payments,[])
    assert.equal((await secondSeller('/api/orders/'+record.orderId)).s,403)
    postings.push({debit,proof})
  }
  // Each case represents a different restored-history state on this test DB. Viewing must not change it.
  const record=records[0],{debit,proof}=postings[0],gateway=JSON.parse(record.gatewayResponse)
  const restoreTx=data=>db.walletTransactions.update({where:{id:debit.id},data})
  const restorePay=data=>db.payments.update({where:{id:record.id},data})
  async function unknown(){
    const before=await state();assert.equal(await evidence(record),null);assert.deepEqual(await state(),before)
  }
  for(const response of [null,'{truncated',JSON.stringify({...gateway,currencyAtDebit:undefined}),JSON.stringify({...gateway,currencyAtDebit:'USD'}),JSON.stringify({...gateway,walletTransactionId:postings[1].debit.id})]){
    await restorePay({gatewayResponse:response});await unknown()
  }
  await restorePay({gatewayResponse:record.gatewayResponse})
  for(const [delta,undo] of [[{orderDebitCurrency:null},{orderDebitCurrency:'BDT'}],[{orderDebitCurrency:'USD'},{orderDebitCurrency:'BDT'}],[{amount:-10.02},{amount:-10.01}],[{amount:10.01},{amount:-10.01}],[{relatedEntityId:records[1].orderId},{relatedEntityId:record.orderId}],[{type:'refund'},{type:'payment'}]]){
    await restoreTx(delta);await unknown();await restoreTx(undo)
  }
  const supplierUser=await db.supplierProfiles.findUniqueOrThrow({where:{id:p.supplierId},select:{userId:true}})
  const otherWallet=await db.wallets.upsert({where:{userId:supplierUser.userId},create:{userId:supplierUser.userId,balance:0,currency:'BDT'},update:{}})
  await restoreTx({walletId:otherWallet.id});await unknown();await restoreTx({walletId:w.id})
  const extra=await db.walletTransactions.create({data:{walletId:w.id,type:'payment',relatedEntityId:record.orderId,orderDebitCurrency:'BDT',amount:-10.01,balanceAfter:debit.balanceAfter}})
  await unknown();await db.walletTransactions.delete({where:{id:extra.id}})
  const second=await db.payments.create({data:{orderId:record.orderId,method:'wallet',amount:10.01,status:'pending'}})
  await unknown();await db.payments.delete({where:{id:second.id}})
  await restorePay({status:'pending'});await unknown();await restorePay({status:'success'})
  // Even equal sub-poisha numbers are not an exact settled BDT amount.
  await restoreTx({amount:-10.011});await restorePay({amount:10.011});await unknown()
  await restoreTx({amount:-10.01});await restorePay({amount:10.01});assert.deepEqual(await evidence(record),proof)
  console.log('PASS buyer-only exact wallet debit on both real checkout paths; no proof from absent/malformed history, wrong currency, amount, owner, order or debit, duplicate entries, unconfirmed payment or material sub-poisha.')
  await db.wallets.update({where:{id:w.id},data:{currency:'USD'}})
  const after=await state();for(let i=0;i<2;i++){const replay=await send(i);assert.equal(replay.s,200,JSON.stringify(replay.j));assert.deepEqual(replay.d,receipts[i])};assert.deepEqual(await state(),after)
  for(let i=0;i<2;i++)assert.deepEqual(await evidence(records[i]),postings[i].proof)
  console.log('PASS actual selected cart and direct Buy Now rejected foreign/unknown wallet in full, with no ledger, escrow, order, payment, stock or cart change. BDT checkouts preserved the pending 35.01 hold and exact two 10.01 debits; historical same-key receipts remained unchanged after wallet denomination changed.')
 }
}finally{await db.$disconnect()}
