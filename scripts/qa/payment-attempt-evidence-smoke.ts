// Isolated loopback HTTP + disposable restored records. Never submits a payment.
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
const dir=mkdtempSync('/tmp/zylod-attempt-evidence-')
process.env.DATABASE_URL='file:'+join(dir,'fixture.sqlite')
execFileSync('node',['node_modules/prisma/build/index.js','db','push','--skip-generate'],{env:process.env,stdio:'pipe'})
const [{db},{createSession},{NextRequest},{listAttempts,attemptDetail}]=await Promise.all([import('../../src/lib/db'),import('../../src/lib/auth'),import('next/server'),import('../../src/lib/payment-attempts')])
const listen=process.argv.includes('--serve')
const server=Bun.serve({hostname:'127.0.0.1',port:listen?3377:0,fetch(req){
 const r=new NextRequest(req),p=r.nextUrl.pathname
 if(req.method!=='GET')return new Response(null,{status:405})
 if(p==='/api/payments/attempts')return listAttempts(r)
 if(p==='/api/payments/pending'||p==='/api/payments/failed')return listAttempts(r,p.endsWith('pending')?'pending':'failed')
 if(p.startsWith('/api/payments/attempts/'))return attemptDetail(r,decodeURIComponent(p.split('/').at(-1)!))
 return new Response(null,{status:404})
}})
try{
 const us=await Promise.all(['owner','another','supplier'].map(id=>db.users.create({data:{id,userType:id==='supplier'?'supplier':'buyer',authProvider:'email'}})))
 for(const owner of ['owner','another'])await db.orders.create({data:{id:'po-'+owner,orderNumber:'ATTEMPT-'+owner,buyerId:owner,totalAmount:41,paymentStatus:'paid'}})
 const add=(id:string,status='pending',transactionId:string|null=null,gatewayResponse:string|null=null,orderId='po-owner')=>db.payments.create({data:{id,orderId,status,method:'bank_transfer',amount:7.25,transactionId,gatewayResponse}})
 for(let i=0;i<53;i++)await add('row-'+String(i).padStart(3,'0'))
 const time='2026-12-12T11:00:00.000Z',submitted=JSON.stringify({submittedAt:time,senderNumber:'PRIVATE-SENDER',note:'private fixture'})
 await add('rep','pending','original-reference',submitted);await add('undated','failed','old-redacted',JSON.stringify({message:'private source detail'}));await add('gw','failed','gateway-marker','Verified gateway event');await add('others','failed','other','Verified gateway event','po-another')
 await db.subOrders.create({data:{orderId:'po-owner',supplierId:'supplier',subtotal:41}})
 const tokens=Object.fromEntries(await Promise.all(us.map(async u=>[u.id,await createSession(u.id)])))
 const get=async(path:string,owner='owner')=>{const r=await fetch(new URL(path,server.url),{headers:owner?{Authorization:'Bearer '+tokens[owner]}:{}});return {code:r.status,j:await r.json()}}
 const prefix='/api/payments/attempts',a=await get(prefix+'?view=pending&limit=7'),all=a.j.data.map((r:any)=>r.id)
 assert.equal(a.j.meta.total,54);assert.equal(a.j.data.length,7)
 let c=a.j.meta.nextCursor
 const dead=all.at(-1);await db.payments.delete({where:{id:dead}})
 while(c){const page=await get(prefix+'?view=pending&limit=7&cursor='+c);all.push(...page.j.data.map((r:any)=>r.id));c=page.j.meta.nextCursor}
 assert.equal(new Set(all).size,54);assert.equal(all.length,54)
 assert.equal((await get(prefix+'?view=failed&cursor='+a.j.meta.nextCursor)).code,400)
 assert.equal((await get(prefix+'?view=failed','')).code,401);assert.equal((await get(prefix+'?view=failed','supplier')).j.meta.total,0)
 const raw=JSON.stringify(await db.payments.findMany({orderBy:{id:'asc'}})),old=await get(prefix+'/rep?orderId=po-owner')
 assert.equal(old.j.data.submittedAt,time);assert.equal(old.j.data.evidenceState,'manual_report_waiting_review');assert(!JSON.stringify(old.j).includes('PRIVATE-SENDER'));assert.equal(old.j.data.paidAt,null)
 const missing=await get(prefix+'/row-000');assert.equal(missing.j.data.evidenceState,'no_reference_recorded')
 const fail=await get('/api/payments/failed');assert.equal(fail.j.data.length,2);assert(!JSON.stringify(fail.j).includes('private source detail'));assert.equal(fail.j.data.find((x:any)=>x.id==='gw').evidenceState,'gateway_failure_recorded');assert.equal(fail.j.data.find((x:any)=>x.id==='undated').evidenceState,'failure_source_unconfirmed')
 for(const x of fail.j.data)assert.deepEqual([x.bankDeclineReason,x.automaticRetryAllowed,x.providerFinalityConfirmed,x.chargeInitiated],[null,false,false,false])
 for(const [path,who] of [[prefix+'/others','owner'],[prefix+'/rep','another'],[prefix+'/rep?orderId=po-another','owner']])assert.equal((await get(path,who)).code,404)
 assert.equal(JSON.stringify(await db.payments.findMany({orderBy:{id:'asc'}})),raw)
 await db.payments.update({where:{id:'rep'},data:{status:'failed',gatewayResponse:JSON.stringify({submittedAt:time,verification:{action:'reject',actorType:'seller',at:time,note:'private operator note'}})}})
 const changed=await get(prefix+'/rep?orderId=po-owner');assert.equal(changed.j.data.evidenceState,'manual_report_rejected');assert.equal(changed.j.data.reviewedAt,time);assert.equal(changed.j.data.orderStatus,'paid')
 assert.equal((await get('/api/payments/pending?orderId=po-another')).j.meta.total,0)
 assert.equal(await db.orders.count(),2);assert.equal(await db.walletTransactions.count(),0)
 console.log('PASS: 54 pending rows across deleted cursor; manual, undated and gateway failure evidence; same record after status change; guest, buyer and supplier scopes; no payment initiated.')
 if(listen){const path=join(dir,'actors.json');writeFileSync(path,JSON.stringify(tokens),{mode:0o600});console.log('Disposable actors:',path);await new Promise(()=>{})}
}finally{server.stop(true);await db.$disconnect()}
