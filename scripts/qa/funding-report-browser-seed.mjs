import {mkdtempSync,writeFileSync,realpathSync} from 'node:fs'
const path=process.env.DATABASE_URL?.slice(5);if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!/^\/tmp\/zylod-funding-original-ui[\w-]*\.sqlite$/.test(path??'')||realpathSync(path)!==path)throw Error('Fresh local funding report fixture only')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
try{if(await db.users.count())throw Error('New isolated records only');const data=[]
 for(const w of [320,360,768,1440]){const id='report-buyer-'+w;await db.users.create({data:{id,userType:'buyer',authProvider:'email',email:id+'@example.invalid',isEmailVerified:true}})
 await db.walletTopups.createMany({data:Array.from({length:43},(_,i)=>({id:'report-'+w+'-'+String(i).padStart(2,'0'),userId:id,provider:'bank_transfer',reference:'private-archive-'+w+'-'+String(i).padStart(4,'0'),amount:15.25,currency:'BDT',status:i%8===0?'credited':'pending',createdAt:new Date('2024-01-01'),claimDetails:{senderNumber:'PRIVATE-SENDER',note:'PRIVATE-STAFF-NOTE'}}))});data.push({w,id,token:await createSession(id)})}
 const loc=mkdtempSync('/tmp/zylod-funding-report-browser-')+'/fixture.json';writeFileSync(loc,JSON.stringify(data),{mode:0o600});console.log(loc)
}finally{await db.$disconnect()}
