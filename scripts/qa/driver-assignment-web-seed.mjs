import {writeFileSync,realpathSync} from 'node:fs'
const f=process.env.DATABASE_URL?.slice(5),out=process.argv[2]
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!f||!/^\/tmp\/zylod-driver-desk-[\w-]+\.sqlite$/.test(f)||f!==realpathSync(f)||!/^\/tmp\/zylod-driver-desk-[\w-]+\/actors\.json$/.test(out))throw Error('Dedicated fresh local driver desk only')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
try{
 if(await db.users.count())throw Error('Fixture is not fresh')
 for(const [id,userType] of [['admin','admin'],['buyer','buyer'],['seller','supplier']])await db.users.create({data:{id,authProvider:'email',userType}})
 await db.supplierProfiles.create({data:{id:'mill',userId:'seller',companyName:'Synthetic mill',...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'fixture']))}})
 await db.orders.create({data:{id:'o',orderNumber:'QA-DRIVER-DESK',buyerId:'buyer',totalAmount:23,paymentStatus:'unpaid'}})
 for(let n=0;n<23;n++)await db.subOrders.create({data:{id:'desk-'+String(n).padStart(2,'0'),orderId:'o',supplierId:'mill',status:'shipped',subtotal:1}})
 writeFileSync(out,JSON.stringify({admin:await createSession('admin'),buyer:await createSession('buyer')}),{mode:0o600})
}finally{await db.$disconnect()}
