import assert from 'node:assert/strict'
import {realpathSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
const f=process.env.DATABASE_URL?.slice(5)
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!/^\/tmp\/zylod-native-identity-[\w-]+\.sqlite$/.test(f)||realpathSync(f)!==f||!/^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.QA_BASE))throw Error('Fresh identity fixture required')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
try{assert.equal(await db.users.count(),0);const tokens=[]
 for(const [id,userType] of [['buyer','buyer'],['seller','supplier'],['other','buyer']]){await db.users.create({data:{id,userType,email:id+'@example.invalid',authProvider:'email',accountStatus:'active'}});tokens.push(await createSession(id))}
 await db.buyerProfiles.create({data:{userId:'buyer',fullName:'মূল নাম',businessName:null,businessType:'retailer'}})
 await db.supplierProfiles.create({data:{id:'s',userId:'seller',companyName:'মূল সরবরাহকারী',verificationStatus:'approved',...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'unrelated fixture']))}})
 const pre=await db.users.findMany({select:{id:true,email:true,phone:true,isPhoneVerified:true,isEmailVerified:true},orderBy:{id:'asc'}})
 const z=spawnSync('java',['-cp',process.env.NATIVE_IDENTITY_CP,'com.zylod.wholesale.ui.profile.NativeReviewedIdentityProofKt'],{input:tokens.join('\n')+'\n',encoding:'utf8',timeout:90000});if(z.status!==0)throw Error(z.stderr.slice(0,1100));console.log(z.stdout.trim())
 assert.deepEqual(pre,await db.users.findMany({select:{id:true,email:true,phone:true,isPhoneVerified:true,isEmailVerified:true},orderBy:{id:'asc'}}));assert.equal((await db.supplierProfiles.findUnique({where:{id:'s'}})).bankAccountName,'unrelated fixture');assert.equal(await db.profileIdentityFilings.count(),5);assert.equal(await db.addresses.count(),0)
}finally{await db.$disconnect()}
