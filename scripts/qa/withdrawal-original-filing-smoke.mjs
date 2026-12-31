import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {realpathSync} from 'node:fs'
import {db} from '../../src/lib/db.ts'
import {createSession} from '../../src/lib/auth.ts'
const file=process.env.DATABASE_URL?.slice(5)
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!/^\/tmp\/zylod-withdrawal-receipt-[\w-]+\.sqlite$/.test(file||'')||realpathSync(file)!==file)throw Error('Requires new local-only withdrawal filing fixture')
if(process.argv.includes('--serve')){
 const {NextRequest}=await import('next/server'),{fileWithdrawalRequest,readWithdrawalRequest}=await import('../../src/lib/withdrawal-request-http.ts')
 const app=Bun.serve({hostname:'127.0.0.1',port:0,async fetch(req){
  const u=new URL(req.url),m=/^\/api\/(buyer\/withdrawals|wallet\/withdraw)(\/file|\/receipt)?$/.exec(u.pathname)
  if(!m)return new Response(null,{status:404})
  const rail=m[1]==='buyer/withdrawals'?'buyer':'supplier'
  const input=new NextRequest(req.url,{method:req.method,headers:req.headers,...(req.method==='POST'?{body:await req.text()}:{})})
  if(req.method==='GET'&&m[2]==='/receipt')return readWithdrawalRequest(input,rail)
  if(req.method==='POST'&&m[2]!=='/receipt')return fileWithdrawalRequest(input,rail,!!m[2])
  return new Response(null,{status:405})
 }})
 console.log(app.url.origin)
}else{
 const kids=[]
 async function boot(){
  const p=Bun.spawn([process.execPath,import.meta.path,'--serve'],{stdout:'pipe',stderr:'inherit',env:process.env});kids.push(p)
  const read=p.stdout.getReader();let line=''
  while(!line.includes('\n')){const r=await read.read();if(r.done)throw Error('Fixture server exited early');line+=new TextDecoder().decode(r.value)}
  const u=line.trim();assert.match(u,/^http:\/\/127\.0\.0\.1:\d+$/);return u
 }
 async function run(origin,rail,verb,t,k,body){
  const url=origin+rail+(verb==='read'?'/receipt':verb==='legacy'?'':'/file')
  const r=await fetch(url,{method:verb==='read'?'GET':'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+t,...(k?{'Idempotency-Key':k}:{})},...(verb==='read'?{}:{body:JSON.stringify(body)})});return {s:r.status,j:await r.json()}
 }
 try{
  assert.equal(await db.users.count(),0);const [a,b]=await Promise.all([boot(),boot()])
  const u=await db.users.create({data:{userType:'buyer',authProvider:'email'}})
  const second=await db.users.create({data:{userType:'buyer',authProvider:'email'}})
  await db.supplierProfiles.create({data:{userId:u.id,companyName:'Fixture mill',...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'fixture']))}})
  await db.wallets.create({data:{userId:u.id,balance:400.04,currency:'BDT'}})
  const t=await createSession(u.id),other=await createSession(second.id),key=randomUUID(),original=[]
  for(const [index,rail] of ['/api/buyer/withdrawals','/api/wallet/withdraw'].entries()){
   const body={amount:'৫০.০১',method:'bank',bankName:'Private fixture bank',accountNumber:'0000009073',holderName:'Synthetic receiver'}
   const missing=await run(b,rail,'read',t,key);assert.equal(missing.s,404);assert.equal(missing.j.code,'withdrawal_filing_not_found')
   assert.equal((await run(a,rail,'file',t,undefined,body)).s,400)
   assert.equal(await db.withdrawalRequestReceipts.count(),index)
   const responses=await Promise.all([run(a,rail,'file',t,key,body),run(b,rail,'file',t,key,body)])
   assert.deepEqual(responses.map(r=>r.s).sort(),[200,201],JSON.stringify(responses));assert.deepEqual(responses[0].j,responses[1].j)
   const receipt=responses[0].j;original.push({rail,body,receipt})
   assert.equal(receipt.data.onHoldAfter,50.01*(index+1));assert.equal(receipt.data.availableAfter,index===0?350.03:300.02);assert.equal(receipt.data.status,'pending')
   assert(!JSON.stringify(receipt).includes(body.accountNumber));assert(!JSON.stringify(receipt).includes(body.holderName))
   const conflict=await run(b,rail,'file',t,key,{...body,accountNumber:'0000007231'});assert.equal(conflict.s,409);assert.equal(conflict.j.code,'withdrawal_intent_changed')
   assert.equal((await run(b,rail,'read',other,key)).s,404)
   assert.equal(await db.withdrawalRequestReceipts.count(),index+1)
   assert.equal(await db.auditLogs.count(),index+1)
  }
  // Later refusal/changed denomination never turns the filing-time pending
  // receipt into a transfer; this fixture does not exercise a bank or operator.
  await db.buyerPayouts.updateMany({data:{status:'failed'}});await db.sellerPayouts.updateMany({data:{status:'failed'}})
  await db.wallets.update({where:{userId:u.id},data:{currency:'USD'}})
  const fresh=await createSession(u.id)
  for(const c of original){
   const read=await run(b,c.rail,'read',fresh,key);assert.equal(read.s,200);assert.deepEqual(read.j,c.receipt)
   const retry=await run(a,c.rail,'file',fresh,key,c.body);assert.equal(retry.s,200);assert.deepEqual(retry.j,c.receipt)
   const miss=await run(a,c.rail,'read',fresh,randomUUID());assert.equal(miss.s,404)
   const invalid=await run(a,c.rail,'file',fresh,randomUUID(),c.body);assert.equal(invalid.s,409);assert.equal(invalid.j.code,'wallet_currency_unsupported')
  }
  assert.equal(await db.buyerPayouts.count(),1);assert.equal(await db.sellerPayouts.count(),1);assert.equal(await db.auditLogs.count(),2)
  assert.equal(await db.walletTransactions.count(),0);assert.equal(await db.payments.count(),0)
  assert.equal((await db.wallets.findUnique({where:{userId:u.id}})).balance,400.04)
  console.log('PASS both original filing rails: two independent servers per same-key race, one hold + audit per rail, changed destination refused, unknown lookup read-only, distinct account, shared wallet holds, identical original after refusal and later currency change; zero transfers or ledger debits.')
 }finally{for(const p of kids)p.kill();await db.$disconnect()}
}
