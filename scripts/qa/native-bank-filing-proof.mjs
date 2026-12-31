// Local synthetic owner and separate fresh SQLite only. Never call a real bank.
import assert from 'node:assert/strict'
import {realpathSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
const file=process.env.DATABASE_URL?.slice(5),cp=process.env.NATIVE_BANK_PROOF_CP
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!/^\/tmp\/zylod-native-bank-[\w-]+\.sqlite$/.test(file||'')||realpathSync(file)!==file||
 !/^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.QA_BASE||'')||!cp)throw Error('Isolated native bank proof required')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
try{
 for(const t of ['users','orders','paymentMethods','payments'])assert.equal(await db[t].count(),0)
 const b=await db.users.create({data:{userType:'buyer',authProvider:'email'}})
 const token=await createSession(b.id)
 const r=spawnSync('java',['-cp',cp,'com.zylod.wholesale.ui.finance.NativeBankFilingProofKt'],{input:token+'\n',encoding:'utf8',timeout:90000})
 if(r.status!==0)throw Error('Native reference proof failed: '+(r.stderr||'').slice(-1600))
 assert.equal(await db.paymentMethods.count(),1);assert.equal(await db.orders.count(),0);assert.equal(await db.payments.count(),0)
 assert.equal(await db.walletTransactions.count(),0)
 console.log(r.stdout.trim());console.log('SQLite confirmed a single surviving reference; no order, payment, or wallet movement.')
}finally{await db.$disconnect()}
