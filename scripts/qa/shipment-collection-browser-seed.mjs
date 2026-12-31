import {realpathSync,mkdtempSync,writeFileSync} from 'node:fs'
const file=process.env.DATABASE_URL?.slice(5);if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!file||!/^\/tmp\/zylod-collection-ui-offers[\w-]*\.sqlite$/.test(file)||file!==realpathSync(file))throw Error('Only isolated shipment-offer fixtures')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
try{if(await db.users.count())throw Error('Empty database required');const actors={}
for(const width of [320,360,768,1440]){
 const supplier='supplier-'+width,buyer='buyer-'+width,sid='firm-'+width,order='o-'+width,sub='s-'+width;actors[width]={}
 for(const [id,userType] of [[supplier,'supplier'],[buyer,'buyer']]){await db.users.create({data:{id,authProvider:'email',userType,accountStatus:'active'}});actors[width][userType]={id,token:await createSession(id)}}
 await db.supplierProfiles.create({data:{id:sid,userId:supplier,verificationStatus:'approved',companyName:'Synthetic firm '+width,...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(s=>[s,'test']))}})
 await db.orders.create({data:{id:order,buyerId:buyer,orderNumber:'COLLECT-QA-'+width,totalAmount:100,paymentStatus:'unpaid'}})
 for(const id of [sub,'sibling-'+width])await db.subOrders.create({data:{id,orderId:order,supplierId:sid,subtotal:50,status:'confirmed'}})
 for(const num of [1,2]){const name='Public location '+width+'-'+num,publicAddress='Dock '+num+' for '+width,details={name,district:'Test district',city:'Test city',publicAddress,coordinates:null,openingHours:null,declaredDailyVisits:null};await db.supplierPickupPoints.create({data:{id:'p-'+width+'-'+num,supplierId:sid,ownerUserId:supplier,requestKey:'qa-key-published-'+width+'-'+num,creationIntent:JSON.stringify(details),name,district:details.district,city:details.city,publicAddress}})}
}
const f=mkdtempSync('/tmp/zylod-collection-ui-')+'/actors.json';writeFileSync(f,JSON.stringify(actors),{mode:0o600});console.log(f)
}finally{await db.$disconnect()}
