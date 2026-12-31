import assert from 'node:assert/strict'
import {realpathSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
const f=process.env.DATABASE_URL?.slice(5)
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!/^\/tmp\/zylod-native-verification-[\w-]+\.sqlite$/.test(f)||realpathSync(f)!==f||!/^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.QA_BASE))throw Error('Fresh owner-profile loopback only')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
try{
 assert.equal(await db.users.count(),0)
 for(const [id,userType] of [['qa-buyer','buyer'],['qa-seller','supplier'],['qa-unknown','buyer']])await db.users.create({data:{id,userType,accountStatus:'active',email:id+'@example.invalid',authProvider:'email',isEmailVerified:id==='qa-buyer'}})
 await db.buyerProfiles.create({data:{userId:'qa-buyer',fullName:'পরীক্ষার ক্রেতা',businessName:'পরীক্ষার দোকান',profileCompletionPct:60}})
 await db.supplierProfiles.create({data:{userId:'qa-seller',companyName:'পরীক্ষার সরবরাহকারী',verificationStatus:'pending',...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'unrelated synthetic filing']))}})
 const owner=await db.supplierProfiles.findUnique({where:{userId:'qa-seller'}})
 await db.supplierProfiles.update({where:{id:owner.id},data:{verificationStatus:'approved',verifiedAt:new Date('2026-12-31T23:15:00.000Z')}})
 await db.users.update({where:{id:'qa-unknown'},data:{email:null,isEmailVerified:true}})
 for(const [i,type,status] of [[1,'trade_license','verified'],[2,'trade_license','rejected'],[3,'tin_certificate','under_review']])await db.sellerVerificationDocuments.create({data:{id:'proof'+i,supplierId:owner.id,documentType:type,status,fileName:'Synthetic metadata only',fileUrl:'private-kyc:00000000-0000-4000-8000-000000000001.jpg',uploadedAt:new Date('2026-12-31T23:15:00.000Z')}})
 const sessions=[];for(const id of ['qa-buyer','qa-seller','qa-unknown'])sessions.push(await createSession(id))
 const x=spawnSync('java',['-cp',process.env.NATIVE_VERIFICATION_CP,'com.zylod.wholesale.ui.profile.NativeVerificationProofKt'],{input:sessions.join('\n')+'\n',encoding:'utf8',timeout:90000});if(x.status!==0)throw Error(x.stderr.slice(0,800));console.log(x.stdout.trim());assert.equal(await db.sellerVerificationDocuments.count(),3);assert.equal(await db.orders.count(),0)
}finally{await db.$disconnect()}
