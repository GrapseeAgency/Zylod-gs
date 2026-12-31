import {mkdtempSync,writeFileSync,realpathSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
const f=process.env.DATABASE_URL?.slice(5);if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!f||!/^\/tmp\/zylod-data-rights-reviewed-ui[\w-]*\.sqlite$/.test(f)||realpathSync(f)!==f)throw Error('New local privacy fixture required')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts'),bcrypt=(await import('bcryptjs')).default
try{if(await db.users.count())throw Error('New fixture required');await db.legalDocuments.create({data:{docType:'privacy_policy',titleEn:'Synthetic policy',contentEn:'Private fixture. No statutory claim.',contentBn:'পরীক্ষার প্রকাশিত নীতি।'}})
 const actors={};for(const n of [320,360,768,1440]){const id='rightsb'+n,pw='SyntheticQA-'+randomUUID(),email=id+'@example.invalid';await db.users.create({data:{id,email,passwordHash:await bcrypt.hash(pw,10),authProvider:'email',userType:'buyer'}});await db.wallets.create({data:{userId:id,balance:2.50,currency:'BDT'}});actors[n]={id,pw,email,token:await createSession(id)};await db.contactSubmissions.createMany({data:Array.from({length:21},(_,i)=>({id:id+'legacy'+String(i).padStart(2,'0'),name:'Synthetic legacy',email,subject:'Data Rights Request: DELETION',category:'data_rights',message:'Synthetic historical fixture',userId:id,createdAt:new Date('2020-01-01T00:00:00Z')}))})}
 const path=mkdtempSync('/tmp/zylod-rights-ui-')+'/actors.json';writeFileSync(path,JSON.stringify(actors),{mode:0o600});console.log(path)
}finally{await db.$disconnect()}
