import assert from 'node:assert/strict';import {realpathSync,mkdtempSync} from 'node:fs';import {execFileSync} from 'node:child_process'
const file=process.env.DATABASE_URL?.slice(5),base=process.env.QA_BASE
assert(process.env.ZYLOD_QA_DISPOSABLE_DB==='1'&&/^\/tmp\/zylod-native-funding-103-[A-Za-z0-9-]+\.sqlite$/.test(file)&&realpathSync(file)===file&&/^http:\/\/127\.0\.0\.1:\d+$/.test(base))
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
try{assert.equal(await db.users.count(),0);const o='native-funding-owner',p='native-funding-peer',st='native-funding-staff',ts={};for(const [id,role] of [[o,'buyer'],[p,'supplier'],[st,'admin']]){await db.users.create({data:{id,email:id+'@example.invalid',isEmailVerified:true,userType:role,authProvider:'email'}});ts[id]=await createSession(id)}
for(let n=0;n<23;n++)await db.walletTopups.create({data:{userId:o,reference:'HISTORIC-SYNTHETIC-'+n,provider:'Nagad',currency:'BDT',amount:12.25,status:n%2?'failed':'pending'}})
const f=mkdtempSync('/tmp/zylod-native-funding-safe-')+'/opaque.json';const native=(id,phase)=>execFileSync('java',['-cp',process.env.NATIVE_FUNDING_CP,'NativeFundingReportProofKt',base,ts[id],phase,f],{stdio:['ignore','inherit','inherit']})
native(o,'file');const report=await db.walletFundingFilings.findFirstOrThrow();assert.equal(await db.wallets.count(),0);assert.equal(await db.walletTransactions.count(),0);assert.equal(await db.walletTopups.count(),24)
await db.users.update({where:{id:o},data:{isEmailVerified:false}});native(o,'recover');native(p,'other')
const verify=await fetch(base+'/api/admin/topups/'+report.topupId+'/verify',{method:'POST',headers:{Authorization:'Bearer '+ts[st],'Content-Type':'application/json'},body:JSON.stringify({action:'verify'})});assert.equal(verify.status,200,await verify.text());native(o,'credited');assert.equal(await db.walletFundingFilings.count(),1);assert.equal(await db.walletTransactions.count(),1);assert.equal(await db.payments.count(),0);assert.equal(await db.outboundTransferRecords.count(),0)
console.log('PASS native 103 original after lost response and contact removal, exact 50.25, 23 older claims, foreign account isolated. Report did not open or credit a wallet; independent synthetic staff review posted exactly one matching wallet credit.')
}finally{await db.$disconnect()}
