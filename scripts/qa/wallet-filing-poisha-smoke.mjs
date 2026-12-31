// Compare an old production build and candidate using the same disposable records
// without ever approving a claim, transferring funds, or contacting a provider.
import assert from 'node:assert/strict'
import {realpathSync} from 'node:fs'
import {db} from '../../src/lib/db.ts'
import {createSession} from '../../src/lib/auth.ts'
const base=process.env.QA_BASE,old=process.env.QA_ORIGINAL_BASE,file=process.env.DATABASE_URL?.slice(5)
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!/^\/tmp\/zylod-wallet-poisha-[\w-]+\.sqlite$/.test(file||'')||realpathSync(file)!==file||![base,old].every(x=>/^http:\/\/127\.0\.0\.1:\d+$/.test(x||''))||base===old)throw Error('Separate old/new localhost builds and a fresh disposable database required')
const req=async(origin,path,body,token)=>{
 const r=await fetch(origin+path,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body});return [r.status,await r.json()]
}
try{
 assert.equal(await db.users.count(),0)
 const buyer=await db.users.create({data:{userType:'buyer',authProvider:'email'}}),seller=await db.users.create({data:{userType:'supplier',authProvider:'email'}})
 const supplier=await db.supplierProfiles.create({data:{userId:seller.id,companyName:'Local fabric mill',verificationStatus:'approved',...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(x=>[x,'fixture']))}})
 for(const u of [buyer,seller])await db.wallets.create({data:{userId:u.id,balance:600.87,currency:'BDT'}})
 const buyerToken=await createSession(buyer.id),sellerToken=await createSession(seller.id)
 let claim=0
 const methods=[
  {rail:'/api/buyer/withdrawals',token:buyerToken,model:db.buyerPayouts,fields:()=>({method:'bank',bankName:'Fixture only',holderName:'Fixture receiver',accountNumber:'0000001234'})},
  {rail:'/api/wallet/withdraw',token:sellerToken,model:db.sellerPayouts,fields:()=>({method:'Nagad',holderName:'Fixture receiver',accountNumber:'01000000000'})},
  {rail:'/api/wallet/topup',token:buyerToken,model:db.walletTopups,fields:()=>({method:'Nagad',transactionReference:'LOCAL-TEST-'+(++claim)})}]
 for(const x of methods){
  const post=(origin,amount)=>req(origin,x.rail,JSON.stringify({...x.fields(),amount:'RAW_TOKEN'}).replace('"RAW_TOKEN"',amount),x.token)
  const record=await post(old,'50.01000000000000001');assert.equal(record[0],201,JSON.stringify(record[1]));assert.equal(await x.model.count(),1)
  const initialAudit=await db.auditLogs.count(),baseline=await x.model.findMany()
  for(const n of ['50.01000000000000001','5001000000000000001e-17','"৫০.০১০০০১"','50.001','-50.01']){
   const r=await post(base,n);assert.equal(r[0],400,JSON.stringify(r));assert.deepEqual(await x.model.findMany(),baseline);assert.equal(await db.auditLogs.count(),initialAudit)
  }
  for(const n of ['50.01000','5001e-2','"৫০.০১"']){
   const r=await post(base,n);assert.equal(r[0],201,JSON.stringify(r))
  }
  const rows=await x.model.findMany();assert.equal(rows.length,4);assert(rows.every(r=>r.amount===50.01));assert(rows.every(r=>r.status==='pending'))
  console.log('PASS '+x.rail+': prior build filed a rounded instruction; candidate refused five invalid amounts without side effects; decimal, exponent and Bangla exact entries each filed 50.01 pending.')
 }
 for(const w of await db.wallets.findMany())assert.equal(w.balance,600.87)
 assert.equal(await db.walletTransactions.count(),0);assert.equal(await db.orders.count(),0);assert.equal(await db.payments.count(),0)
}finally{await db.$disconnect()}
