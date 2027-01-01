import assert from 'node:assert/strict'
import {realpathSync} from 'node:fs'
import bcrypt from 'bcryptjs'
assert(process.env.ZYLOD_QA_DISPOSABLE_DB==='1'&&process.env.DATABASE_URL==='file:../db/native-credit-availability.db'&&realpathSync('db/native-credit-availability.db').endsWith('/db/native-credit-availability.db'))
const {db}=await import('../../src/lib/db.ts')
try{
 assert.equal(await db.users.count(),0);const email=process.env.QA_CREDIT_EMAIL,pw=process.env.QA_CREDIT_PASSWORD
 assert(/^credit[a-f0-9]+@example\.invalid$/.test(email)&&pw.length>10)
 await db.users.create({data:{id:'fixture-buyer',userType:'buyer',authProvider:'email',email,passwordHash:await bcrypt.hash(pw,10),isEmailVerified:true,accountStatus:'active'}})
 await db.buyerProfiles.create({data:{userId:'fixture-buyer',fullName:'Synthetic credit-status buyer'}})
 await db.creditLines.create({data:{id:'old-facility',buyerId:'fixture-buyer',creditLimit:23500.62,usedCredit:5000.01,availableCredit:18500.61,status:'active'}})
 await db.wallets.create({data:{userId:'fixture-buyer',currency:'BDT',balance:1234.56}})
}finally{await db.$disconnect()}
