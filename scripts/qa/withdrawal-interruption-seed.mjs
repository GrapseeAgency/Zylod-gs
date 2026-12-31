import {db} from '../../src/lib/db.ts'
import {createSession} from '../../src/lib/auth.ts'
import {realpathSync,mkdtempSync,writeFileSync} from 'node:fs'
const f=process.env.DATABASE_URL?.slice(5);if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!/^\/tmp\/zylod-withdrawal-browser-[\w-]+\.sqlite$/.test(f||'')||realpathSync(f)!==f)throw Error('New disposable fixture required')
try{
 if(await db.users.count())throw Error('Fresh users required')
 const cases=[]
 for(const width of [320,360,768,1440])for(const buyer of [true,false]){
  const role=buyer?'buyer':'supplier',u=await db.users.create({data:{userType:role,authProvider:'email'}})
  if(!buyer)await db.supplierProfiles.create({data:{userId:u.id,companyName:'Private fixture mill',...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'fixture']))}})
  await db.wallets.create({data:{userId:u.id,balance:180.02,currency:'BDT'}})
  cases.push({id:u.id,token:await createSession(u.id),role,width,bn:width===320||width===768,committed:(width===320||width===1440)===buyer})
 }
 const dir=mkdtempSync('/tmp/zylod-withdrawal-browser-'),path=dir+'/fixture.json';writeFileSync(path,JSON.stringify(cases),{mode:0o600});console.log(path)
}finally{await db.$disconnect()}
