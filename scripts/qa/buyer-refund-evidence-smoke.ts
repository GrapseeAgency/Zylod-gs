// Read-only HTTP over synthetic, owner-scoped restored refund records.
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
const dir=mkdtempSync('/tmp/zylod-refund-evidence-')
process.env.DATABASE_URL='file:'+join(dir,'fixture.sqlite')
execFileSync('node',['node_modules/prisma/build/index.js','db','push','--skip-generate'],{env:process.env,stdio:'pipe'})
const [{db},{createSession},{NextRequest},{readRefunds}]=await Promise.all([import('../../src/lib/db'),import('../../src/lib/auth'),import('next/server'),import('../../src/lib/buyer-refund-register')])
const listen=process.argv.includes('--serve'),base='/api/wallet/refund'
const server=Bun.serve({hostname:'127.0.0.1',port:listen?3378:0,fetch(req){const r=new NextRequest(req),p=r.nextUrl.pathname;return req.method!=='GET'?new Response(null,{status:405}):p===base?readRefunds(r):p.startsWith(base+'/')?readRefunds(r,decodeURIComponent(p.slice(base.length+1))):new Response(null,{status:404})}})
try{
 const actors:Record<string,string>={}
 for(const who of ['owner','another']){
  await db.users.create({data:{id:who,userType:'buyer',authProvider:'email'}});actors[who]=await createSession(who)
  await db.orders.create({data:{id:'order-'+who,orderNumber:'PO-'+who,buyerId:who,totalAmount:190}})
  await db.returnRequests.create({data:{id:'return-'+who,orderId:'order-'+who,returnNumber:'RETURN-'+who,buyerId:who,status:'approved'}})
 }
 const at=new Date('2026-12-10T08:00:00.000Z')
 const add=(i:number,who='owner',buyer=who)=>db.refunds.create({data:{id:'refund-'+i,buyerId:buyer,returnRequestId:'return-'+who,orderId:'order-'+who,amount:7.25,method:'bank_transfer',reference:'FIXTURE-'+i,status:'processed',processedById:'synthetic-staff',note:'private note',createdAt:at}})
 for(let i=0;i<55;i++)await add(i)
 await add(95,'another');await add(96,'another','owner')
 for(const [id,amount] of [[3,7.25],[4,7.26]] as const)await db.outboundTransferRecords.create({data:{rail:'return_refund',ledgerEntryId:'refund-'+id,beneficiaryUserId:'owner',amount,method:'bank_transfer',reference:'FIXTURE-'+id,referenceKey:'FIXTURE-'+id,statementLocator:'PRIVATE-STATEMENT',attestedById:'synthetic-staff',settledAt:at}})
 const w=await db.wallets.create({data:{userId:'owner',balance:7.25,currency:'USD'}})
 // A restored untyped ID collision in a foreign-currency wallet must never become a confirmed return credit.
 await db.walletTransactions.create({data:{walletId:w.id,type:'refund',relatedEntityId:'refund-3',amount:7.25,balanceAfter:7.25,postingCurrency:'USD'}})
 async function get(path:string,actor='owner'){const v=await fetch(new URL(path,server.url),{headers:actor?{Authorization:'Bearer '+actors[actor]}:{}});return {code:v.status,j:await v.json()}}
 const state=async()=>JSON.stringify([await db.refunds.findMany({orderBy:{id:'asc'}}),await db.wallets.findMany(),await db.walletTransactions.findMany(),await db.outboundTransferRecords.findMany({orderBy:{id:'asc'}}),await db.payments.count(),await db.orders.count()])
 let snapshot=await state()
 assert.equal((await get(base,'')).code,401);assert.equal((await get(base+'/refund-95')).code,404);assert.equal((await get(base+'/refund-96')).code,404);assert.equal((await get(base+'/refund-3','another')).code,404);assert.equal((await get(base+'/refund-3?returnRequestId=return-another')).code,404)
 const match=await get(base+'/refund-3?orderId=order-owner&returnRequestId=return-owner'),m=match.j.data
 assert.equal(match.code,200,JSON.stringify(match.j));assert.equal(m.externalTransferEvidence.source,'operator_attestation');assert.equal(m.externalTransferEvidence.settledAt,at.toISOString());assert.equal(m.walletCreditEvidence,null);assert.equal(m.bankArrivalConfirmed,false)
 for(const term of ['PRIVATE-STATEMENT','synthetic-staff','private note'])assert(!JSON.stringify(m).includes(term))
 for(const id of [4,5])assert.equal((await get(base+'/refund-'+id)).j.data.externalTransferEvidence,null)
 const one=await get(base+'?limit=8');assert.equal(one.j.meta.total,55);assert.equal(one.j.data.length,8);assert.equal(await state(),snapshot)
 let ids=one.j.data.map((r:any)=>r.id),cur=one.j.meta.nextCursor
 await db.refunds.delete({where:{id:ids.at(-1)}});snapshot=await state()
 assert.equal((await get(base+'?orderId=order-owner&cursor='+cur)).code,400)
 while(cur){const page=await get(base+'?cursor='+cur+'&limit=8');ids.push(...page.j.data.map((r:any)=>r.id));cur=page.j.meta.nextCursor}
 assert.equal(ids.length,55);assert.equal(new Set(ids).size,55);assert.equal((await get(base+'?orderId=order-another')).j.meta.total,0);assert.equal(await state(),snapshot)
 console.log('PASS: 55 tied-date refunds past deleted boundary; matched vs mismatched and missing external attestation; unrelated foreign wallet posting remains independent; owner and exact return scope; unchanged finances.')
 if(listen){const p=join(dir,'actors.json');writeFileSync(p,JSON.stringify(actors),{mode:0o600});console.log('Disposable actors:',p);await new Promise(()=>{})}
}finally{server.stop(true);await db.$disconnect()}
