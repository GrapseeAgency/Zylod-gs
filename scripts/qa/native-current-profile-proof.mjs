import assert from 'node:assert/strict'
import {realpathSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
const f=process.env.DATABASE_URL?.slice(5)
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!/^\/tmp\/zylod-native-profile-[\w-]+\.sqlite$/.test(f)||realpathSync(f)!==f||!/^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.QA_BASE))throw Error('Fresh owner-profile loopback only')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
try{
 assert.equal(await db.users.count(),0)
 for(const [id,userType] of [['qa-buyer','buyer'],['qa-seller','supplier'],['qa-unknown','buyer']])await db.users.create({data:{id,userType,accountStatus:'active',email:id+'@example.invalid',authProvider:'email',isEmailVerified:id==='qa-buyer'}})
 await db.buyerProfiles.create({data:{userId:'qa-buyer',fullName:'পরীক্ষার ক্রেতা',businessName:'পরীক্ষার দোকান',profileCompletionPct:60}})
 await db.supplierProfiles.create({data:{userId:'qa-seller',companyName:'পরীক্ষার সরবরাহকারী',verificationStatus:'pending',...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'unrelated synthetic filing']))}})
 const sessions=[];for(const u of ['qa-buyer','qa-buyer','qa-seller','qa-unknown'])sessions.push(await createSession(u))
 const before=await db.buyerProfiles.findMany(),result=spawnSync('java',['-cp',process.env.NATIVE_PROFILE_CP,'com.zylod.wholesale.ui.profile.NativeCurrentProfileProofKt'],{input:sessions.join('\n')+'\n',encoding:'utf8',timeout:90000})
 if(result.status!==0)throw Error(result.stderr.slice(-1800));console.log(result.stdout.trim());assert.deepEqual(await db.buyerProfiles.findMany(),before);assert.equal(await db.orders.count(),0)
}finally{await db.$disconnect()}
