import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {realpathSync} from 'node:fs'
import {db} from '../../src/lib/db.ts'
import {createSession} from '../../src/lib/auth.ts'
const file=process.env.DATABASE_URL?.slice(5)
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!/^\/tmp\/zylod-bank-filing-[\w-]+\.sqlite$/.test(file||'')||realpathSync(file)!==file)throw Error('Fresh explicitly disposable bank filing fixture required')
if(process.argv.includes('--serve')){
 const {NextRequest}=await import('next/server'),server=await import('../../src/app/api/bank-accounts/route.ts'),writer=await import('../../src/app/api/bank-accounts/file/route.ts'),reader=await import('../../src/app/api/bank-accounts/receipt/route.ts'),entry=await import('../../src/app/api/bank-accounts/[id]/route.ts')
 const app=Bun.serve({hostname:'127.0.0.1',port:0,async fetch(r){
  const path=new URL(r.url).pathname.replace('/api/bank-accounts',''),method=r.method
  const req=new NextRequest(r.url,{method,headers:r.headers,...(['POST','PATCH'].includes(method)?{body:await r.text()}:{})})
  if(path==='/receipt'&&method==='GET')return reader.GET(req)
  if(path==='/file'&&method==='POST')return writer.POST(req)
  if(path===''&&method==='GET')return server.GET(req)
  if(path===''&&method==='POST')return server.POST(req)
  if(path!=='/file'&&path!=='/receipt'&&path.startsWith('/')&&['DELETE','PATCH'].includes(method))return entry[method](req,{params:Promise.resolve({id:path.slice(1)})})
  return new Response(null,{status:405})
 }});console.log(app.url.origin)
}else{
 const kids=[]
 async function boot(){
  const p=Bun.spawn([process.execPath,import.meta.path,'--serve'],{stdout:'pipe',stderr:'inherit',env:process.env});kids.push(p)
  const stream=p.stdout.getReader();let line=''
  while(!line.includes('\n')){const v=await stream.read();if(v.done)throw Error('Local handler failed to start');line+=new TextDecoder().decode(v.value)}
  const u=line.trim();assert.match(u,/^http:\/\/127\.0\.0\.1:\d+$/);return u
 }
 async function request(base,path,method,token,key,body){
  const r=await fetch(base+'/api/bank-accounts'+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',...(key?{'Idempotency-Key':key}:{})},...(body?{body:JSON.stringify(body)}:{})});return {s:r.status,j:await r.json(),cache:r.headers.get('cache-control')}
 }
 try{
  assert.equal(await db.users.count(),0)
  const all=process.env.QA_ORIGINS?.split(',')??await Promise.all([boot(),boot()]);assert.equal(all.length,2);for(const s of all)assert.match(s,/^http:\/\/127\.0\.0\.1:\d+$/)
  const [a,b]=all,u=await db.users.create({data:{userType:'buyer',authProvider:'email'}}),other=await db.users.create({data:{userType:'supplier',authProvider:'email'}}),t=await createSession(u.id),otherT=await createSession(other.id)
  const key=randomUUID(),draft={bankName:'Local fixture bank',accountNumber:'00000019073',accountHolderName:'First synthetic beneficiary',branchName:'First synthetic branch',routingNumber:'038001234',isDefault:true}
  const missing=await request(a,'/receipt','GET',t,key);assert.equal(missing.s,404);assert.equal(missing.j.code,'BANK_REFERENCE_FILING_NOT_FOUND')
  assert.equal((await request(b,'/file','POST',t,null,draft)).s,400)
  assert.equal(await db.paymentMethods.count(),0);assert.equal(await db.bankReferenceFilingReceipts.count(),0)
  const results=await Promise.all([request(a,'/file','POST',t,key,draft),request(b,'/file','POST',t,key,draft)])
  assert.deepEqual(results.map(r=>r.s).sort(),[200,201],JSON.stringify(results));assert.deepEqual(results[0].j,results[1].j)
  const original=results[0].j,first=original.data;assert.equal(original.created,true);assert.equal(first.preferredAtFiling,true);assert.equal(first.accountNumber,'•••• 9073');assert.equal(first.last4,'9073')
  assert.equal(first.verified,false);assert.equal(first.verification,'not_recorded');assert.equal(first.settlementAuthorized,false);assert.equal(first.usableForCheckout,false)
  assert(Number.isFinite(Date.parse(first.createdAt))&&Number.isFinite(Date.parse(first.filedAt)))
  const stored=await db.bankReferenceFilingReceipts.findFirstOrThrow()
  for(const value of [draft.accountNumber,draft.accountHolderName,draft.branchName,draft.routingNumber]){assert(!stored.receipt.includes(value));assert(!JSON.stringify(original).includes(value))}
  assert.equal(await db.paymentMethods.count(),1);assert.equal(await db.auditLogs.count(),1)
  const secondary={...draft,accountNumber:'00000029073'},second=(await request(a,'','POST',t,null,secondary)).j
  assert.equal(second.created,true);assert.notEqual(second.data.id,first.id);assert.equal(second.data.last4,'9073');assert.equal(second.data.accountHolderName,draft.accountHolderName)
  const fresh=await createSession(u.id),matched=await request(b,'/file','POST',fresh,randomUUID(),{...draft,isDefault:false})
  assert.equal(matched.s,201);assert.equal(matched.j.created,false);assert.equal(matched.j.data.id,first.id);assert.equal(matched.j.data.preferredAtFiling,false)
  const mod=await request(b,'/file','POST',fresh,key,{...draft,isDefault:false});assert.equal(mod.s,409);assert.equal(mod.j.code,'BANK_REFERENCE_INTENT_CHANGED')
  const changedDest=await request(b,'/file','POST',fresh,key,secondary);assert.equal(changedDest.s,409)
  assert.equal((await request(a,'/receipt','GET',otherT,key)).s,404)
  // A server-side historic correction is simulated here, not a claim that
  // there is an account-edit feature. Then remove through the genuine owner API.
  await db.paymentMethods.update({where:{id:first.id},data:{label:'Later fixture name',holderName:'Later holder'}})
  assert.deepEqual((await request(a,'/receipt','GET',fresh,key)).j,original)
  assert.equal((await request(b,'/'+first.id,'DELETE',fresh)).s,200)
  const afterAudit=await db.auditLogs.count()
  for(const verb of ['read','submit']){
   const r=await request(b,verb==='read'?'/receipt':'/file',verb==='read'?'GET':'POST',fresh,key,verb==='read'?null:draft)
   assert.equal(r.s,200);assert.deepEqual(r.j,original);assert.match(r.cache,/no-store/)
  }
  const live=(await request(a,'','GET',fresh)).j.data;assert.equal(live.length,1);assert.equal(live[0].id,second.data.id);assert.equal(live[0].isDefault,true)
  assert.equal(await db.auditLogs.count(),afterAudit);assert.equal(await db.wallets.count(),0);assert.equal(await db.walletTransactions.count(),0);assert.equal(await db.buyerPayouts.count(),0);assert.equal(await db.payments.count(),0)
  console.log('PASS independent servers: unknown key never saved, identical concurrent commands produced one reference/audit, two same-suffix accounts stayed distinct, original masked acknowledgement survived corrected name/preference/removal; matched-existing filing changed no preference; mismatched terms and other owner returned no receipt. No settlement or financial effects.')
 }finally{for(const p of kids)p.kill();await db.$disconnect()}
}
