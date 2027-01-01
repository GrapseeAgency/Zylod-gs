import assert from 'node:assert/strict'
import {realpathSync} from 'node:fs'
import bcrypt from 'bcryptjs'
const uri=process.env.DATABASE_URL
assert.equal(process.env.ZYLOD_QA_DISPOSABLE_DB,'1')
if(uri==='file:../db/native-approved-listing.db')assert(realpathSync('db/native-approved-listing.db').endsWith('/db/native-approved-listing.db'))
else {const path=uri?.replace(/^file:/,'');assert(/^file:\/tmp\/zylod-native-author-[\w-]+\/fixture\.db$/.test(uri)&&path===realpathSync(path))}
const email=process.env.QA_LISTING_EMAIL,pw=process.env.QA_LISTING_PASSWORD
assert(/^author[a-f0-9]+@example\.invalid$/.test(email)&&pw.length>=12)
const {db}=await import('../../src/lib/db.ts')
try{
 assert.equal(await db.users.count(),0)
 await db.users.create({data:{id:'author-qa',email,passwordHash:await bcrypt.hash(pw,10),userType:'supplier',authProvider:'email',accountStatus:'active',isEmailVerified:true}})
 const privateFields=Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'disposable fixture only']))
 await db.supplierProfiles.create({data:{...privateFields,id:'author-shop',userId:'author-qa',companyName:'Synthetic Towel Company',verificationStatus:'approved'}})
 await db.categories.create({data:{id:'author-root',name:'QA Textiles',slug:'qa-textiles',isActive:true}})
 await db.categories.create({data:{id:'author-leaf',name:'QA Towels',slug:'qa-towels',isActive:true,parentId:'author-root'}})
 assert.equal(await db.products.count(),0)
 console.log('Seeded one approved supplier and exact two-level category; no products, uploads or orders.')
}finally{await db.$disconnect()}
