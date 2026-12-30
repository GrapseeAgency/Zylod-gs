// Ordinary manual evidence capture. Isolated synthetic buyer only; no verification, funds, or provider call.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
const base=new URL(process.env.QA_BASE??'http://127.0.0.1:3147')
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||base.protocol!=='http:'||!['127.0.0.1','localhost'].includes(base.hostname)||base.pathname!=='/'||base.username||base.password||base.search||base.hash||!process.env.ADMIN_BOOTSTRAP_SECRET)throw Error('Fresh disposable fixture, explicit administrator provisioning and loopback API required')
const { PrismaClient }=await import('@prisma/client')
const { realpathSync }=await import('node:fs')
const file=(process.env.DATABASE_URL??'').slice(5)
const root=process.env.GITHUB_ACTIONS==='true' && process.env.RUNNER_TEMP?realpathSync(process.env.RUNNER_TEMP):'/tmp'
if(!file.startsWith(root+'/') || process.env.DATABASE_URL!=='file:'+realpathSync(file))throw Error('An isolated disposable SQLite database is required')
const db=new PrismaClient()
const pw='Local!Qa9-'+randomUUID(),tag=randomUUID(),checks=[]
function check(name,cond,detail=''){checks.push({name,ok:!!cond});console.log(`${cond?'PASS':'FAIL'} ${name} ${typeof detail==='string'?detail:JSON.stringify(detail)}`);assert(cond,name)}
function session(origin=base.origin){let token='';return async(path,body,method=body===undefined?'GET':'POST',extra={})=>{const r=await fetch(origin+path,{method,headers:{...extra,...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:typeof body==='string'?body:JSON.stringify(body),signal:AbortSignal.timeout(95000)});const j=await r.json().catch(()=>({}));if(typeof j.token==='string')token=j.token;return {s:r.status,j,d:j.data??j}}}
const admin=session(),seller=session(),buyer=session(),guest=session()
async function register(role,ss,suffix){const email=role+'-'+suffix+'-'+tag+'@example.invalid';const r=await ss('/api/auth/register',{email,password:pw,authProvider:'email',userType:role,fullName:'Disposable '+suffix,businessName:'Disposable QA',...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})});assert.equal(r.s,201,JSON.stringify(r.j));assert.equal((await ss('/api/auth/login',{email,password:pw})).s,200)}
const getProduct=async id=>(await guest(`/api/products/${id}`)).d
try{
 for(const [r,ss,label] of [['admin',admin,'admin'],['supplier',seller,'seller'],['buyer',buyer,'buyer']])await register(r,ss,label)
 const category=await admin('/api/admin/categories',{name:'RFQ SKU fixture '+tag,isActive:true});assert.equal(category.s,201)
 const address=await buyer('/api/addresses',{label:'Local warehouse',addressLine1:'Disposable QA only',city:'Dhaka',district:'Dhaka',postalCode:'1200',country:'Bangladesh'});assert.equal(address.s,201)
 async function listing(ss,label,variants,extra={}){const r=await ss('/api/supplier/products',{name:'QA '+label+' '+tag,description:'Local synthetic catalog SKU',sku:'QA-'+label+'-'+tag,categoryId:category.d.id,unit:'box',moq:5,basePrice:100,stockQuantity:variants.length?variants.reduce((n,v)=>n+v.stockQuantity,0):20,priceTiers:[],images:[],videos:[],variants,...extra});assert.equal(r.s,201,JSON.stringify(r.j));const ap=await admin('/api/admin/products',{productId:r.d.id,action:'approve',reason:'Local QA'},'PATCH');assert.equal(ap.s,200,JSON.stringify(ap.j));return getProduct(r.d.id)}


 const p=await listing(seller,'payment proof terms',[],{unit:'kg',moq:1})
 const newOrder=async()=>{const r=await buyer('/api/orders',{shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true,items:[{productId:p.id,quantity:2}]},'POST',{'Idempotency-Key':randomUUID()});assert.equal(r.s,201);return r.d.orderId}
 const id=await newOrder()
 const post=(n,ref,orderId=id)=>buyer('/api/orders/'+orderId+'/payment-submit','{"method":"bank_transfer","transactionId":'+JSON.stringify(ref)+','+'"amount":'+n+'}')
 const state=async()=>JSON.stringify(await Promise.all([db.payments.findMany({where:{orderId:id},orderBy:{id:'asc'}}),db.auditLogs.count({where:{action:'payment_submitted'}}),db.notifications.count(),db.escrowAccounts.count(),db.orders.findUniqueOrThrow({where:{id}})]))
 const before=await state()
 if(process.env.QA_PROOF_AMOUNT_BASELINE==='1'){
  const a=await post('7.25000000000000001','QA-A-'+tag),b=await post('7.250000001','QA-B-'+tag)
  check('former handler records both a silently changed explicit proof amount and an off-grid near-cent payment claim',a.s===201&&b.s===201&&(await db.payments.findFirstOrThrow({where:{transactionId:'QA-A-'+tag}})).amount===7.25&&(await db.payments.findFirstOrThrow({where:{transactionId:'QA-B-'+tag}})).amount!==7.25)
 }else{
  for(const n of ['7.25000000000000001','7.250000001','7.255']){
   const r=await post(n,'QA-BAD-'+randomUUID())
   check('unsupported explicit transfer amount '+n+' creates or edits no pending payment, audit, notice, escrow or order',r.s===400&&await state()===before)
  }
  const valid=await post('7.2500','QA-EXACT-'+tag),stored=await db.payments.findFirstOrThrow({where:{transactionId:'QA-EXACT-'+tag}})
  check('trailing-zero equivalent partial transfer evidence records exact 7.25 as pending only',valid.s===201&&stored.orderId===id&&stored.amount===7.25&&stored.status==='pending'&&(await db.orders.findUniqueOrThrow({where:{id}})).paymentStatus==='unpaid'&&await db.escrowAccounts.count()===0)
  const next=await post('35e-2','QA-SECOND-'+tag),a=await db.payments.findFirstOrThrow({where:{transactionId:'QA-SECOND-'+tag}})
  check('an independent exact 0.35 pending claim does not overwrite the first or mark the order paid',next.s===201&&a.amount===0.35&&(await db.payments.findUniqueOrThrow({where:{id:stored.id}})).amount===7.25)
  const legacy=await newOrder(),omitted=await buyer('/api/orders/'+legacy+'/payment-submit',{method:'bank_transfer',transactionId:'QA-OLD-'+tag})
  const row=await db.orders.findUniqueOrThrow({where:{id:legacy}}),claim=await db.payments.findFirstOrThrow({where:{transactionId:'QA-OLD-'+tag}})
  check('existing unkeyed omitted-amount behavior is unchanged and remains an unverified claim, not a receipt',omitted.s===201&&claim.amount===row.totalAmount&&claim.status==='pending'&&row.paymentStatus==='unpaid')
 }
 console.log('Manual proof amount checks',checks.length,'passed')
}catch(e){console.error(e);process.exitCode=1}finally{await db.$disconnect()}
