import assert from 'node:assert/strict'
import {realpathSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import bcrypt from 'bcryptjs'

// Both sources are brand-new, guarded disposable test databases. Never copy customer data,
// fixture sessions or a personal DB into a shared service or into an uploaded artifact.
assert.equal(process.env.ZYLOD_QA_DISPOSABLE_DB,'1')
const url=process.env.DATABASE_URL??''
const local=url.replace(/^file:/,'')
let target
if(url==='file:../db/native-seller-console.db'){target=realpathSync('db/native-seller-console.db');assert(target.endsWith('/db/native-seller-console.db'))}
else {assert(/^file:\/tmp\/zylod-native-console-[A-Za-z0-9_-]+\/fixture[.]db$/.test(url)&&local===realpathSync(local));target=local}
const run=execFileSync('bun',['scripts/qa/verified-supplier-console-smoke.ts'],{encoding:'utf8',maxBuffer:4*1024*1024})
const dir=run.match(/^Disposable fixture: (\/tmp\/zylod-saved-register-[A-Za-z0-9_-]+)$/m)?.[1]
assert(dir&&realpathSync(dir)===dir&&run.includes('PASS buyer/operator/missing/pending'))
const py=`import sqlite3,sys
src,dst=sys.argv[1:]
a=sqlite3.connect('file:'+src+'?mode=ro',uri=True);b=sqlite3.connect(dst,timeout=15)
def get(db,q):return db.execute(q).fetchone()[0]
assert get(b,'SELECT COUNT(*) FROM users')==0 and get(b,'SELECT COUNT(*) FROM orders')==0
assert get(a,"SELECT count(*) FROM supplierProfiles WHERE userId='merchant' AND verificationStatus='approved'")==1
assert get(a,"SELECT count(*) FROM supplierProfiles WHERE userId='second-store' AND verificationStatus='approved'")==1
assert set(x[0] for x in a.execute("SELECT name FROM sqlite_master WHERE type='table'"))==set(x[0] for x in b.execute("SELECT name FROM sqlite_master WHERE type='table'"))
a.backup(b);a.close();b.close()`
execFileSync('python3',['-c',py,dir+'/fixture.sqlite',target])
const {db}=await import('../../src/lib/db.ts')
try {
 const pw=process.env.QA_CONSOLE_PASSWORD;assert(pw&&pw.length>12)
 for(const [userId,prefix] of [['merchant','supplier'],['owner','buyer'],['new-merchant','unregistered']]){
   const email=process.env['QA_CONSOLE_'+prefix.toUpperCase()];assert(new RegExp('^'+prefix+'[a-f0-9]+@example[.]invalid$').test(email))
   await db.users.update({where:{id:userId},data:{email,isEmailVerified:true,passwordHash:await bcrypt.hash(pw,10),authProvider:'email',accountStatus:'active'}})
 }
 console.log('Disposable seller console fixture ready: approved, unregistered supplier, buyer, 57 notices and 55 stock alerts.')
} finally {await db.$disconnect()}
