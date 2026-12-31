import {mkdtempSync,writeFileSync,realpathSync} from 'node:fs'
const path=process.env.DATABASE_URL?.slice(5);if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!path||!/^\/tmp\/zylod-appearance-choice-ui[\w-]*\.sqlite$/.test(path)||realpathSync(path)!==path)throw Error('Disposable fixture only')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
try{if(await db.users.count())throw Error('Expected empty fixture');const a={};for(const w of [320,360,768,1440]){const id='appearance'+w;await db.users.create({data:{id,userType:'buyer',authProvider:'email'}});await db.userSettings.create({data:{userId:id,profileVisibility:'private'}});a[w]={id,token:await createSession(id)}}
const file=mkdtempSync('/tmp/zylod-appearance-ui-')+'/actors.json';writeFileSync(file,JSON.stringify(a),{mode:0o600});console.log(file)}finally{await db.$disconnect()}
