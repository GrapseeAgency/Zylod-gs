// Independent Kotlin/Retrofit reproduction of native 110 using one disposable synthetic suffix.
import assert from 'node:assert/strict'
import {realpathSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
const file=process.env.DATABASE_URL?.slice(5),cp=process.env.NATIVE_CARD_PROOF_CP
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!/^\/tmp\/zylod-native-card-[\w-]+\.sqlite$/.test(file||'')||realpathSync(file)!==file||
 !/^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.QA_BASE||'')||!cp)throw Error('Isolated native card proof required')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
try{
 for(const t of ['users','orders','paymentMethods','payments'])assert.equal(await db[t].count(),0)
 const b=await db.users.create({data:{userType:'buyer',authProvider:'email'}})
 const card=await db.paymentMethods.create({data:{userId:b.id,type:'card',label:'Synthetic historical suffix',accountNumber:'0012',isDefault:false}})
 const session=await createSession(b.id)
 const r=spawnSync('java',['-cp',cp,'com.zylod.wholesale.ui.finance.NativeCardReceiptProofKt'],{input:JSON.stringify({card:card.id,session})+'\n',encoding:'utf8',timeout:60000})
 if(r.status!==0)throw Error('Native card readback failed: '+(r.stderr||'').slice(-1200))
 assert.equal(await db.paymentMethods.count(),0);assert.equal(await db.orders.count(),0);assert.equal(await db.payments.count(),0)
 console.log(r.stdout.trim());console.log('SQLite confirmed no reference, order or payment remaining.')
}finally{await db.$disconnect()}
