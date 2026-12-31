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
 await db.legalDocuments.create({data:{docType:'shipping_policy',titleEn:'Fixture policy',titleBn:'ডেলিভারির পরীক্ষামূলক নীতি',contentEn:'Fixture shipping terms only.',contentBn:'প্রকাশিত স্থানীয় নীতির পরীক্ষামূলক পাঠ।',version:'QA-1'}})
 await db.faqItems.createMany({data:[{id:'fixture-shipping-answer',category:'shipping_policy',questionEn:'Fixture question?',answerEn:'Published fixture.',questionBn:'পরীক্ষার প্রশ্ন?',answerBn:'পরীক্ষার প্রকাশিত উত্তর।'},{category:'return_policy',questionEn:'Other',answerEn:'Not shipping'},{category:'shipping_policy',questionEn:'withdrawn',answerEn:'Hidden',isActive:false}]})
 const first=await read({q:tag,district:'North',limit:'25'});const anchor=first.pagination.nextCursor
 const invoke=async phase=>{const {spawn}=await import('node:child_process');const proc=spawn('java',['-cp',process.env.NATIVE_PUBLIC_CP,'com.zylod.wholesale.ui.logistics.NativeWarehousePolicyProofKt'],{stdio:['pipe','inherit','inherit']});const done=new Promise((res,rej)=>{proc.once('error',rej);proc.once('exit',n=>n===0?res():rej(Error('Native driver failed: '+n)))})
 proc.stdin.end([tag,phase,anchor].join(String.fromCharCode(10))+String.fromCharCode(10));await done}
 await invoke('current')
 await db.warehouseLocations.update({where:{id:anchor},data:{isActive:false}})
 await db.legalDocuments.update({where:{docType:'shipping_policy'},data:{isActive:false}})
 await db.faqItems.update({where:{id:'fixture-shipping-answer'},data:{isActive:false}})
 await invoke('withdrawn')
 check('no stock, order, carrier, booking or consent mutations',!await db.orders.count()&&!await db.warehouseSkuLocationStocks.count()&&!await db.payments.count())
}catch(e){console.error(e);process.exitCode=1}finally{await db.$disconnect()}
