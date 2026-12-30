// Public directory reads, synthetic facilities only. Never provision, reserve or assign real stock.
import assert from 'node:assert/strict'
import {realpathSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
const base=new URL(process.env.QA_BASE??'http://127.0.0.1:3424')
const file=(process.env.DATABASE_URL??'').slice(5)
const root=process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP?realpathSync(process.env.RUNNER_TEMP):'/tmp'
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||base.protocol!=='http:'||!['127.0.0.1','localhost'].includes(base.hostname)||base.pathname!=='/'||base.username||base.password||base.search||base.hash||!file.startsWith(root+'/')||process.env.DATABASE_URL!=='file:'+realpathSync(file))throw Error('Fresh local disposable API/SQLite fixture required')
const {PrismaClient}=await import('@prisma/client'),db=new PrismaClient(),tag=randomUUID(),at=new Date('2025-01-01T00:00:00Z')
let checks=0
const check=(name,test)=>{assert(test,name);checks++;console.log('PASS',name)}
async function read(params={}){const r=await fetch(base.origin+'/api/warehouses?'+new URLSearchParams(params));return {status:r.status,...await r.json()}}
try{
 const publicIds=[],north=[],extra=[]
 // Stay within the product's eight-location cap per store. Shared timestamps exercise deterministic ties.
 for(let i=0;i<15;i++){
   const supplier=await db.users.create({data:{userType:'supplier',authProvider:'email',accountStatus:i===14?'suspended':'active'}})
   const store=await db.supplierProfiles.create({data:{userId:supplier.id,companyName:'Warehouse test '+tag,
     nidNumber:'synthetic',nidFrontImageUrl:'fixture',nidBackImageUrl:'fixture',tradeLicenseNumber:'synthetic',
     tradeLicenseImageUrl:'fixture',tinNumber:'synthetic',bankAccountName:'fixture',bankAccountNumber:'fixture',bankName:'fixture',branch:'fixture',verificationStatus:i===13?'pending':'approved'}})
   const locations=Array.from({length:8},(_,j)=>({id:'W-'+tag+'-'+String(i*8+j).padStart(4,'0'),supplierId:store.id,name:'Facility '+tag,city:'Test city',district:j%2?'South':'North',addressLine1:'Fixture site',isActive:!(i===12&&j===7),createdAt:at}))
   await db.warehouseLocations.createMany({data:locations})
   for(const x of locations)if(i<13&&x.isActive){publicIds.push(x.id);if(x.district==='North')north.push(x.id)}else extra.push(x.id)
 }
 const all=await read({q:tag}),first=all.data
 assert.equal(all.total,103); assert.equal(first.length,100)
 if(process.env.QA_WAREHOUSE_DIRECTORY_BASELINE==='1'){
   const attempt=await read({q:tag,page:'2'})
   check('before change the API repeatedly returns the same 100 of 103 real facilities',all.pagination===undefined&&attempt.count===100&&attempt.data.map(x=>x.id).join()===first.map(x=>x.id).join())
 }else{
   check('legacy first page shape and count remain; true 103 eligible sites not false stock',all.count===100&&all.allDistrictTotal===103&&all.pagination.hasMore===true&&all.pagination.limit===100&&all.pagination.page===1&&all.locationReservationsEnabled===false&&!all.locationInventoryTracked)
   const last=await read({q:tag,cursor:all.pagination.nextCursor}),second=await read({q:tag,page:'2'})
   const merged=[...first,...last.data].map(x=>x.id)
   check('cursor and numbered continuation reach identical final three despite tied creation times',last.count===3&&last.pagination.page===2&&!last.pagination.hasMore&&last.pagination.nextCursor===null&&last.data.map(x=>x.id).join()===second.data.map(x=>x.id).join())
   check('all 103 eligible sites exactly once, no inactive location, pending or suspended store',new Set(merged).size===103&&publicIds.every(id=>merged.includes(id))&&extra.every(id=>!merged.includes(id)))
   const filtered=await read({q:tag,district:'North',limit:'25'}),more=await read({q:tag,district:'North',limit:'25',cursor:filtered.pagination.nextCursor})
   check('district totals and chips reflect real search cohort; pagination keeps district',filtered.total===north.length&&filtered.allDistrictTotal===103&&filtered.districts.join(',')==='North,South'&&more.data.every(x=>x.district==='North')&&filtered.data.every(x=>!more.data.some(y=>y.id===x.id)))
   const hidden=await read({q:tag,cursor:extra[0]})
   check('nonmatching continuation explicitly requires refresh',hidden.status===400&&!hidden.data)
   const removed=filtered.pagination.nextCursor;await db.warehouseLocations.update({where:{id:removed},data:{isActive:false}})
   check('facility withdrawn between pages requires restart instead of a silent rewind',(await read({q:tag,district:'North',cursor:removed})).status===400)
   const empty=await read({q:'no-facility-'+tag})
   check('empty search has zero count, no invented districts or pickup promises',empty.total===0&&empty.allDistrictTotal===0&&!empty.pagination.hasMore&&empty.districts.length===0&&!empty.locationReservationsEnabled)
   check('directory is read-only; no order or allocation created',await db.orders.count()===0&&await db.warehouseSkuLocationStocks.count()===0)
 }
 console.log('Public warehouse directory checks',checks,'passed')
}catch(e){console.error(e);process.exitCode=1}finally{await db.$disconnect()}
