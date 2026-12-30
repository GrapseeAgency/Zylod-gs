import assert from 'node:assert/strict'
import {realpathSync,writeFileSync} from 'node:fs'
const path=process.env.DATABASE_URL?.slice(5)
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!/^\/tmp\/zylod-card-reference-ui-[a-zA-Z0-9-]+\.sqlite$/.test(path||'')||realpathSync(path)!==path)throw Error('Dedicated synthetic card-reference database required')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
try{
 assert.equal(await db.users.count(),0)
 const buyers=[]
 for(const [i,id] of ['buyer-one','buyer-two','buyer-three','buyer-four'].entries()){
  await db.users.create({data:{id,userType:'buyer',authProvider:'email'}});buyers.push({id,token:await createSession(id)})
  // Empty legacy metadata and a synthetic four-character reference only, never a complete card or other credential.
  await db.paymentMethods.create({data:{id:'partial-'+i,userId:id,type:'card',label:'Synthetic legacy record',accountNumber:'',isDefault:false}})
  await db.paymentMethods.create({data:{id:'suffix-'+i,userId:id,type:'debit',label:'Synthetic suffix',accountNumber:'000'+i,isDefault:false}})
 }
 writeFileSync(path+'.fixture.json',JSON.stringify({buyers}),{mode:0o600});console.log('Created four synthetic owners with reference-only records; no financial instruments or charges.')
}finally{await db.$disconnect()}
