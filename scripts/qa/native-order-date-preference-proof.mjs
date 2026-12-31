import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {realpathSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
const f=process.env.DATABASE_URL?.slice(5),base=process.env.QA_BASE,cp=process.env.NATIVE_DATE_CP
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!/^\/tmp\/zylod-native-date-[\w-]+\.sqlite$/.test(f||'')||realpathSync(f)!==f||!/^http:\/\/127\.0\.0\.1:\d+$/.test(base||'')||!cp)throw Error('Dedicated synthetic date preference database required')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts'),tokens={}
try{
 assert.equal(await db.users.count(),0)
 for(const [id,userType] of [['buyer','buyer'],['other','buyer'],['open','supplier'],['closed','supplier'],['unrelated','supplier'],['admin','admin']]){
  await db.users.create({data:{id,userType,authProvider:'email'}});tokens[id]=await createSession(id)
  if(userType==='supplier')await db.supplierProfiles.create({data:{id:id+'-mill',userId:id,companyName:'Fixture '+id,...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(k=>[k,'fixture']))}})
 }
 for(const id of ['o','previous','empty','archived'])await db.orders.create({data:{id,orderNumber:'QA-preference-'+id,buyerId:'buyer',totalAmount:99,paymentStatus:'unpaid'}})
 for(const [id,orderId,supplierId,status] of [['s','o','open-mill','shipped'],['s2','o','open-mill','packed'],['s3','o','closed-mill','delivered'],['s4','o','closed-mill','cancelled'],['l','previous','open-mill','confirmed'],['a','archived','closed-mill','returned']])await db.subOrders.create({data:{id,orderId,supplierId,status,subtotal:50}})
 const date=new Date(Date.now()+5*86400000).toISOString().slice(0,10),key=randomUUID()
 const snapshot=async()=>JSON.stringify({orders:await db.orders.findMany(),financial:await db.payments.findMany(),wallet:await db.walletTransactions.findMany(),appointments:await db.buyerWindowBookings.findMany()})
 const orig=await snapshot()
 function run(phase){const v=spawnSync('java',['-cp',cp,'com.zylod.wholesale.ui.delivery.NativeOrderDatePreferenceProofKt'],{input:[tokens.buyer,tokens.other,phase,key,date].join('\n')+'\n',encoding:'utf8',timeout:90000})
   if(v.status!==0)throw Error(v.stderr.slice(-1500));console.log(v.stdout.trim())}
 run('before');const initial=await db.orderReschedules.findFirstOrThrow({where:{orderId:'o'}})
 await db.orderReschedules.update({where:{id:initial.id},data:{status:'superseded',instructions:'Later synthetic correction'}})
 const later=await fetch(base+'/api/orders/o/reschedule',{method:'POST',headers:{Authorization:'Bearer '+tokens.buyer,'Content-Type':'application/json','Idempotency-Key':randomUUID()},body:JSON.stringify({requestedDate:date,window:'afternoon',instructions:'A later synthetic request'})});assert.equal(later.status,201)
 await db.subOrders.updateMany({where:{orderId:'o'},data:{status:'delivered'}});run('after');assert.equal(await snapshot(),orig);assert.equal(await db.notifications.count(),2);assert.equal(await db.buyerRescheduleFilings.count(),2)
 const stamp=new Date('2025-02-01T12:00:00Z');await db.orderReschedules.createMany({data:Array.from({length:54},(_,i)=>({id:'qa-native-old-'+String(i).padStart(3,'0'),orderId:'o',buyerId:'buyer',requestedDate:stamp,window:'morning',instructions:'Earlier '+i,status:'superseded',createdAt:stamp}))})
 await db.orderReschedules.create({data:{orderId:'previous',buyerId:'buyer',requestedDate:stamp,window:'morning',instructions:'FOREIGN SYNTHETIC NOTE',status:'superseded'}})
 run('history');assert.equal(await snapshot(),orig);assert.equal(await db.notifications.count(),2);assert.equal(await db.buyerRescheduleFilings.count(),2)
 console.log('Two synthetic preferences, one eligible supplier notice each; exact original survived another date request and closed order. Zero appointments or financial mutations.')
}finally{await db.$disconnect()}
