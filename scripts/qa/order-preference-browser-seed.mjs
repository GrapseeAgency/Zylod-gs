import {writeFileSync,realpathSync} from 'node:fs'
const f=process.env.DATABASE_URL?.slice(5),out=process.argv[2]
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!f||!/^\/tmp\/zylod-reschedule-original-browser-[\w-]+\.sqlite$/.test(f)||f!==realpathSync(f)||!/^\/tmp\/zylod-reschedule-original-[\w-]+\/actors\.json$/.test(out))throw Error('Dedicated disposable site fixture only')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
try{
 if(await db.users.count())throw Error('Fixture is not empty')
 const actors={};for(const id of ['open','closed']){await db.users.create({data:{id,userType:'supplier',authProvider:'email'}});actors[id]={id,token:await createSession(id)}
  await db.supplierProfiles.create({data:{id:id+'-mill',userId:id,companyName:'Synthetic '+id,verificationStatus:'approved',...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'fixture']))}})
 }
 for(const w of [320,360,768,1440]){const id='buyer-'+w;await db.users.create({data:{id,userType:'buyer',authProvider:'email'}});actors[w]={id,token:await createSession(id)}
  await db.orders.create({data:{id:'o-'+w,orderNumber:'QA-PREF-'+w,buyerId:id,totalAmount:12,paymentStatus:'unpaid'}})
  for(const [owner,status] of [['open','shipped'],['closed','delivered']])await db.subOrders.create({data:{id:'s-'+owner+'-'+w,orderId:'o-'+w,supplierId:owner+'-mill',status,subtotal:6}})
 }
 writeFileSync(out,JSON.stringify(actors),{mode:0o600})
}finally{await db.$disconnect()}
