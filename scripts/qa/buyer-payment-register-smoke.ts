// No payments, purchases or tickets are submitted. Seeded rows represent a
// restored register; account history is read through actual GET handlers.
import assert from 'node:assert/strict'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
process.env.DATABASE_URL='file:'+join(mkdtempSync(join(tmpdir(),'zylod-payment-register-')),'fixture.sqlite')
execFileSync('node',['node_modules/prisma/build/index.js','db','push','--skip-generate'],{env:process.env,stdio:'pipe'})
const [{db},{createSession},{NextRequest},list,detail]=await Promise.all([import('../../src/lib/db'),import('../../src/lib/auth'),import('next/server'),import('../../src/app/api/payments/history/route'),import('../../src/app/api/payments/history/[id]/route')])
const base='/api/payments/history',wanted=process.argv.includes('--emulator')
let ready=false
const server=Bun.serve({hostname:'127.0.0.1',port:wanted?3189:0,async fetch(req){
 const u=new URL(req.url),r=new NextRequest(req)
 if(u.pathname==='/health/payments-register')return new Response(ready?'ready':'starting',{status:ready?200:503})
 if(wanted&&u.pathname==='/api/auth/login'&&req.method==='POST')return (await import('../../src/app/api/auth/login/route')).POST(r)
 if(u.pathname==='/api/profile/language')return (await import('../../src/app/api/profile/language/route')).GET(r)
 if(wanted&&u.pathname==='/api/profile/me')return (await import('../../src/app/api/profile/me/route')).GET(r)
 if(u.pathname===base)return list.GET(r)
 const id=u.pathname.match(/^\/api\/payments\/history\/([^/]+)$/)?.[1]
 return id?detail.GET(r,{params:Promise.resolve({id:decodeURIComponent(id)})}):new Response(null,{status:404})
}})
try{
 const user=await db.users.create({data:{id:'payment-history-buyer',userType:'supplier',authProvider:'email'}})
 const order=await db.orders.create({data:{id:'registered-order',orderNumber:'ORDER-REG-17',buyerId:user.id,paymentStatus:'partial',totalAmount:42.25}})
 const paid=await db.orders.create({data:{id:'paid-order',orderNumber:'ORDER-HIST-27',buyerId:user.id,paymentStatus:'paid',totalAmount:15}})
 const complete=new Date('2026-06-10T18:00:00.000Z'),early=new Date(+complete-1)
 for(let i=0;i<51;i++)await db.payments.create({data:{id:'qa-pay-'+String(i).padStart(3,'0'),orderId:paid.id,amount:i===0?10:0.1,method:i%2?'cod':'wallet',status:'success',paidAt:complete}})
 await db.payments.create({data:{id:'one-SAME1234',orderId:order.id,method:'bank_transfer',amount:10,status:'success',paidAt:early}})
 await db.payments.create({data:{id:'two-SAME1234',orderId:paid.id,method:'bank_transfer',amount:5.25,status:'pending',transactionId:'ORIGINAL-CLAIM-9'}})
 await db.payments.create({data:{id:'failed-reference',orderId:order.id,method:'mobile_banking',amount:0.25,status:'failed'}})
 const token=await createSession(user.id),get=async(path:string)=>{const r=await fetch(new URL(path,server.url),{headers:{Authorization:'Bearer '+token}});return {code:r.status,json:await r.json()}}
 const frozen=JSON.stringify(await db.payments.findMany({orderBy:{id:'asc'}}))
 const read=(q:string)=>get(base+'?paging=cursor&limit=20'+q).then(v=>v.json),after=(m:any)=>'&cursor='+encodeURIComponent(m.nextCursor)+'&before='+encodeURIComponent(m.nextBefore)
 const a=await read(''),b=await read(after(a.meta)),c=await read(after(b.meta))
 assert.equal(a.meta.total,54);assert.equal(a.data.length,20);assert.equal(b.data.length,20);assert.equal(c.data.length,14)
 assert.equal(new Set([...a.data,...b.data,...c.data].map((x:any)=>x.id)).size,54);assert(!c.meta.hasMore)
 const q=await read('&status=success&method=bank_transfer&from=2026-06-10&to=2026-06-10')
 assert.deepEqual(q.data.map((x:any)=>x.id),['one-SAME1234']);assert.equal(q.data[0].transactionId,null)
 const pending=(await get(base+'/two-SAME1234')).json.data
 assert.equal(pending.amount,5.25);assert.equal(pending.orderTotal,15);assert.equal(pending.orderStatus,'paid')
 assert.equal(pending.status,'pending');assert.equal(pending.paidAt,null);assert.equal(pending.currency,'BDT');assert.equal(pending.receiptState,'not_a_successful_receipt')
 assert.equal((await read('&from=2026-06-11&status=pending')).meta.total,0)
 const failed=(await get(base+'/failed-reference')).json.data;assert.equal(failed.transactionId,null);assert.equal(failed.receiptState,'not_a_successful_receipt')
 assert.equal((await get(base+'/absent')).code,404);assert.equal((await get(base+'?paging=cursor&from=2026-02-30')).code,400)
 assert.equal(JSON.stringify(await db.payments.findMany({orderBy:{id:'asc'}})),frozen)
 console.log('PASS 54 owned order payment rows (20+20+14), tied dated/undated records, Dhaka split, genuine or absent remittance reference, pending 5.25 on a paid 15.00 order not a receipt, failed quarter distinct, unchanged payments.')
 if(process.argv.includes('--browser'))await (await import('./buyer-payment-register-browser')).run({db,origin:server.url.origin,buyerToken:token})
 assert.equal(JSON.stringify(await db.payments.findMany({orderBy:{id:'asc'}})),frozen)
 if(process.argv.includes('--jvm')){
   const cp=process.env.QA_PAYMENT_KOTLIN_CP;assert(cp)
   const j=Bun.spawn(['java','-cp',cp,'com.zylod.wholesale.ui.finance.PaymentLiveKt'],{env:{...process.env,QA_NATIVE_ORIGIN:server.url.origin,QA_NATIVE_SELLER:token},stdout:'inherit',stderr:'inherit'});assert.equal(await j.exited,0)
 }
 if(wanted){
   await db.users.update({where:{id:user.id},data:{email:'payments-register@example.invalid',passwordHash:await (await import('bcryptjs')).default.hash('DisposableRegisterOnly-7!',10),isEmailVerified:true}})
   ready=true;await new Promise<void>(finish=>{const t=setTimeout(finish,20*60000);process.once('SIGTERM',()=>{clearTimeout(t);finish()})})
 }
}finally{server.stop();await db.$disconnect()}
