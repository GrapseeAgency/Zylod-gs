import {realpathSync} from 'node:fs'
import assert from 'node:assert/strict'
import bcrypt from 'bcryptjs'

assert.equal(process.env.ZYLOD_QA_DISPOSABLE_DB,'1')
const url=process.env.DATABASE_URL??'',target=url.replace(/^file:/,'')
if(url==='file:../db/native-seller-application.db')assert(realpathSync('db/native-seller-application.db').endsWith('/db/native-seller-application.db'))
else assert(/^file:\/tmp\/zylod-native-application-[A-Za-z0-9_-]+\/fixture[.]db$/.test(url)&&target===realpathSync(target))
const {db}=await import('../../src/lib/db.ts')
try{
 assert.equal(await db.users.count(),0);const pw=process.env.QA_APPLICATION_PASSWORD;assert(pw.length>12)
 const hash=await bcrypt.hash(pw,10)
 for(const [who,verified] of [['applicant',true],['missingphone',false]]){
    const email=process.env['QA_APPLICATION_'+who.toUpperCase()];assert(new RegExp('^'+who+'[a-f0-9]+@example[.]invalid$').test(email))
    await db.users.create({data:{id:who,email,passwordHash:hash,authProvider:'email',userType:'buyer',isEmailVerified:true,accountStatus:'active',phone:verified?'+8801900004321':null,isPhoneVerified:verified}})
 }
 for(const kind of ['terms_of_service','privacy_policy','wholesale_terms'])await db.legalDocuments.create({data:{docType:kind,titleEn:'Synthetic '+kind,titleBn:'নমুনা '+kind,contentBn:'এটি একটি নমুনা প্রকাশিত নীতি: '+kind,contentEn:'Synthetic published test-only terms: '+kind,version:'qa-1',effectiveDate:new Date('2025-01-01'),isActive:true}})
 await db.paymentMethods.create({data:{id:'test-ref',userId:'applicant',type:'bank',label:'Synthetic bank',accountNumber:'00000054321',holderName:'Synthetic example'}})
 assert.equal(await db.buyerSellerApplications.count(),0);assert.equal(await db.supplierProfiles.count(),0)
 console.log('Seeded two synthetic buyer roles, three current policies, one masked reference, no suppliers or applications.')
}finally{await db.$disconnect()}
