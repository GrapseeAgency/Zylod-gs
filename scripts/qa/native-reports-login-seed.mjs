import {realpathSync} from 'node:fs'
import assert from 'node:assert/strict'
import bcrypt from 'bcryptjs'
const kind=process.argv[2],files={insights:['native-sales-insights.db','merchant']};assert(Object.hasOwn(files,kind))
const [file,owner]=files[kind];assert.equal(process.env.ZYLOD_QA_DISPOSABLE_DB,'1');assert.equal(process.env.DATABASE_URL,'file:../db/'+file);assert(realpathSync('db/'+file).endsWith('/db/'+file))
const email=process.env.QA_REPORT_EMAIL,pw=process.env.QA_REPORT_PASSWORD;assert(/^report[a-f0-9]+@example\.invalid$/.test(email)&&pw.length>=12)
const {db}=await import('../../src/lib/db.ts')
try{const s=await db.supplierProfiles.findUniqueOrThrow({where:{userId:owner}});assert.equal(s.verificationStatus,'approved');await db.users.update({where:{id:owner},data:{email,passwordHash:await bcrypt.hash(pw,10),authProvider:'email',isEmailVerified:true}});console.log('Prepared ephemeral signed-in Android report reader.')}finally{await db.$disconnect()}
