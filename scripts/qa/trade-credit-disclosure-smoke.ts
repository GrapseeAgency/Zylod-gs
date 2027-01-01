// Real owner sessions; old financial arrangements remain untouched. No lender or external call.
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
const dir=mkdtempSync('/tmp/zylod-credit-disclosure-');process.env.DATABASE_URL='file:'+dir+'/fixture.sqlite'
execFileSync('node',['node_modules/prisma/build/index.js','db','push','--skip-generate'],{env:process.env,stdio:'pipe'})
const [{db},{createSession},{NextRequest},score,limit]=await Promise.all([import('../../src/lib/db'),import('../../src/lib/auth'),import('next/server'),import('../../src/app/api/credits/score/route'),import('../../src/app/api/credits/limit/route')])
const serve=process.argv.includes('--serve'),server=Bun.serve({hostname:'127.0.0.1',port:serve?3390:0,fetch(req){const u=new URL(req.url),next=new NextRequest(req);if(u.pathname==='/api/credits/score'&&req.method==='GET')return score.GET(next);if(u.pathname==='/api/credits/limit'&&['GET','POST'].includes(req.method))return req.method==='GET'?limit.GET(next):limit.POST(next);return new Response(null,{status:404})}})
try{
 const actors:Record<string,string>={}
 for(const id of ['old-owner','new-owner']){await db.users.create({data:{id,authProvider:'email',userType:'buyer'}});actors[id]=await createSession(id)}
 await db.creditLines.create({data:{buyerId:'old-owner',creditLimit:97543.21,availableCredit:86542.1,usedCredit:11001.11,interestRate:8,status:'active'}})
 const before=async()=>JSON.stringify([await db.creditLines.findMany(),await db.orders.count(),await db.wallets.count(),await db.auditLogs.count(),await db.supportTickets.count()])
 const baseline=await before()
 for(const actor of ['',...Object.keys(actors)])for(const [name,method] of [['score','GET'],['limit','GET'],['limit','POST']]){
  const r=await fetch(new URL('/api/credits/'+name,server.url),{method,headers:actor?{Authorization:'Bearer '+actors[actor]}:{},...(method==='POST'?{body:'synthetic increase request; must not be collected'}:{})})
  const j=await r.json();assert.equal(r.headers.get('cache-control'),'private, no-store')
  if(!actor){assert.equal(r.status,401);assert(!j.data);continue}
  assert.equal(r.status,503);assert.equal(j.code,'CREDIT_UNAVAILABLE');assert.equal(j.data.ownerId,actor);assert.equal(j.data.capability,name);assert.equal(j.data.applicationAccepted,false);assert.equal(j.data.checkoutAuthorized,false)
  for(const field of ['provider','source','consent','asOf',...(name==='score'?['score','eligibility','repaymentHistory']:['approvedLimit','used','reserved','available','currency','terms','facility'])])assert.equal(j.data[field],null,field)
  assert(!JSON.stringify(j).includes('97543'));assert.equal(await before(),baseline)
 }
 writeFileSync(dir+'/actors.json',JSON.stringify(actors),{mode:0o600});console.log('PASS: two independent owner sessions and guest; all GET/POST status distinctions; historical line not changed, disclosed or offered to either owner; zero orders, wallet, support or credit filing.');console.log('Disposable fixture:',dir)
 if(serve)await new Promise(()=>{})
}finally{server.stop(true);await db.$disconnect()}
