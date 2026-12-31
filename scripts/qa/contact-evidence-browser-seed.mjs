import {mkdtempSync,realpathSync,writeFileSync} from 'node:fs'
const f=process.env.DATABASE_URL?.slice(5);if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!f||!/^\/tmp\/zylod-contact-browser-[\w-]+\.sqlite$/.test(f)||realpathSync(f)!==f)throw Error('Disposable browser fixture only')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
try{if(await db.users.count())throw Error('Empty database required');const d={};for(const n of [320,360,768,1440]){d[n]={};for(const group of ['complete','verified','supplier']){const id='contact'+n+group;await db.users.create({data:{id,userType:group==='supplier'?'supplier':'buyer',authProvider:'email',email:group==='complete'?null:id+'@example.invalid',isEmailVerified:group==='complete',phone:group==='verified'?'+88017'+String(n).padStart(8,'0'):null,isPhoneVerified:group==='verified'}})
 if(group==='supplier')await db.supplierProfiles.create({data:{userId:id,companyName:'Synthetic workshop '+n,verificationStatus:'pending',...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'test']))}})
 else await db.buyerProfiles.create({data:{userId:id,fullName:'Synthetic buyer '+n,businessName:'Actual buyer business '+n,businessType:'retailer',isProfileComplete:group==='complete',profileCompletionPct:group==='complete'?100:35}})
 d[n][group]={id,token:await createSession(id)}
 }}const x=mkdtempSync('/tmp/zylod-contact-ui-')+'/fixture.json';writeFileSync(x,JSON.stringify(d),{mode:0o600});console.log(x)
}finally{await db.$disconnect()}
