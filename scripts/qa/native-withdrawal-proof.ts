// Real lib/route exports + Android Retrofit over localhost; no deployed origin, operator action or external provider.
import assert from 'node:assert/strict'
import {mkdtempSync} from 'node:fs'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
const cp=process.env.NATIVE_WITHDRAWAL_CP
if(!cp)throw Error('Compile NativeWithdrawalProof.kt with the native reviewed withdrawal types first.')
const dir=mkdtempSync('/tmp/zylod-native-withdrawal-')
process.env.DATABASE_URL='file:'+join(dir,'fixture.sqlite')
execFileSync('node',['node_modules/prisma/build/index.js','db','push','--skip-generate'],{env:process.env,stdio:'pipe'})
const [{db},{createSession},{NextRequest},http,archive,detail]=await Promise.all([
 import('../../src/lib/db'),import('../../src/lib/auth'),import('next/server'),import('../../src/lib/withdrawal-request-http'),
 import('../../src/app/api/wallet/withdrawal-filings/route'),import('../../src/app/api/wallet/withdrawal-filings/[id]/route')])
const server=Bun.serve({hostname:'127.0.0.1',port:0,fetch(req){
 const r=new NextRequest(req),p=r.nextUrl.pathname
 if(req.method==='GET'&&p==='/api/wallet/withdrawal-filings')return archive.GET(r)
 if(req.method==='GET'&&p.startsWith('/api/wallet/withdrawal-filings/'))return detail.GET(r,{params:Promise.resolve({id:p.split('/').at(-1)!})})
 const m=/^\/api\/(buyer\/withdrawals|wallet\/withdraw)\/(preflight|reviewed-file|receipt)$/.exec(p)
 if(!m)return new Response(null,{status:404});const rail=m[1]==='buyer/withdrawals'?'buyer':'supplier'
 if(req.method==='GET'&&m[2]==='preflight')return http.getWithdrawalPreflight(r,rail)
 if(req.method==='GET'&&m[2]==='receipt')return http.readWithdrawalRequest(r,rail)
 if(req.method==='POST'&&m[2]==='reviewed-file')return http.fileWithdrawalRequest(r,rail,true,true)
 return new Response(null,{status:405})
}})
try{
 const owner='native-104-owner',tokens:Record<string,string>={}
 for(const tag of ['owner','other','empty','foreign']){
    const id='native-104-'+tag
    await db.users.create({data:{id,userType:'buyer',authProvider:'email',email:tag+'@example.invalid',isEmailVerified:true}})
    tokens[tag]=await createSession(id)
 }
 const supplier=await db.supplierProfiles.create({data:{userId:owner,companyName:'Synthetic 104 filing',nidNumber:'fixture',nidFrontImageUrl:'fixture',nidBackImageUrl:'fixture',tradeLicenseNumber:'fixture',tradeLicenseImageUrl:'fixture',tinNumber:'fixture',bankAccountName:'fixture',bankAccountNumber:'fixture',bankName:'fixture',branch:'fixture'}})
 await db.wallets.create({data:{userId:owner,balance:400.05,currency:'BDT'}});await db.wallets.create({data:{userId:'native-104-foreign',balance:200,currency:'USD'}})
 await db.buyerPayouts.create({data:{userId:owner,amount:65.01,status:'pending',method:'bank_transfer',destination:'synthetic'}})
 const seller=await db.sellerPayouts.create({data:{supplierId:supplier.id,amount:55.01,status:'processing',method:'bank_transfer',destination:'synthetic'}})
 for(let i=0;i<23;i++)await db.buyerPayouts.create({data:{userId:owner,amount:70,status:'failed',method:'bkash',destination:'synthetic'}})
 const native=async(role:string,phase:string,tag='owner')=>{
    const child=Bun.spawn(['java','-cp',cp,'NativeWithdrawalProofKt',server.url.origin,tokens[tag],role,phase,join(dir,role+'.json')],{stdout:'inherit',stderr:'inherit'})
    assert.equal(await child.exited,0,role+' '+phase)
 }
 await native('buyer','empty','empty');await native('buyer','foreign','foreign')
 await native('buyer','prepare')
 await db.sellerPayouts.update({where:{id:seller.id},data:{amount:55.02}})
 await native('buyer','stale');assert.equal(await db.withdrawalRequestReceipts.count(),0)
 for(const rail of ['buyer','supplier']){await native(rail,'file');await native(rail,'recover');await native(rail,'other','other')}
 const originals=await db.withdrawalRequestReceipts.findMany();assert.equal(originals.length,2)
 for(const r of originals)if(r.rail==='buyer')await db.buyerPayouts.update({where:{id:r.payoutId},data:{status:'failed'}});else await db.sellerPayouts.update({where:{id:r.payoutId},data:{status:'failed'}})
 await db.wallets.update({where:{userId:owner},data:{currency:'USD'}})
 for(const rail of ['buyer','supplier'])await native(rail,'later')
 assert.equal(await db.walletTransactions.count(),0);assert.equal(await db.payments.count(),0);assert.equal(await db.outboundTransferRecords.count(),0)
 assert.equal(await db.wallets.count(),2);assert.equal((await db.wallets.findUniqueOrThrow({where:{userId:owner}})).balance,400.05)
 console.log('PASS native 104: unavailable wallets; stale cross-role funds; two independent original 50.01 filings recovered after lost acknowledgement; 25 buyer filings paged; later failure/foreign currency did not rewrite original; zero wallet postings, transfers or payments.')
}finally {server.stop(true);await db.$disconnect()}
