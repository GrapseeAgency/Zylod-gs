/** No live network or financial data: a fresh, disposable DB, real authenticated GET handlers. */
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {join} from 'node:path'
const dir=mkdtempSync('/tmp/zylod-native-credit-');process.env.DATABASE_URL='file:'+join(dir,'qa.sqlite')
execFileSync('node',['node_modules/prisma/build/index.js','db','push','--skip-generate'],{env:process.env,stdio:'pipe'})
const [{db},{createSession},{NextRequest},score,limit]=await Promise.all([import('../../src/lib/db'),import('../../src/lib/auth'),import('next/server'),import('../../src/app/api/credits/score/route'),import('../../src/app/api/credits/limit/route')])
const tokens:Record<string,string>={};for(const [id,role] of [['buyer','buyer'],['other','buyer'],['supplier','supplier']]){await db.users.create({data:{id,userType:role,authProvider:'email'}});tokens[id]=await createSession(id)}
await db.creditLines.create({data:{id:'legacy-arrangement',buyerId:'buyer',supplierId:'supplier',creditLimit:23500.62,usedCredit:5000.01,availableCredit:18500.61,status:'active'}})
await db.wallets.create({data:{userId:'buyer',currency:'BDT',balance:1234.56}})
const before=JSON.stringify([await db.creditLines.findMany(),await db.wallets.findMany(),await db.orders.count(),await db.payments.count()])
const serve=process.argv.includes('--serve');const server=Bun.serve({hostname:'127.0.0.1',port:serve?3389:0,fetch(req){const u=new URL(req.url)
 if(req.method!=='GET')return new Response(null,{status:405})
 const r=new NextRequest(req);return u.pathname==='/api/credits/score'?score.GET(r):u.pathname==='/api/credits/limit'?limit.GET(r):new Response(null,{status:404})}})
try{
 for(const p of ['/api/credits/score','/api/credits/limit']){
  for(const actor of ['',...Object.keys(tokens)]){const res=await fetch(new URL(p,server.url),{headers:actor?{authorization:'Bearer '+tokens[actor]}:{}})
   assert.equal(res.status,actor?503:401);if(actor){const j=await res.json();assert.equal(j.code,'CREDIT_UNAVAILABLE');assert(!JSON.stringify(j).includes('23500.62'))}}
 }
 assert.equal(before,JSON.stringify([await db.creditLines.findMany(),await db.wallets.findMany(),await db.orders.count(),await db.payments.count()]))
 writeFileSync(join(dir,'actors.json'),JSON.stringify(tokens),{mode:0o600});console.log('PASS: guest login, three real accounts get unavailable; historic line and wallet untouched.');console.log('Disposable fixture:',dir);if(serve)await new Promise(()=>{})
}finally{server.stop(true);await db.$disconnect()}
