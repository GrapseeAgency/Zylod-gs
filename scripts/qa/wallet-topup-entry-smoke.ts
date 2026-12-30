import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {realpathSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {sep} from 'node:path'
import {NextRequest} from 'next/server'
import {PrismaClient} from '@prisma/client'
import {POST as initiate} from '@/app/api/wallet/topup/initiate/route'
const base=new URL(process.env.QA_BASE||''),file=(process.env.DATABASE_URL||'').slice(5)
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||base.protocol!=='http:'||!['localhost','127.0.0.1'].includes(base.hostname)||base.pathname!=='/'||base.search||base.hash||base.username||base.password||!file.startsWith(realpathSync(tmpdir())+sep)||realpathSync(file)!==file)throw Error('Fresh disposable loopback fixture required.')
const db=new PrismaClient(),localFetch=globalThis.fetch
let attemptedOutside=0
// This entry uses the genuine handler; unrelated/private external services
// are never contacted, even if a future regression tries to call one.
globalThis.fetch=Object.assign(async(input:RequestInfo|URL,init?:RequestInit)=>{const u=new URL(input instanceof Request?input.url:input.toString());if(u.origin!==base.origin){attemptedOutside++;throw Error('External traffic disabled in this fixture')};return localFetch(input,init)},localFetch)
try{
 const request=async(path:string,body:unknown,token?:string)=>{const r=await fetch(base.origin+path,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});return {s:r.status,j:await r.json()}}
 const login=await request('/api/auth/register',{email:randomUUID()+'@example.invalid',password:'Fixture!'+randomUUID(),authProvider:'email',fullName:'Synthetic receiving desk',userType:'buyer'});assert.equal(login.s,201)
 const {token,user}=login.j;const wallet=await db.wallets.upsert({where:{userId:user.id},create:{userId:user.id,balance:20,currency:'USD'},update:{balance:20,currency:'USD'}})
 const start=async(amount:unknown,method:string)=>{const r=await initiate(new NextRequest(base.origin+'/api/wallet/topup/initiate',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({method,amount})}));return {s:r.status,j:await r.json()}}
 const claim=(amount:unknown,ref:string)=>request('/api/wallet/topup',{amount,method:'bank_transfer',transactionReference:ref},token)
 const key=randomUUID(),rows=()=>db.walletTopups.count({where:{userId:user.id}})
 if(process.env.QA_WALLET_ENTRY_BEFORE){
  const odd=await claim(10.001,key);assert.equal(odd.s,201);assert.equal((await db.walletTopups.findUniqueOrThrow({where:{reference:key}})).amount,10.001)
  console.log('BASELINE: ordinary manual claim recorded an amount the verify writer cannot post; no provider invoked.')
 }else{
  for(const method of ['bKash','card']){const denied=await start('১০.২৫',method);assert.equal(denied.s,409,JSON.stringify(denied.j));assert.equal(denied.j.code,'wallet_currency_unsupported')}
  const never=await start('10.0000000000000000001','card');assert.equal(never.s,400);assert.equal(attemptedOutside,0);assert.equal(await rows(),0)
  for(const amount of [10.001,'10.000000000000001',[],true])assert.equal((await claim(amount,key)).s,400)
  await db.$executeRawUnsafe("CREATE TRIGGER fixture_audit_unavailable BEFORE INSERT ON auditLogs WHEN NEW.action='wallet_topup_claimed' BEGIN SELECT RAISE(ABORT,'fixture unavailable'); END")
  assert.equal((await claim('১০.২৫',key)).s,500);assert.equal(await rows(),0)
  await db.$executeRawUnsafe('DROP TRIGGER fixture_audit_unavailable')
  const real=await claim('১০.২৫',key);assert.equal(real.s,201);const saved=await db.walletTopups.findUniqueOrThrow({where:{reference:key}})
  assert.equal(saved.status,'pending');assert.equal(saved.amount,10.25);assert.equal(saved.currency,'BDT');assert.equal((await claim(10.25,key)).s,409)
  assert.equal(await db.auditLogs.count({where:{action:'wallet_topup_claimed',entityId:saved.id}}),1);assert.equal(await db.walletTransactions.count(),0)
  const unchanged=await db.wallets.findUniqueOrThrow({where:{id:wallet.id}});assert.equal(unchanged.balance,20);assert.equal(unchanged.currency,'USD')
  console.log('PASS actual authenticated start refused foreign wallet before contact lookup/provider invocation; precise BDT manual evidence stayed non-monetary and pending, third-decimal/invalid values refused, audit failure left no orphan claim and retry stored one claim. External request attempts: zero.')
 }
}finally{globalThis.fetch=localFetch;await db.$disconnect()}
