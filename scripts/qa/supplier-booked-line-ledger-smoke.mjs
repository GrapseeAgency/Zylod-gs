// Real supplier booked line ledger HTTP acceptance; isolated DB, no providers.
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
const seller=session(),other=session(),buyer=session()
async function register(role,ss,label){const email=role+'-'+label+'-'+tag+'@example.invalid';const r=await ss('/api/auth/register',{email,password:pw,authProvider:'email',userType:role,fullName:'Disposable '+label,businessName:'Disposable QA',...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})});assert.equal(r.s,201,JSON.stringify(r.j));assert.equal((await ss('/api/auth/login',{email,password:pw})).s,200);return email}
try {
 const email=await register('supplier',seller,'one'),email2=await register('supplier',other,'two'),buyerEmail=await register('buyer',buyer,'buyer')
 const profile=async email=>(await db.supplierProfiles.findFirstOrThrow({where:{user:{email}}})).id
 const [a,b]=await Promise.all([profile(email),profile(email2)])
 const buyerId=(await db.users.findUniqueOrThrow({where:{email:buyerEmail}})).id
 const category=await db.categories.create({data:{name:'Ledger QA',slug:'qa-'+tag}})
 const makeProduct=async(supplierId,i)=>(await db.products.create({data:{supplierId,categoryId:category.id,name:'Current product '+i,slug:'ledger-'+tag+i,description:'Disposable goods',unit:'carton',stockQuantity:5,basePrice:20}})).id
 const pa=await makeProduct(a,1),pb=await makeProduct(b,2),prefix='l-'+tag+'-'
 const at1=new Date('2025-02-01T23:59:00Z'),at2=new Date('2025-02-02T00:01:00Z')
 const makeOrder=async(i,paid)=>db.orders.create({data:{buyerId,orderNumber:'QA-'+tag+'-'+i,totalAmount:paid?620:6.25,paymentStatus:paid?'paid':'unpaid',placedAt:paid?at2:at1,
 financialSnapshot:paid?JSON.stringify({version:2,shipments:[{items:[{id:prefix+'000',unit:'bundle',baseUnit:'kg',bundleSize:5,quantity:0.5}]}]}):null}})
 const [paid,unpaid]=await Promise.all([makeOrder(1,true),makeOrder(2,false)])
 const ship=async(supplierId,orderId,createdAt,subtotal,status)=>(await db.subOrders.create({data:{supplierId,orderId,createdAt,subtotal,status}})).id
 const [ps,us,os,cs]=await Promise.all([ship(a,paid.id,at2,605,'delivered'),ship(a,unpaid.id,at1,6.25,'pending'),ship(b,paid.id,at1,15,'delivered'),ship(a,unpaid.id,at1,100,'cancelled')])
 const rows=Array.from({length:500},(_,i)=>({id:prefix+String(i).padStart(3,'0'),subOrderId:ps,productId:pa,quantity:0.5,unitPrice:2.5,totalPrice:1.25}))
 rows.push({id:prefix+'500',subOrderId:us,productId:pb,quantity:1,unitPrice:2.75,totalPrice:2.75},
 {id:prefix+'501',subOrderId:us,productId:pa,quantity:1,unitPrice:3.5,totalPrice:3.5},
 {id:prefix+'502',subOrderId:os,productId:pa,quantity:1,unitPrice:15,totalPrice:15},
 {id:prefix+'503',subOrderId:cs,productId:pa,quantity:1,unitPrice:100,totalPrice:100})
 await db.orderItems.createMany({data:rows})
 const payment=await db.payments.create({data:{orderId:paid.id,method:'wallet',amount:620,status:'success',paidAt:at2}})
 const refund=await db.refunds.create({data:{returnRequestId:'disposable-'+tag,orderId:paid.id,buyerId,amount:7,method:'cash',reference:'qa-'+tag,status:'processed',processedById:'disposable-operator'}})
 const resp=await seller('/api/supplier/revenue'),d=resp.d;assert.equal(resp.s,200,JSON.stringify(resp.j))
 if(process.env.QA_LEDGER_BASELINE==='1'){
   check('prior report truncates totals to 500 lines and calls paid goods recognized',d.ledger.length===500&&d.summary.gross===625&&d.summary.recognized===625&&d.dailySeries.length===1)
   if(process.env.TZ==='Asia/Dhaka')check('prior report shifts shipment day to the previous UTC date in Dhaka',d.dailySeries[0].date==='2025-02-01')
 }else{
   const t=d.summary
   check('all eligible seller lines counted independently of selected page',t.totalLines===502&&d.pagination.total===502&&d.ledger.length===500&&t.grossLineValueBDT===631.25&&t.paidOrderLineValueBDT===625)
   check('recognized accounting revenue, receipts, refunds and seller entitlement are not inferred from paid order status',[t.recognizedRevenueBDT,t.verifiedReceiptsBDT,t.processedRefundsBDT,t.sellerEntitlementBDT,t.availableForPayout,t.netRevenue].every(x=>x===null)&&t.recognized===625&&t.gross===631.25)
   check('UTC shipment dates span local-midnight boundary correctly and daily totals reconcile',JSON.stringify(d.dailySeries)===JSON.stringify([{date:'2025-02-01',gross:6.25},{date:'2025-02-02',gross:625}]))
   const next=(await seller('/api/supplier/revenue?page=2')).d
   check('last two of 502 in stable order, including a current listing owned by a different supplier',d.ledger[0].id===prefix+'000'&&d.ledger.at(-1).id===prefix+'499'&&next.ledger.map(i=>i.id).join()===prefix+'500,'+prefix+'501'&&!next.pagination.hasMore&&next.summary.grossLineValueBDT===631.25&&new Set([...d.ledger,...next.ledger].map(i=>i.id)).size===502)
   const line=d.ledger[0],basis=line.purchaseBasis
   check('recorded purchase basis rather than current catalog carton, missing evidence remains unknown',basis.unit==='bundle'&&basis.baseUnit==='kg'&&basis.bundleSize===5&&line.quantity===0.5&&!d.ledger[1].purchaseBasis&&line.productNameSource==='current_catalog')
   const second=(await other('/api/supplier/revenue')).d
   check('only actual shipment ownership controls seller reporting; second seller excludes first seller shipment',second.summary.totalLines===1&&second.summary.grossLineValueBDT===15&&second.ledger[0].id===prefix+'502')
   check('existing recorded order evidence untouched', (await db.payments.findUniqueOrThrow({where:{id:payment.id}})).amount===620&&(await db.refunds.findUniqueOrThrow({where:{id:refund.id}})).amount===7&&(await db.orders.findUniqueOrThrow({where:{id:paid.id}})).financialSnapshot===paid.financialSnapshot)
 }
 console.log('Supplier line report checks',checks.length,'passed')
}catch(e){console.error(e);process.exitCode=1}finally{await db.$disconnect()}
