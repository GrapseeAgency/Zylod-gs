// Loopback only, fresh private store. A proof must never change financial records.
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import sharp from 'sharp'
const dir=mkdtempSync('/tmp/zylod-private-proof-');process.env.DATABASE_URL='file:'+join(dir,'fixture.sqlite')
execFileSync('node',['node_modules/prisma/build/index.js','db','push','--skip-generate'],{env:process.env,stdio:'pipe'})
const [{db},{createSession},{NextRequest},{getProof,fileProof}]=await Promise.all([import('../../src/lib/db'),import('../../src/lib/auth'),import('next/server'),import('../../src/lib/payment-attempt-proof')])
const listen=process.argv.includes('--serve'),server=Bun.serve({hostname:'127.0.0.1',port:listen?3385:0,fetch(req){const r=new NextRequest(req),p=r.nextUrl.pathname,ad=p.startsWith('/api/admin/payments/'),match=p.match(/^\/api\/(?:admin\/payments\/([^/]+)\/buyer-proof|payments\/attempts\/([^/]+)\/proof)(\/image)?$/);if(!match)return new Response(null,{status:404});const id=match[1]||match[2];return req.method==='GET'?getProof(r,id,ad,!!match[3]):req.method==='POST'&&!ad&&!match[3]?fileProof(r,id):new Response(null,{status:405})}})
try{
 const tokens:Record<string,string>={}
 for(const [id,role] of [['owner','buyer'],['other','buyer'],['merchant','supplier'],['reviewer','admin']]){await db.users.create({data:{id,userType:role,authProvider:'email'}});tokens[id]=await createSession(id)}
 const order='private-proof-order';await db.orders.create({data:{id:order,orderNumber:'PROOF-ORDER',buyerId:'owner',totalAmount:23,paymentStatus:'unpaid'}})
 const k='private-proof-original-key',url=(id:string,admin=false)=>(admin?'/api/admin/payments/'+id+'/buyer-proof':'/api/payments/attempts/'+id+'/proof')+'?orderId='+order
 for(const id of ['reported','awaiting','race','changed','picker','no-ref','gateway','browser-320','browser-360','browser-768','browser-1440'])await db.payments.create({data:{id,orderId:order,status:'pending',amount:9.25,method:id==='gateway'?'card':'bank_transfer',transactionId:id==='no-ref'?null:'FIXTURE-'+id,gatewayResponse:id==='no-ref'?null:JSON.stringify({submittedAt:'2026-12-02T08:00:00.000Z'})}})
 const audience='buyer_and_marketplace_payment_reviewers'
 const img=await sharp({create:{width:120,height:90,channels:3,background:'#88462e'}}).jpeg().withMetadata().toBuffer()
 async function req(path:string,who:string,key?:string,body?:FormData){const res=await fetch(new URL(path,server.url),{method:body?'POST':'GET',headers:{...(who?{Authorization:'Bearer '+tokens[who]}:{}),...(key?{'Idempotency-Key':key}:{})},body});return {s:res.status,j:await res.json()}}
 const expected=(id:string)=>({ownerId:'owner',attemptId:id,orderId:order,status:'pending',method:'bank_transfer',reference:'FIXTURE-'+id,amount:9.25,currency:'BDT'})
 function form(id:string,note='Synthetic redacted note',file=true){const f=new FormData();f.set('expected',JSON.stringify(expected(id)));f.set('audienceConfirmed',audience);f.set('note',note);if(file)f.set('file',new Blob([new Uint8Array(img)],{type:'image/jpeg'}),'private-original-filename.jpg');return f}
 const snapshot=async()=>JSON.stringify([await db.payments.findMany({orderBy:{id:'asc'}}),await db.orders.findMany(),await db.wallets.count(),await db.walletTransactions.count(),await db.escrowAccounts.count()])
 let before=await snapshot()
 assert.equal((await req(url('reported'),'')).s,401);assert.equal((await req(url('reported'),'other')).s,404);assert.equal((await req(url('reported',true),'merchant')).s,403)
 const p=(await req(url('reported'),'owner')).j.data;assert(p.canFile);assert.equal(p.proof,null);assert.equal(p.audience,audience)
 for(const id of ['no-ref','gateway'])assert.equal((await req(url(id),'owner')).j.data.canFile,false)
 const bad=form('awaiting');bad.set('audienceConfirmed','');assert.equal((await req(url('awaiting'),'owner','review-private-audience',bad)).s,422)
 const stale=form('changed');stale.set('expected',JSON.stringify({...expected('changed'),amount:1}));assert.equal((await req(url('changed'),'owner','stale-private-review',stale)).s,409)
 assert.equal((await req(url('awaiting'),'owner','private-file-missing')).s,404)
 const filed=await req(url('reported'),'owner',k,form('reported'));assert.equal(filed.s,201,JSON.stringify(filed.j));const row=filed.j.data
 assert.equal(row.note,'Synthetic redacted note');assert.equal(row.image.width,120);assert.equal(row.image.height,90);assert.equal(row.source,'buyer_supplied_evidence');assert.equal(row.settlementConfirmed,false);assert.equal(row.paymentStatusChanged,false);assert(!JSON.stringify(row).includes('private-original-filename'))
 const bytes=async(path:string,actor:string)=>fetch(new URL(path,server.url),{headers:{Authorization:'Bearer '+tokens[actor]}})
 const r=await bytes(row.image.path,'owner');assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'private, no-store');assert.equal(r.headers.get('content-type'),'image/jpeg');const m=await sharp(Buffer.from(await r.arrayBuffer())).metadata();assert.equal(m.exif,undefined)
 assert.equal((await bytes(row.image.path,'other')).status,404);assert.equal((await bytes(row.image.path,'merchant')).status,404)
 const staff=await req(url('reported',true),'reviewer');assert.equal(staff.s,200);assert.equal(staff.j.data.proof.id,row.id);assert.equal((await bytes(staff.j.data.proof.image.path,'reviewer')).status,200)
 assert.equal((await req(url('reported'),'owner',k,form('reported','different bytes',false))).s,409);assert.equal((await req(url('reported'),'owner',k,form('reported'))).s,200)
 const racing=await Promise.all([req(url('race'),'owner','race-private-original',form('race','Race note',false)),req(url('race'),'owner','race-private-original',form('race','Race note',false))]);assert.deepEqual(racing.map(x=>x.s).sort(),[200,201]);assert.equal(racing[0].j.data.id,racing[1].j.data.id)
 assert.equal(await snapshot(),before)
 await db.payments.update({where:{id:'reported'},data:{status:'failed'}});before=await snapshot()
 const original=await req(url('reported'),'owner',k);assert.deepEqual(original.j.data,row);assert.equal((await req(url('reported'),'owner')).j.data.canFile,false);assert.equal((await req(url('reported'),'owner',k,form('reported'))).s,200);assert.equal(await snapshot(),before)
 assert.equal(await db.paymentAttemptProofs.count(),2)
 writeFileSync(join(dir,'actors.json'),JSON.stringify(tokens),{mode:0o600});writeFileSync(join(dir,'synthetic.jpg'),img)
 console.log('PASS: 2 private evidence filings; exact owner, original key, race, rejected stale amount, image EXIF removed, buyer+admin only, original recovered after status changed; zero payment/order/wallet/escrow changes from filing.');console.log('Disposable fixture:',dir)
 if(listen)await new Promise(()=>{})
}finally{server.stop(true);await db.$disconnect()}
