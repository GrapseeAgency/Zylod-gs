import assert from 'node:assert/strict';import {realpathSync} from 'node:fs';import {execFileSync} from 'node:child_process'
const file=process.env.DATABASE_URL?.slice(5),base=process.env.QA_BASE
assert(process.env.ZYLOD_QA_DISPOSABLE_DB==='1'&&/^\/tmp\/zylod-native-posting-history-[a-zA-Z0-9-]+\.sqlite$/.test(file)&&realpathSync(file)===file&&/^http:\/\/127\.0\.0\.1:\d+$/.test(base))
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
try{assert.equal(await db.users.count(),0);const ids=['native-history-owner','native-history-peer'];const ts=[]
for(const id of ids){await db.users.create({data:{id,userType:'buyer',authProvider:'email'}});ts.push(await createSession(id))}
const w=await db.wallets.create({data:{userId:ids[0],balance:42.18,currency:'USD'}})
const top=await db.walletTopups.create({data:{userId:ids[0],amount:11.25,currency:'BDT',provider:'bank_transfer',reference:'synthetic-local-native-ledger-claim',status:'credited'}})
for(const [id,type,amount,postingCurrency,orderDebitCurrency] of [['native-posted','deposit',11.25,'BDT',null],['native-missing','deposit',11.25,null,null],['native-legacy-payment','payment',-1.23,null,'BDT'],['native-conflict','payment',-2.11,'USD','BDT']])
 await db.walletTransactions.create({data:{walletId:w.id,id,type,amount,postingCurrency,orderDebitCurrency,balanceAfter:23.25,relatedEntityId:top.id}})
execFileSync('java',['-cp',process.env.NATIVE_LEDGER_CURRENCY_CP,'NativeLedgerCurrencyProofKt',base,...ts],{stdio:['ignore','inherit','inherit']});assert.equal(await db.walletTransactions.count(),4);assert.equal(await db.wallets.count(),1);assert.equal(await db.outboundTransferRecords.count(),0)
console.log('PASS actual native ledger 105/106: current USD wallet, two cursor pages, original BDT receipt/older order debit, missing and contradictory currency retained without method/fee/external proof, foreign owner cannot open row. No movement.')
}finally{await db.$disconnect()}
