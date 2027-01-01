import assert from 'node:assert/strict'
import {realpathSync} from 'node:fs'
import bcrypt from 'bcryptjs'
assert(process.env.ZYLOD_QA_DISPOSABLE_DB==='1' && process.env.DATABASE_URL==='file:../db/native-withdrawal.db' && realpathSync('db/native-withdrawal.db').endsWith('/db/native-withdrawal.db'))
const {db}=await import('../../src/lib/db.ts')
try{
 assert.equal(await db.users.count(),0)
 const email=process.env.QA_WITHDRAWAL_EMAIL,pw=process.env.QA_WITHDRAWAL_PASSWORD
 assert(/^withdrawal[a-f0-9]+@example\.invalid$/.test(email) && pw.length>10)
 const u=await db.users.create({data:{email,passwordHash:await bcrypt.hash(pw,10),isEmailVerified:true,authProvider:'email',userType:'buyer',accountStatus:'active'}})
 await db.buyerProfiles.create({data:{userId:u.id,fullName:'Synthetic reviewed buyer'}})
 const profile=await db.supplierProfiles.create({data:{userId:u.id,companyName:'Synthetic reviewed supplier',...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'fixture']))}})
 await db.wallets.create({data:{userId:u.id,balance:400.05,currency:'BDT'}})
 await db.buyerPayouts.create({data:{userId:u.id,amount:65.01,status:'pending',method:'bank_transfer',destination:'existing synthetic buyer'}})
 await db.sellerPayouts.create({data:{supplierId:profile.id,amount:55.01,status:'processing',method:'bank_transfer',destination:'existing synthetic supplier'}})
}finally{await db.$disconnect()}
