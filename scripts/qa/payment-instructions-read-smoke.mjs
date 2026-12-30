// Only disposable local checkout and deliberately synthetic receiving instructions. No real account, payment or provider call.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
const base=new URL(process.env.QA_BASE??'http://127.0.0.1:3147')
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||base.protocol!=='http:'||!['127.0.0.1','localhost'].includes(base.hostname)||base.pathname!=='/'||base.username||base.password||base.search||base.hash||!process.env.ADMIN_BOOTSTRAP_SECRET)throw Error('Fresh disposable fixture, explicit administrator provisioning and loopback API required')
const { PrismaClient }=await import('@prisma/client')
const { realpathSync }=await import('node:fs')
const file=(process.env.DATABASE_URL??'').slice(5)
const root=process.env.GITHUB_ACTIONS==='true' && process.env.RUNNER_TEMP?realpathSync(process.env.RUNNER_TEMP):'/tmp'
if(!file.startsWith(root+'/') || process.env.DATABASE_URL!=='file:'+realpathSync(file))throw Error('An isolated disposable SQLite database is required')
const bank='NOT-A-REAL-BANK',ba='SYNTHETIC-BANK-ONLY',bk='SYNTHETIC-BKASH-ONLY',ng='SYNTHETIC-NAGAD-ONLY'
if(process.env.PAYMENT_BANK_NAME!==bank||process.env.PAYMENT_BANK_ACCOUNT!==ba||process.env.PAYMENT_BKASH_MERCHANT!==bk||process.env.PAYMENT_NAGAD_MERCHANT!==(process.env.QA_NO_NAGAD==='1'?'':ng))throw Error('Explicitly synthetic receiver configuration required; never test real accounts')
const db=new PrismaClient()
const pw='Local!Qa9-'+randomUUID(),tag=randomUUID(),checks=[]
function check(name,cond,detail=''){checks.push({name,ok:!!cond});console.log(`${cond?'PASS':'FAIL'} ${name} ${typeof detail==='string'?detail:JSON.stringify(detail)}`);assert(cond,name)}
function session(origin=base.origin){let token='';return async(path,body,method=body===undefined?'GET':'POST',extra={})=>{const r=await fetch(origin+path,{method,headers:{...extra,...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:typeof body==='string'?body:JSON.stringify(body),signal:AbortSignal.timeout(95000)});const j=await r.json().catch(()=>({}));if(typeof j.token==='string')token=j.token;return {s:r.status,j,d:j.data??j,cache:r.headers.get('cache-control')}}}
const admin=session(),seller=session(),buyer=session(),guest=session()
async function register(role,ss,suffix){const email=role+'-'+suffix+'-'+tag+'@example.invalid';const r=await ss('/api/auth/register',{email,password:pw,authProvider:'email',userType:role,fullName:'Disposable '+suffix,businessName:'Disposable QA',...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})});assert.equal(r.s,201,JSON.stringify(r.j));assert.equal((await ss('/api/auth/login',{email,password:pw})).s,200)}
const getProduct=async id=>(await guest(`/api/products/${id}`)).d
try{
 for(const [r,ss,label] of [['admin',admin,'admin'],['supplier',seller,'seller'],['buyer',buyer,'buyer']])await register(r,ss,label)
 const category=await admin('/api/admin/categories',{name:'RFQ SKU fixture '+tag,isActive:true});assert.equal(category.s,201)
 const address=await buyer('/api/addresses',{label:'Local warehouse',addressLine1:'Disposable QA only',city:'Dhaka',district:'Dhaka',postalCode:'1200',country:'Bangladesh'});assert.equal(address.s,201)
 async function listing(ss,label,variants,extra={}){const r=await ss('/api/supplier/products',{name:'QA '+label+' '+tag,description:'Local synthetic catalog SKU',sku:'QA-'+label+'-'+tag,categoryId:category.d.id,unit:'box',moq:5,basePrice:100,stockQuantity:variants.length?variants.reduce((n,v)=>n+v.stockQuantity,0):20,priceTiers:[],images:[],videos:[],variants,...extra});assert.equal(r.s,201,JSON.stringify(r.j));const ap=await admin('/api/admin/products',{productId:r.d.id,action:'approve',reason:'Local QA'},'PATCH');assert.equal(ap.s,200,JSON.stringify(ap.j));return getProduct(r.d.id)}


 const p=await listing(seller,'payment review',[],{unit:'kg',moq:1})
 const made=await buyer('/api/orders',{shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true,items:[{productId:p.id,quantity:2}]},'POST',{'Idempotency-Key':randomUUID()})
 assert.equal(made.s,201);const id=made.d.orderId
 const get=(q)=>buyer('/api/orders/'+id+'/payments/instructions?'+q)
 const state=async()=>JSON.stringify(await Promise.all([db.payments.findMany({where:{orderId:id},orderBy:{id:'asc'}}),db.orders.findUnique({where:{id}}),db.escrowAccounts.findMany({where:{orderId:id}}),db.walletTransactions.count()]))
 const before=await state()
 if(process.env.QA_INSTRUCTION_BASELINE==='1'){
  const n=await db.payments.count({where:{orderId:id}})
  const old=await buyer('/api/orders/'+id+'/payments/initiate',{method:'mobile_banking'})
  check('former mobile instruction discovery created another pending row and returned unselected account methods',old.s===200&&await db.payments.count({where:{orderId:id}})===n+1&&typeof old.d.instructions.bank==='string'&&typeof old.d.instructions.Nagad==='string')
 }else if(process.env.QA_NO_NAGAD==='1'){
  const missing=await get('method=mobile_banking&brand=Nagad')
  check('selected unavailable receiver returns 503 without alternative account values or state changes',missing.s===503&&missing.j.code==='receiving_account_unavailable'&&![ba,bk,ng].some(x=>JSON.stringify(missing.j).includes(x))&&before===await state())
 }else{
  const b=await get('method=bank_transfer'),k=await get('method=mobile_banking&brand=bKash'),n=await get('method=mobile_banking&brand=Nagad')
  check('ordinary buyer sees only the explicitly selected configured receiving destination and exact order reference',b.s===200&&k.s===200&&n.s===200&&b.d.receivingAccount===ba&&b.d.bankName===bank&&b.d.brand===null&&k.d.receivingAccount===bk&&k.d.brand==='bKash'&&k.d.bankName===null&&n.d.receivingAccount===ng&&[b,k,n].every(x=>x.d.orderId===id&&x.d.reference===made.d.orderNumber&&x.cache?.includes('no-store'))&&!JSON.stringify(k.j).includes(ba)&&!JSON.stringify(k.j).includes(ng))
  check('discovery creates or edits no pending proof, escrow, wallet or order and does not prescribe a transfer amount',before===await state()&&[b,k,n].every(v=>!('amount'in v.d)&&!('paymentId'in v.d)))
  const bad=await Promise.all(['method=mobile_banking','method=bank_transfer&brand=Nagad','method=cod','method=mobile_banking&brand=Nagad&brand=bKash'].map(get))
  check('ambiguous or unsupported choices never fall through to another receiving account',bad.every(v=>v.s===400&&v.j.code==='select_receiving_method')&&before===await state())
  const cancelledOrder=await buyer('/api/orders',{shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true,items:[{productId:p.id,quantity:1}]},'POST',{'Idempotency-Key':randomUUID()})
  assert.equal(cancelledOrder.s,201)
  const cancelledId=cancelledOrder.d.orderId
  const cancel=await buyer('/api/orders/'+cancelledId+'/cancel',{})
  assert.equal(cancel.s,200)
  const draw=await buyer('/api/orders/'+cancelledId+'/payments/instructions?method=bank_transfer')
  check('a fully cancelled unpaid order cannot offer transfer instructions',draw.s===409&&!draw.d.receivingAccount)
  const row=await db.orders.findUniqueOrThrow({where:{id}})
  await db.payments.create({data:{orderId:id,amount:20,method:'bank_transfer',status:'success',transactionId:'LOCAL-'+tag}});await db.orders.update({where:{id},data:{paymentStatus:'partial'}})
  const partialBefore=await state(),partial=await get('method=bank_transfer')
  check('partially recorded payment can review its reference without silently claiming the remainder',partial.s===200&&partial.d.reference===row.orderNumber&&!('amount'in partial.d)&&partialBefore===await state())
  await db.payments.create({data:{orderId:id,amount:row.totalAmount-20,method:'bank_transfer',status:'success',transactionId:'LOCAL-R-'+tag}})
  const noBalance=await get('method=bank_transfer');await db.orders.update({where:{id},data:{paymentStatus:'paid'}})
  const paid=await get('method=mobile_banking&brand=bKash')
  check('no remaining verified balance or a fully paid order yields no receiving instructions',noBalance.s===409&&paid.s===409&&!paid.d.receivingAccount)
 }
 console.log('Read-only payment instructions checks',checks.length,'passed')
}catch(e){console.error(e);process.exitCode=1}finally{await db.$disconnect()}
