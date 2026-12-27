// Disposable operator configuration proof, no live service or real rate book.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {realpathSync} from 'node:fs'
import {PrismaClient} from '@prisma/client'
const configured=process.env.DATABASE_URL??'',base=new URL(process.env.QA_BASE??'http://127.0.0.1:3147')
if(!configured.startsWith('file:/'))throw Error('Disposable SQLite required')
const file=realpathSync(configured.slice(5)),root=process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP?realpathSync(process.env.RUNNER_TEMP):'/tmp'
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||configured!=='file:'+file||!file.startsWith(root+'/')||base.protocol!=='http:'||!['127.0.0.1','localhost'].includes(base.hostname)||base.pathname!=='/'||base.username||base.password||base.search||base.hash)throw Error('Disposable SQLite and exact loopback only')
const db=new PrismaClient()
let token='',checks=0
async function call(path,method='GET',body,status=200){
 const res=await fetch(base.origin+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),'Content-Type':'application/json','X-Forwarded-For':'192.0.2.1'},body:body===undefined?undefined:JSON.stringify(body)})
 const j=await res.json();assert.equal(res.status,status,method+' '+path+' '+JSON.stringify(j));checks++;return j
}
try{
 const admin=await call('/api/auth/register','POST',{userType:'admin',authProvider:'email',email:'admin-'+randomUUID()+'@example.invalid',password:randomUUID()+'-Aa1!',fullName:'Synthetic shipping configuration',adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET},201)
 token=admin.token
 const zone=(await call('/api/admin/shipping/zones','POST',{name:'Synthetic operator zone',districts:['Local fixture district']},201)).data.id
 const method=(await call('/api/admin/shipping/methods','POST',{name:'Synthetic operator method',estimatedDays:'Synthetic estimate only'},201)).data.id
 const body={zoneId:zone,methodId:method,weightMin:.125,weightMax:.25,price:21.25}
 await call('/api/admin/shipping/rates','POST',{...body,price:''},400)
 await call('/api/admin/shipping/rates','POST',{...body,price:21.251},400)
 await call('/api/admin/shipping/rates','POST',{...body,freeAbove:1.001},400)
 await call('/api/admin/shipping/rates','POST',{...body,weightMax:.1},400)
 const rate=(await call('/api/admin/shipping/rates','POST',body,201)).data
 assert.equal(rate.weightMin,.125);assert.equal(rate.weightMax,.25);assert.equal(rate.price,21.25);assert.equal(rate.freeAbove,null)
 const q=async(weight,subtotal='0')=>call('/api/shipping/quote?'+new URLSearchParams({district:'Local fixture district',weightKg:String(weight),subtotal}))
 assert.equal((await q(.124)).count,0);assert.equal((await q(.125)).data[0].price,21.25);assert.equal((await q(.25)).count,0)
 await call('/api/admin/shipping/rates','POST',{...body,weightMin:.2,weightMax:.4},409)
 await call('/api/admin/shipping/rates/'+rate.id,'PATCH',{price:21.251},400)
 await call('/api/admin/shipping/rates/'+rate.id,'PATCH',{freeAbove:3.001},400)
 assert.equal((await call('/api/admin/shipping/rates/'+rate.id,'PATCH',{freeAbove:0})).data.freeAbove,0)
 assert.equal((await q(.2)).data[0].price,0)
 assert.equal((await call('/api/admin/shipping/rates/'+rate.id,'PATCH',{freeAbove:null})).data.freeAbove,null)
 assert.equal((await q(.2)).data[0].price,21.25)
 const adjacent=(await call('/api/admin/shipping/rates','POST',{...body,weightMin:.25,weightMax:null,price:0,freeAbove:null},201)).data
 assert.equal((await q(.25)).data[0].rateId,adjacent.id);assert.equal((await q(.25)).data[0].price,0)
 await call('/api/admin/shipping/rates/'+rate.id,'PATCH',{weightMax:.3},409)
 const rows=(await call('/api/admin/shipping/rates')).data
 assert.equal(rows.length,2);assert.equal(rows.find(r=>r.id===rate.id).price,21.25)
 await call('/api/admin/delivery-methods','POST',{name:'Synthetic directory',price:''},400)
 await call('/api/admin/delivery-methods','POST',{name:'Synthetic directory',price:1.001},400)
 const dir=(await call('/api/admin/delivery-methods','POST',{name:'Synthetic directory',price:0,sortOrder:0},201)).data
 assert.equal(dir.price,0)
 await call('/api/admin/delivery-methods/'+dir.id,'PATCH',{price:1.001},400)
 assert.equal((await call('/api/admin/delivery-methods/'+dir.id,'PATCH',{price:12.34})).data.price,12.34)
 assert.equal((await call('/api/delivery-methods')).data[0].price,12.34)
 const stored=await db.shippingRates.findUniqueOrThrow({where:{id:rate.id}});assert.equal(stored.price,21.25);assert.equal(stored.freeAbove,null);assert.equal(stored.weightMax,.25)
 assert.equal(await db.shippingRates.count({where:{zoneId:zone,methodId:method}}),2)
 assert.equal(await db.auditLogs.count({where:{entityId:rate.id,action:'shipping_rate_created'}}),1)
 console.log(`Admin shipping configuration: ${checks} real HTTP checks passed; explicit zero/blank, exact BDT price, fractional kg boundary and edited quote verified.`)
}finally{await db.$disconnect()}
