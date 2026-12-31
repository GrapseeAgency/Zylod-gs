import {mkdtempSync,realpathSync,writeFileSync} from 'node:fs'
const f=process.env.DATABASE_URL?.slice(5)
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!f||!/^\/tmp\/zylod-avatar-ui-[\w-]+\.sqlite$/.test(f)||realpathSync(f)!==f)throw Error('Disallowed fixture')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
try{if(await db.users.count())throw Error('Fresh database required');const users={};for(const n of [320,360,768,1440]){const id='photo-buyer-'+n;await db.users.create({data:{id,userType:'buyer',authProvider:'email'}});await db.buyerProfiles.create({data:{userId:id,fullName:'Photo Buyer '+n,businessType:'individual'}});users[n]={id,token:await createSession(id)}}
const path=mkdtempSync('/tmp/zylod-avatar-ui-')+'/actors.json';writeFileSync(path,JSON.stringify(users),{mode:0o600});console.log(path)}finally{await db.$disconnect()}
