import {writeFileSync,realpathSync} from 'node:fs'
const f=process.env.DATABASE_URL?.slice(5),out=process.argv[2]
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!f||!/^\/tmp\/zylod-delivery-chat-browser-[\w-]+\.sqlite$/.test(f)||f!==realpathSync(f)||!/^\/tmp\/zylod-delivery-chat-browser-[\w-]+\/actors\.json$/.test(out))throw Error('Disposable browser DB and private temporary JSON only')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
try{
 if(await db.users.count())throw Error('fixture not empty')
 await db.users.create({data:{id:'seller',authProvider:'email',userType:'supplier'}})
 await db.supplierProfiles.create({data:{id:'mill',userId:'seller',companyName:'Synthetic local firm',...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'fixture']))}})
 const actors={}
 for(const width of [320,360,768,1440]){actors[width]={}
  for(const role of ['buyer','driver']){const id=role+'-'+width;await db.users.create({data:{id,userType:role,authProvider:'email'}});actors[width][role]={id,token:await createSession(id)}}
  await db.orders.create({data:{id:'o-'+width,orderNumber:'QA-chat-'+width,buyerId:actors[width].buyer.id,totalAmount:1,paymentStatus:'unpaid'}})
  await db.subOrders.create({data:{id:'s-'+width,orderId:'o-'+width,supplierId:'mill',status:'shipped',subtotal:1}})
  await db.deliveryAssignments.create({data:{id:'a-'+width,subOrderId:'s-'+width,driverId:actors[width].driver.id,status:'active',assignedAt:new Date(Date.now()-86400000)}})
 }
 writeFileSync(out,JSON.stringify(actors),{mode:0o600})
}finally{await db.$disconnect()}
