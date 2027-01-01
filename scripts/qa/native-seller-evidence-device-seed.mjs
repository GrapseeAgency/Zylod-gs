import {realpathSync} from 'node:fs'
import assert from 'node:assert/strict'
import bcrypt from 'bcryptjs'

assert.equal(process.env.ZYLOD_QA_DISPOSABLE_DB,'1')
const url=process.env.DATABASE_URL??'', target=url.replace(/^file:/,'')
if(url==='file:../db/native-seller-evidence.db')assert(realpathSync('db/native-seller-evidence.db').endsWith('/db/native-seller-evidence.db'))
else assert(/^file:\/tmp\/zylod-native-evidence-[A-Za-z0-9_-]+\/fixture[.]db$/.test(url)&&target===realpathSync(target))
const {db}=await import('../../src/lib/db.ts')
try{
 assert.equal(await db.users.count(),0);const email=process.env.QA_EVIDENCE_EMAIL,pw=process.env.QA_EVIDENCE_PASSWORD
 assert(/^evidence[a-f0-9]+@example[.]invalid$/.test(email)&&pw.length>12)
 await db.users.create({data:{id:'evidence-seller',email,passwordHash:await bcrypt.hash(pw,10),authProvider:'email',userType:'supplier',isEmailVerified:true,accountStatus:'active'}})
 await db.users.create({data:{id:'fixture-neighbor',authProvider:'email',userType:'supplier',accountStatus:'active'}})
 const placeholder=Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'synthetic-only']))
 for(const [id,owner,companyName] of [['own-business','evidence-seller','নমুনা বয়ন'],['other-business','fixture-neighbor','Other synthetic business']])await db.supplierProfiles.create({data:{id,userId:owner,companyName,verificationStatus:'approved',verifiedAt:new Date('2026-12-03'),...placeholder}})
 await db.sellerVerificationDocuments.createMany({data:Array.from({length:23},(_,i)=>({id:'legacy-'+String(i).padStart(2,'0'),supplierId:'own-business',documentType:'trade_license',fileName:'Synthetic legacy evidence',fileUrl:null,status:i%2?'verified':'rejected',rejectionReason:i%2?null:'পুরোনো কপিটি অস্পষ্ট',uploadedAt:new Date('2026-12-02')}))})
 await db.sellerVerificationDocuments.create({data:{id:'other-supplier-document',supplierId:'other-business',documentType:'trade_license',fileName:'Synthetic neighbor evidence',fileUrl:null,status:'pending'}})
 console.log('Seeded two supplier profiles, 23 tied owner-only records and no private image bytes.')
} finally {await db.$disconnect()}
