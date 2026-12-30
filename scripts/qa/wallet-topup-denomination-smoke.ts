import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {tmpdir} from 'node:os'
import {realpathSync} from 'node:fs'
import {sep} from 'node:path'
import {PrismaClient} from '@prisma/client'
import {creditVerifiedTopup} from '@/lib/payments/credit'
const db=new PrismaClient(), base=new URL(process.env.QA_BASE||''),file=(process.env.DATABASE_URL||'').slice(5)
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||base.protocol!=='http:'||!['localhost','127.0.0.1'].includes(base.hostname)||base.pathname!=='/'||base.search||base.hash||base.username||base.password||!file.startsWith(realpathSync(tmpdir())+sep)||realpathSync(file)!==file)throw Error('Run against a fresh local disposable database.')
async function request(p:string,token?:string,body?:unknown){const r=await fetch(base.origin+p,{method:body?'POST':'GET',headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});return {s:r.status,j:await r.json()}}
async function acct(userType:string){const r=await request('/api/auth/register',undefined,{email:randomUUID()+'@example.invalid',password:'Fixture!'+randomUUID(),authProvider:'email',fullName:'Synthetic wallet desk',userType,...(userType==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})});assert.equal(r.s,201);return r.j}
try{
 assert.equal(await db.walletTopups.count(),0)
 const admin=await acct('admin'),buyer=await acct('buyer'),userId=buyer.user.id
 const w=await db.wallets.upsert({where:{userId},create:{userId,currency:'USD',balance:40.25},update:{currency:'USD',balance:40.25}})
 const item=(c:string,p:string)=>db.walletTopups.create({data:{userId,currency:c,amount:10.25,reference:randomUUID(),provider:p,...(p==='sslcommerz'?{sessionId:randomUUID()}:{})}})
 const g=await item('BDT','sslcommerz'),m=await item('BDT','bank_transfer'),fakeTransfer='fixture-'+randomUUID()
 const gw=()=>creditVerifiedTopup({reference:g.reference,gatewayTrxId:fakeTransfer,providerDescription:'Synthetic already-verified posting fixture. No provider interaction.'})
 const decide=(id:string,action='verify')=>request('/api/admin/topups/'+id+'/verify',admin.token,{action})
 const snapshot=async()=>({wallet:await db.wallets.findUnique({where:{id:w.id},select:{balance:true,currency:true}}),claims:await db.walletTopups.findMany({orderBy:{id:'asc'},select:{id:true,status:true,creditedAt:true,gatewayTrxId:true}}),ledger:await db.walletTransactions.count(),audit:await db.auditLogs.count({where:{action:{in:['wallet_topup_credited','wallet_topup_verified','wallet_topup_rejected']}}}),notices:await db.notifications.count({where:{type:'payment'}})})
 if(process.env.QA_WALLET_TOPUP_BEFORE){assert.equal(await gw(),true);assert.equal((await decide(m.id)).s,200);const after=await snapshot();assert.deepEqual(after.wallet,{currency:'USD',balance:60.75});console.log('BASELINE: real internal gateway posting and authenticated manual review both added BDT to a USD wallet without conversion.');}
 else{
  let baseline=await snapshot();await assert.rejects(gw,/currenc|BDT/i);const fail=await decide(m.id);assert.equal(fail.s,409,JSON.stringify(fail.j));assert.equal(fail.j.code,'wallet_currency_unsupported');assert.deepEqual(await snapshot(),baseline)
  await db.wallets.update({where:{id:w.id},data:{currency:'BDT'}})
  const foreign=await item('USD','bank_transfer'),foreignGateway=await item('USD','sslcommerz');baseline=await snapshot();const refused=await decide(foreign.id);assert.equal(refused.s,409);assert.equal(refused.j.code,'topup_currency_unsupported');await assert.rejects(()=>creditVerifiedTopup({reference:foreignGateway.reference,gatewayTrxId:randomUUID(),providerDescription:'Synthetic verified posting only.'}),/BDT|currenc/i)
  assert.deepEqual(await snapshot(),baseline)
  assert.equal(await gw(),true);assert.equal(await gw(),false);baseline=await snapshot();await db.$executeRawUnsafe("CREATE TRIGGER synthetic_notice_unavailable BEFORE INSERT ON notifications WHEN NEW.type='payment' BEGIN SELECT RAISE(ABORT,'fixture unavailability'); END");assert.equal((await decide(m.id)).s,500);assert.deepEqual(await snapshot(),baseline);await db.$executeRawUnsafe('DROP TRIGGER synthetic_notice_unavailable');const ok=await decide(m.id);assert.equal(ok.s,200,JSON.stringify(ok.j));assert.equal(ok.j.data.newBalance,60.75)
  assert.equal((await decide(m.id)).s,409);const paid=await snapshot();assert.deepEqual(paid.wallet,{balance:60.75,currency:'BDT'});assert.equal(paid.ledger,2)
  const reject=await decide(foreign.id,'reject');assert.equal(reject.s,200);const notice=await db.notifications.findFirstOrThrow({where:{relatedEntityId:foreign.id}});assert(notice.body.includes('USD'));assert(!notice.body.includes('৳'))
  await db.wallets.update({where:{id:w.id},data:{currency:'USD'}});const historical=await snapshot();assert.equal(await gw(),false);assert.deepEqual(await snapshot(),historical)
  console.log('PASS real manual decision and internal verified topup posting rejected both foreign wallets and foreign claims without balance, audit, transaction, notification or status changes. Matching BDT posted exactly once; historical replay preserved; non-monetary rejection used the recorded currency. No external verification, real funds or gateway calls.')
 }
}finally{await db.$disconnect()}
