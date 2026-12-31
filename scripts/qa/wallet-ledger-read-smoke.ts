// Read-only application paths on a disposable SQLite fixture. These are not
// real deposits, transfers, provider events or payment approvals.
import assert from 'node:assert/strict'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
process.env.DATABASE_URL='file:'+join(mkdtempSync(join(tmpdir(),'zylod-ledger-read-')),'ledger.sqlite')
execFileSync('node',['node_modules/prisma/build/index.js','db','push','--skip-generate'],{stdio:'pipe',env:process.env})
const [{db},{createSession},{NextRequest},list,detail]=await Promise.all([import('../../src/lib/db'),import('../../src/lib/auth'),import('next/server'),import('../../src/app/api/wallet/transactions/route'),import('../../src/app/api/wallet/transactions/[id]/route')])
const emulator=process.argv.includes('--emulator')
let ready=false,breakOne=false
const server=Bun.serve({hostname:'127.0.0.1',port:emulator?3188:0,async fetch(req){
  const u=new URL(req.url),r=new NextRequest(req),p=u.pathname
  if(emulator && p==='/qa/wallet-ledger/unchanged' && req.method==='GET')return Response.json({tickets:await db.supportTickets.count(),postings:await db.walletTransactions.count()})
  if(p==='/health/wallet-ledger')return new Response(ready?'ready':'starting',{status:ready?200:503})
  if(emulator && p==='/api/payments/history')return (await import('../../src/app/api/payments/history/route')).GET(r)
  const record=emulator?p.match(/^\/api\/payments\/history\/([^/]+)$/)?.[1]:null
  if(record)return (await import('../../src/app/api/payments/history/[id]/route')).GET(r,{params:Promise.resolve({id:decodeURIComponent(record)})})
  if(emulator && p==='/api/auth/login' && req.method==='POST')return (await import('../../src/app/api/auth/login/route')).POST(r)
  if(emulator && p==='/api/profile/me')return (await import('../../src/app/api/profile/me/route')).GET(r)
  if(p==='/api/profile/language')return (await import('../../src/app/api/profile/language/route')).GET(r)
  if(emulator && p==='/qa/wallet-ledger/interrupt-read' && req.method==='POST'){breakOne=true;return new Response(null,{status:204})}
  if(p==='/api/wallet/transactions'){
    if(breakOne){breakOne=false;return Response.json({error:'Disposable read temporarily unavailable'},{status:503})}
    return list.GET(r)
  }
  const id=p.match(/^\/api\/wallet\/transactions\/([^/]+)$/)?.[1]
  return id?detail.GET(r,{params:Promise.resolve({id:decodeURIComponent(id)})}):new Response(null,{status:404})
}})
try{
  const owner=await db.users.create({data:{id:'ledger-buyer',userType:'buyer',authProvider:'email'}})
  const w=await db.wallets.create({data:{id:'ledger-wallet',userId:owner.id,currency:'BDT',balance:123.45}})
  const at=new Date('2026-06-10T18:00:00.000Z'), prior=new Date(+at-1)
  const prefix=(i:number)=>'qa-wallet-'+String(i).padStart(3,'0')
  await db.walletTransactions.createMany({data:Array.from({length:45},(_,i)=>({id:prefix(i+1),walletId:w.id,postingCurrency:'BDT',type:i%2?'payment':'refund',amount:i%2?-8.25:6.75,balanceAfter:200+i+.25,createdAt:at,description:'Recorded lot '+(i+1)}))})
  const record=async(id:string,type:string,amount:number,balanceAfter:number,description:string,relatedEntityId:string|null=null,createdAt=at)=>db.walletTransactions.create({data:{id,walletId:w.id,postingCurrency:id==='qa-unlinked'||id==='qa-unmatched'||id==='qa-b-SAME1234'?null:'BDT',orderDebitCurrency:id==='qa-b-SAME1234'?'BDT':null,type,amount,balanceAfter,description,relatedEntityId,createdAt}})
  const credit=await db.walletTopups.create({data:{id:'qa-topup',userId:owner.id,provider:'bank_transfer',reference:'QA-TOPUP-ONLY',amount:12.25,currency:'BDT',status:'credited'}})
  await record('qa-a-SAME1234','deposit',12.25,112.25,'Nagad word in a note is not evidence',credit.id)
  await record('qa-b-SAME1234','payment',-8.25,104,'bKash and bank in this memo do not establish a rail',null,prior)
  await record('qa-zero','adjustment',0,104,'Recorded zero amount')
  await record('qa-unlinked','withdrawal',-5,99,'Bank: historic note only')
  await record('qa-unmatched','deposit',12.25,112.26,'Different amount',credit.id)
  const payout=await db.buyerPayouts.create({data:{id:'qa-payout',userId:owner.id,method:'bank_transfer',destination:'০১২৩-৪৫৬৭-৮৯',amount:10,fee:0,status:'completed',reference:'QA-EXTERNAL-RECORD',processedAt:at}})
  await db.outboundTransferRecords.create({data:{id:'qa-attested',referenceKey:'qa-only',rail:'buyer_payout',ledgerEntryId:payout.id,beneficiaryUserId:owner.id,amount:10,method:'bank_transfer',reference:'QA-EXTERNAL-RECORD',statementLocator:'private-fixture-locator',settledAt:at,attestedById:'qa-operator'}})
  await record('qa-linked-payout','withdrawal',-10,89,'Posted withdrawal',payout.id)
  const currencyOwner=await db.users.create({data:{id:'foreign-ledger-buyer',userType:'buyer',authProvider:'email'}})
  const foreign=await db.wallets.create({data:{userId:currencyOwner.id,currency:'USD',balance:7.25}})
  await db.walletTransactions.create({data:{id:'qa-foreign',walletId:foreign.id,postingCurrency:'USD',type:'deposit',amount:7.25,balanceAfter:7.25}})
  // Restoration changed the current account currency; earlier entries must not follow it.
  await db.wallets.update({where:{id:w.id},data:{currency:'USD'}})
  await db.walletTransactions.update({where:{id:prefix(10)},data:{postingCurrency:'USD',orderDebitCurrency:'BDT'}})
  const token=await createSession(owner.id),other=await createSession(currencyOwner.id)
  const read=async(path:string,login=token)=>{const r=await fetch(new URL(path,server.url),{headers:{Authorization:'Bearer '+login}});return {code:r.status,body:await r.json()}}
  const base='/api/wallet/transactions',readEntry=async(id:string)=>(await read(base+'/'+id)).body.data
  const before=async()=>JSON.stringify(await Promise.all([db.wallets.findMany({orderBy:{id:'asc'}}),db.walletTransactions.findMany({orderBy:{id:'asc'}}),db.outboundTransferRecords.findMany(),db.walletTopups.findMany(),db.buyerPayouts.findMany()]))
  const frozen=await before(),first=(await read(base+'?paging=cursor&limit=20')).body.data
  assert.equal(first.total,51);assert.equal(first.transactions.length,20)
  const after=(p:any)=>'&cursor='+encodeURIComponent(p.nextCursor)+'&before='+encodeURIComponent(p.nextBefore)
  const second=(await read(base+'?paging=cursor&limit=20'+after(first))).body.data
  const third=(await read(base+'?paging=cursor&limit=20'+after(second))).body.data
  const ids=[...first.transactions,...second.transactions,...third.transactions].map((x:any)=>x.id)
  assert.equal(new Set(ids).size,51);assert.equal(third.hasMore,false)
  const late=(await read(base+'?paging=cursor&from=2026-06-11&to=2026-06-11&direction=debit&search=qa-b-SAME1234')).body.data
  assert.equal(late.total,0)
  const early=(await read(base+'?paging=cursor&from=2026-06-10&to=2026-06-10&direction=debit&search=SAME1234')).body.data
  assert.deepEqual(early.transactions.map((x:any)=>x.id),['qa-b-SAME1234'])
  const one=await readEntry('qa-a-SAME1234'),two=await readEntry('qa-b-SAME1234')
  assert.notEqual(one.referenceNumber,two.referenceNumber);assert.equal(two.referenceNumber,two.id)
  assert.equal(one.paymentMethod,'bank_transfer');assert.equal(one.evidence.basis,'credited_topup')
  assert.equal(two.amount,-8.25);assert.equal(two.balanceAfter,104);assert.equal(two.status,'recorded');assert.equal(two.fee,null);assert.equal(two.paymentMethod,null)
  assert.equal((await readEntry('qa-zero')).direction,'zero')
  assert.equal((await readEntry('qa-unlinked')).evidence.basis,'wallet_record_only')
  assert.equal((await readEntry('qa-unmatched')).paymentMethod,null)
  assert.equal((await readEntry('qa-unmatched')).currency,null);assert.equal((await readEntry('qa-unmatched')).evidence.basis,'wallet_record_only')
  assert.equal((await readEntry(prefix(10))).currencySource,'conflicting');assert.equal((await readEntry(prefix(10))).currency,null)
  assert.equal(first.currency,'USD');assert.equal(first.currencyScope,'current_wallet_only');assert.equal(two.currency,'BDT');assert.equal(two.currencySource,'order_debit');assert.equal(one.currencySource,'posting')
  assert.equal([...first.transactions,...second.transactions,...third.transactions].find(r=>r.id==='qa-unmatched').currency,null)
  const linked=await readEntry('qa-linked-payout');assert.equal(linked.evidence.basis,'operator_attested_payout');assert.equal(linked.evidence.maskedBeneficiary,'•••• 6789');assert.equal(linked.fee,0)
  assert(!JSON.stringify(linked).includes('private-fixture-locator')&&!JSON.stringify(linked).includes('০১২৩-৪৫৬৭-৮৯'))
  const usd=(await read(base+'/qa-foreign',other)).body.data;assert.equal(usd.currency,'USD');assert.equal(usd.amount,7.25)
  assert.equal((await read(base+'?paging=cursor&from=2026-02-30')).code,400);assert.equal((await read(base+'?paging=cursor&cursor=no-before')).code,400)
  assert.equal((await read(base+'/qa-not-on-this-book')).code,404);assert.equal(await before(),frozen)
  console.log('PASS 51 actual signed postings 20+20+11; Dhaka midnight search/type/sign; distinct whole IDs; exact 8.25 debit and 104 balance; zero is neutral; only corroborated topup and masked attested payout; foreign USD; immutable fixture.')
  if(process.argv.includes('--browser'))await (await import('./wallet-ledger-read-browser')).run({db,origin:server.url.origin,buyerToken:token,foreignToken:other})
  if(process.argv.includes('--jvm')){
    const cp=process.env.QA_WALLET_KOTLIN_CP;assert(cp)
    const j=Bun.spawn(['java','-cp',cp,'com.zylod.wholesale.ui.finance.LedgerLiveKt'],{env:{...process.env,QA_NATIVE_ORIGIN:server.url.origin,QA_NATIVE_SELLER:token},stdout:'inherit',stderr:'inherit'})
    assert.equal(await j.exited,0)
  }
  if(emulator){
    const order=await db.orders.create({data:{id:'device-pay-order',orderNumber:'BOOK-ORDER-12',buyerId:owner.id,paymentStatus:'paid',totalAmount:15}})
    await db.payments.create({data:{id:'device-pending-9',orderId:order.id,status:'pending',amount:5.25,method:'bank_transfer',transactionId:'SYNTHETIC-REMIT-9'}})
    await db.payments.create({data:{id:'device-success-15',orderId:order.id,status:'success',amount:15,method:'wallet',paidAt:new Date('2026-06-11T00:01:00Z')}})
    // An actual native user must be able to reach the first older
    // procurement record, not merely filter one of two easy seed entries.
    for(let i=1;i<=43;i++){
      const n=String(i).padStart(3,'0')
      const o=await db.orders.create({data:{id:'wallet-register-old-'+n,orderNumber:'REGISTER-'+n,buyerId:owner.id,paymentStatus:'paid',totalAmount:1}})
      await db.payments.create({data:{id:'wallet-payment-old-'+n,orderId:o.id,status:'success',amount:1,method:'wallet',paidAt:new Date('2025-06-10T00:00:00Z')}})
    }
    await db.users.update({where:{id:owner.id},data:{email:'wallet-ledger@example.invalid',isEmailVerified:true,passwordHash:await (await import('bcryptjs')).default.hash('DisposableWalletOnly-5!',10)}})
    ready=true;await new Promise<void>(finish=>{const timer=setTimeout(finish,20*60000);process.once('SIGTERM',()=>{clearTimeout(timer);finish()})})
  }
} finally{server.stop();await db.$disconnect()}
