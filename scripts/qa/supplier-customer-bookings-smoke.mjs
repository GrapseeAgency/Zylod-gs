// Real seller customer booking HTTP acceptance; isolated DB, no providers.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
const base=new URL(process.env.QA_BASE??'http://127.0.0.1:3147')
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||base.protocol!=='http:'||!['127.0.0.1','localhost'].includes(base.hostname)||base.pathname!=='/'||base.username||base.password||base.search||base.hash)throw Error('Fresh disposable fixture and loopback API required')
const { PrismaClient }=await import('@prisma/client')
const { realpathSync }=await import('node:fs')
const file=(process.env.DATABASE_URL??'').slice(5)
const root=process.env.GITHUB_ACTIONS==='true' && process.env.RUNNER_TEMP?realpathSync(process.env.RUNNER_TEMP):'/tmp'
if(!file.startsWith(root+'/') || process.env.DATABASE_URL!=='file:'+realpathSync(file))throw Error('An isolated disposable SQLite database is required')
const db=new PrismaClient()
const pw='Local!Qa9-'+randomUUID(),tag=randomUUID(),checks=[]
function check(name,cond,detail=''){checks.push({name,ok:!!cond});console.log(`${cond?'PASS':'FAIL'} ${name} ${typeof detail==='string'?detail:JSON.stringify(detail)}`);assert(cond,name)}
function session(origin=base.origin){let token='';return async(path,body,method=body===undefined?'GET':'POST',extra={})=>{const r=await fetch(origin+path,{method,headers:{...extra,...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:typeof body==='string'?body:JSON.stringify(body),signal:AbortSignal.timeout(95000)});const j=await r.json().catch(()=>({}));if(typeof j.token==='string')token=j.token;return {s:r.status,j,d:j.data??j}}}
const seller=session()
async function register(role,ss,label){const email=role+'-'+label+'-'+tag+'@example.invalid';const r=await ss('/api/auth/register',{email,password:pw,authProvider:'email',userType:role,fullName:'Disposable '+label,businessName:'Disposable QA',...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})});assert.equal(r.s,201,JSON.stringify(r.j));assert.equal((await ss('/api/auth/login',{email,password:pw})).s,200);return email}
try {
 const email=await register('supplier',seller,'seller'),u=await db.users.findUniqueOrThrow({where:{email}}),profile=await db.supplierProfiles.findUniqueOrThrow({where:{userId:u.id}})
 const at=new Date('2025-02-01T00:00:00Z'),ids=Array.from({length:103},(_,i)=>'cust-'+tag+'-'+String(i).padStart(3,'0'))
 await db.users.createMany({data:ids.map(id=>({id,userType:'buyer',authProvider:'email',email:id+'@example.invalid'}))})
 const orders=ids.map((buyerId,i)=>({id:'o-'+buyerId,buyerId,orderNumber:'SO-'+tag+'-'+i,totalAmount:10.25,paymentStatus:'unpaid',placedAt:at}))
 const extra='r-'+tag;orders.push({id:extra,buyerId:ids[0],orderNumber:'Repeat-'+tag,totalAmount:3.25,paymentStatus:'partial',placedAt:at})
 const reversed='rev-'+tag;orders.push({id:reversed,buyerId:ids[1],orderNumber:'Cancelled-'+tag,totalAmount:100,paymentStatus:'unpaid',placedAt:at})
 await db.orders.createMany({data:orders})
 const ships=ids.map((buyerId,i)=>({orderId:'o-'+buyerId,supplierId:profile.id,subtotal:i===1?6:10.25,status:i===1?'delivered':'pending'}))
 ships.push({orderId:'o-'+ids[1],supplierId:profile.id,subtotal:4.25,status:'pending'},
            {orderId:extra,supplierId:profile.id,subtotal:3.25,status:'delivered'},
            {orderId:reversed,supplierId:profile.id,subtotal:100,status:'cancelled'})
 await db.subOrders.createMany({data:ships})
 const first=await seller('/api/supplier/customers'),full=first.d;assert.equal(first.s,200,JSON.stringify(first.j))
 if(process.env.QA_CUSTOMER_BASELINE==='1'){
   check('prior summary omits genuine customers after 100 and counts same parent twice as repeat',full.summary.totalCustomers===100&&full.summary.repeatCustomers===2&&full.customers.find(r=>r.buyerId===ids[1]).ordersCount===2)
 }else{
   const summary=full.summary,expected=103*10.25+3.25
   check('full customer cohort despite first page limit',full.customers.length===100&&summary.totalCustomers===103&&full.pagination.hasMore===true&&summary.totalOrders===104&&summary.repeatCustomers===1&&summary.avgOrdersPerCustomer===1.01)
   check('all booked shipments reconciled without calling orders cash',summary.bookedMerchandiseBDT===expected&&summary.lifetimeValue===expected&&full.amountScope.includes('not a payment')&&await db.payments.count()===0)
   const page=await seller('/api/supplier/customers?page=2'),rows=[...full.customers,...page.d.customers]
   check('all 103 exactly once across tied amounts and previous 100-row boundary',new Set(rows.map(x=>x.buyerId)).size===103&&page.d.customers.length===3&&!page.d.pagination.hasMore&&page.d.summary.bookedMerchandiseBDT===expected)
   const a=rows.find(x=>x.buyerId===ids[0]),b=rows.find(x=>x.buyerId===ids[1])
   check('genuine repeat buyer has two orders including one open order, unchanged price evidence',a.repeat&&a.ordersCount===2&&a.deliveredCount===1&&a.openCount===1&&a.bookedMerchandiseBDT===13.5)
   check('two eligible shipments for one parent are not two purchases or a delivered order',!b.repeat&&b.ordersCount===1&&b.openCount===1&&b.deliveredCount===0&&b.bookedMerchandiseBDT===10.25)
   check('no customer payment or refund invented',await db.payments.count()===0&&await db.refunds.count()===0)
 }
 console.log('Customer booking checks',checks.length,'passed')
}catch(e){console.error(e);process.exitCode=1}finally{await db.$disconnect()}
