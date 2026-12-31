import {db} from '../../src/lib/db.ts'
import {createSession} from '../../src/lib/auth.ts'
import {realpathSync,mkdtempSync,writeFileSync} from 'node:fs'
const file=process.env.DATABASE_URL?.slice(5);if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!/^\/tmp\/zylod-trade-terms-[\w-]+\.sqlite$/.test(file||'')||realpathSync(file)!==file)throw Error('Fresh disposable trade policy fixture required')
try{
 if(await db.users.count())throw Error('New database only')
 const admin=await db.users.create({data:{userType:'admin',authProvider:'email'}}),buyer=await db.users.create({data:{userType:'buyer',authProvider:'email'}})
 for(const type of ['shipping_policy','wholesale_terms','buyer_terms','supplier_terms','wholesale_agreement','return_policy','refund_policy']){
  await db.faqItems.create({data:{category:type,questionEn:'Fixture question '+type,answerEn:'Published answer '+type,questionBn:'পরীক্ষার প্রশ্ন '+type,answerBn:'প্রকাশিত উত্তর '+type}})
  await db.faqItems.create({data:{category:type,questionEn:'Hidden question '+type,answerEn:'Hidden answer '+type,isActive:false}})
 }
 const dir=mkdtempSync('/tmp/zylod-trade-terms-'),path=dir+'/fixture.json'
 writeFileSync(path,JSON.stringify({adminToken:await createSession(admin.id),buyer:{id:buyer.id,token:await createSession(buyer.id)}}),{mode:0o600});console.log(path)
}finally{await db.$disconnect()}
