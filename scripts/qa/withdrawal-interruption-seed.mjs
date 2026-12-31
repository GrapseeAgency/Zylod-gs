import {db} from '../../src/lib/db.ts'
import {createSession} from '../../src/lib/auth.ts'
import {realpathSync,mkdtempSync,writeFileSync} from 'node:fs'
const f=process.env.DATABASE_URL?.slice(5);if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!/^\/tmp\/zylod-withdrawal-browser-[\w-]+\.sqlite$/.test(f||'')||realpathSync(f)!==f)throw Error('New disposable fixture required')
try{
 if(await db.users.count())throw Error('Fresh users required')
 const cases=[]
 for(const width of [320,360,768,1440])for(const buyer of [true,false]){
  const role=buyer?'buyer':'supplier',signedRole=!buyer&&[320,768].includes(width)?'buyer':role,u=await db.users.create({data:{userType:signedRole,authProvider:'email'}})
  const profile=await db.supplierProfiles.create({data:{userId:u.id,companyName:'Private fixture mill',...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'fixture']))}})
  await db.wallets.create({data:{userId:u.id,balance:180.02,currency:'BDT'}})
  await db.buyerPayouts.create({data:{userId:u.id,amount:5.01,method:'bank_transfer',status:'pending',destination:'Synthetic existing buyer destination'}})
  await db.sellerPayouts.create({data:{supplierId:profile.id,amount:10.01,method:'bank_transfer',status:'processing',destination:'Synthetic existing supplier destination'}})
  cases.push({id:u.id,token:await createSession(u.id),role,signedRole,width,bn:width===320||width===768,committed:(width===320||width===1440)===buyer})
 }
 const dir=mkdtempSync('/tmp/zylod-withdrawal-browser-'),path=dir+'/fixture.json';writeFileSync(path,JSON.stringify(cases),{mode:0o600});console.log(path)
}finally{await db.$disconnect()}
