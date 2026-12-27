import assert from 'node:assert/strict'
import {PrismaClient} from '@prisma/client'
const base=process.env.QA_BASE??'http://127.0.0.1:3147'
if(!['localhost','127.0.0.1'].includes(new URL(base).hostname)||process.env.ZYLOD_QA_DISPOSABLE_DB!=='1')throw Error('Local disposable DB required')
const db=new PrismaClient()
try{
 const before=await db.creditLines.count(), logs=await db.auditLogs.count(), orders=await db.subOrders.count()
 const reg=await fetch(base+'/api/auth/register',{method:'POST',headers:{'Content-Type':'application/json','X-Forwarded-For':'192.0.2.21'},body:JSON.stringify({userType:'buyer',authProvider:'email',email:'offertest-'+Date.now()+'@example.invalid',password:'LocalFixture-1234!'})})
 assert.equal(reg.status,201)
 const {token}=await reg.json()
 for(const [path,method] of [['/api/credits/limit','GET'],['/api/credits/score','GET'],['/api/credits/limit','POST'],['/api/orders/placeholder/exchange','POST']]){
  const res=await fetch(base+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},...(method==='POST'?{body:'{}'}:{})})
  assert.equal(res.status,503)
  assert.match((await res.json()).code,/UNAVAILABLE$/)
 }
 assert.equal(await db.creditLines.count(),before)
 assert.equal(await db.auditLogs.count(),logs)
 assert.equal(await db.subOrders.count(),orders)
 console.log('PASS unavailable offers do not create a fake credit or exchange')
} finally {await db.$disconnect()}
