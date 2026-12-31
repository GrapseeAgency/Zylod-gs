import {realpathSync,mkdtempSync,writeFileSync} from 'node:fs'
const file=process.env.DATABASE_URL?.slice(5)
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!file||!/^\/tmp\/zylod-collection-ui-[\w-]+\.sqlite$/.test(file)||realpathSync(file)!==file)throw Error('Disposable directory fixture required')
const {db}=await import('../../src/lib/db.ts'),{createSession}=await import('../../src/lib/auth.ts')
try{
 if(await db.users.count())throw Error('Nonempty database')
 const a={};for(const width of [320,360,768,1440]){a[width]={};for(const role of ['buyer','supplier']){
  const id=role+width;await db.users.create({data:{id,userType:role,authProvider:'email'}});a[width][role]={id,token:await createSession(id)}
  if(role==='supplier'){const sid='p'+width;await db.supplierProfiles.create({data:{id:sid,userId:id,verificationStatus:'approved',companyName:'Synthetic firm '+width,...Object.fromEntries(['nidNumber','nidFrontImageUrl','nidBackImageUrl','tradeLicenseNumber','tradeLicenseImageUrl','tinNumber','bankAccountName','bankAccountNumber','bankName','branch'].map(s=>[s,'test']))}})
  await db.warehouseLocations.create({data:{supplierId:sid,name:'Ship-from-only-'+width,addressLine1:'Not a collection point',city:'ঢাকা',district:'ঢাকা'}})
  const stamp=new Date('2026-01-19T00:00:00Z');await db.supplierPickupPoints.createMany({data:Array.from({length:14},(_,i)=>{const n=String(i).padStart(2,'0'),name='Archive '+width+'-'+n,district='Archive-'+width,details={name,district,publicAddress:'Public archive '+n,city:'Town',coordinates:null,openingHours:null,declaredDailyVisits:null};return {id:'archive-'+width+'-'+n,supplierId:sid,ownerUserId:id,requestKey:'fixture-key-'+width+'-'+n,creationIntent:JSON.stringify(details),name,district,publicAddress:details.publicAddress,city:details.city,createdAt:stamp}})})}
 }}
 const f=mkdtempSync('/tmp/zylod-collection-ui-')+'/actors.json';writeFileSync(f,JSON.stringify(a),{mode:0o600});console.log(f)
}finally{await db.$disconnect()}
