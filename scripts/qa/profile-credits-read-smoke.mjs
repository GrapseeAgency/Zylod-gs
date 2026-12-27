// Ordinary profile credits read on a newly registered local account; explicit wallet initialization remains separate.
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
function session(origin=base.origin){let token='';return async(path,body,method=body===undefined?'GET':'POST',extra={})=>{const r=await fetch(origin+path,{method,headers:{...extra,...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(95000)});const j=await r.json().catch(()=>({}));if(typeof j.token==='string')token=j.token;return {s:r.status,j,d:j.data??j}}}
const buyer=session(),otherBuyer=session()
async function register(role,ss,suffix){const email=role+'-'+suffix+'-'+tag+'@example.invalid';const r=await ss('/api/auth/register',{email,password:pw,authProvider:'email',userType:role,fullName:'Disposable '+suffix,businessName:'Disposable QA',...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})});assert.equal(r.s,201,JSON.stringify(r.j));assert.equal((await ss('/api/auth/login',{email,password:pw})).s,200)}
try{
 await register('buyer',buyer,'fresh')
 await register('buyer',otherBuyer,'existing')
 const identity=async suffix=>db.users.findUniqueOrThrow({where:{email:'buyer-'+suffix+'-'+tag+'@example.invalid'}})
 const user=await identity('fresh'),other=await identity('existing')
 assert.equal(await db.wallets.count({where:{userId:user.id}}),0)
 assert.equal(await db.wallets.count({where:{userId:other.id}}),0)
 const secondary=process.env.QA_PROFILE_CREDITS_SECONDARY_BASE
 let peer=buyer
 if(secondary){
  const u=new URL(secondary);assert(u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname)&&u.origin!==base.origin&&!u.username&&!u.password&&!u.search&&!u.hash)
  peer=session(u.origin);assert.equal((await peer('/api/auth/login',{email:user.email,password:pw})).s,200)
 }
 const credits=ss=>ss('/api/profile/credits')
 const first=await Promise.all([credits(buyer),credits(peer)])
 const explicit=await otherBuyer('/api/wallet',{});assert.equal(explicit.s,200,JSON.stringify(explicit.j))
 const existingBefore=await db.wallets.findUniqueOrThrow({where:{userId:other.id}})
 const existingRead=await credits(otherBuyer)
 const existingAfter=await db.wallets.findUniqueOrThrow({where:{userId:other.id}})
 assert.equal(existingRead.s,200)
 assert.equal(existingRead.d.balance,0)
 assert.equal(existingBefore.id,explicit.d.id)
 const freshRows=await db.wallets.findMany({where:{userId:user.id}})
 if(process.env.QA_EXPECT_OLD_PROFILE_CREDITS==='1'){
  check('normal first profile credits GET creates an unrequested zero wallet row; concurrent ordinary reads may collide on the same unique initialization',first.some(r=>r.s===200)&&freshRows.length===1&&freshRows[0].balance===0&&await db.walletTransactions.count()===0,first.map(r=>r.s))
  check('existing explicit wallet POST is the established separate initialization write and credits shape contains no wallet identity',existingBefore.id===existingAfter.id&&existingRead.d.history.length===0&&!Object.hasOwn(existingRead.d,'id')&&await db.walletTransactions.count()===0)
  console.log('BASELINE TALLY',checks.length,'passed')
 }else{
  const zeros=r=>r.s===200&&r.d.balance===0&&r.d.totalEarned===0&&r.d.totalUsed===0&&r.d.currency==='BDT'&&r.d.history.length===0
  check('both independent ordinary first profile reads return identical zero projection without creating a wallet or transaction',first.every(zeros)&&freshRows.length===0&&await db.walletTransactions.count()===0,first.map(r=>r.s))
  const repeated=await credits(buyer)
  check('repeat normal profile read also stays read-only until an explicit wallet initialization',zeros(repeated)&&await db.wallets.count({where:{userId:user.id}})===0)
  const create=await buyer('/api/wallet',{});assert.equal(create.s,200,JSON.stringify(create.j))
  const registered=await db.wallets.findUniqueOrThrow({where:{userId:user.id}}),afterCreate=await credits(buyer)
  check('existing explicit wallet POST remains authoritative and profile credits reads the same initialized zero wallet without mutation',registered.id===create.d.id&&zeros(afterCreate)&&await db.wallets.count({where:{userId:user.id}})===1&&await db.walletTransactions.count()===0&&existingBefore.updatedAt.toISOString()===existingAfter.updatedAt.toISOString())
  // Explicitly seeded disposable historical ledger records used only to
  // verify the unchanged existing read projection. No real funds, provider,
  // payment, top-up, deposit or withdrawal operation occurs.
  await db.wallets.update({where:{id:existingBefore.id},data:{balance:90}})
  const t=new Date()
  await db.walletTransactions.createMany({data:[
    {walletId:existingBefore.id,type:'deposit',amount:100,balanceAfter:100,description:'Synthetic historical deposit row',createdAt:new Date(t.getTime()-1000)},
    {walletId:existingBefore.id,type:'payment',amount:-10,balanceAfter:90,description:'Synthetic historical payment row',createdAt:t}
  ]})
  const snapshot=async()=>JSON.stringify({wallets:await db.wallets.findMany({orderBy:{id:'asc'}}),transactions:await db.walletTransactions.findMany({orderBy:{id:'asc'}}),payments:await db.payments.count(),refunds:await db.refunds.count()})
  const before=await snapshot(),history=await credits(otherBuyer),again=await credits(otherBuyer)
  check('previous existing stored history and balance project unchanged, no numerical/credit policy or records changed by reads',history.s===200&&history.d.balance===90&&history.d.totalEarned===100&&history.d.totalUsed===10&&history.d.history.length===2&&history.d.history[0].amount===-10&&history.d.history[1].amount===100&&JSON.stringify(history.d)===JSON.stringify(again.d)&&await snapshot()===before&&await db.payments.count()===0&&await db.refunds.count()===0)
  console.log('TALLY',checks.length,'passed',secondary?'with independent application processes':'')
 }
}catch(error){console.error('PROFILE CREDITS READ STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
