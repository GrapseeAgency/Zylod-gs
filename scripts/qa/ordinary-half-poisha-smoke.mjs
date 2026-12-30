// Aggregate rounding only; guarded disposable checkout and statement for synthetic unpaid transactions.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
const base=new URL(process.env.QA_BASE??'http://127.0.0.1:3147')
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||base.protocol!=='http:'||!['127.0.0.1','localhost'].includes(base.hostname)||base.pathname!=='/'||base.username||base.password||base.search||base.hash||!process.env.ADMIN_BOOTSTRAP_SECRET)throw Error('Fresh disposable fixture, explicit administrator provisioning and loopback API required')
const { PrismaClient }=await import('@prisma/client')
const { realpathSync,readFileSync,writeFileSync }=await import('node:fs')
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
 const mode=process.env.QA_HALF_HISTORY
 if(mode==='read'){
  const frozen=JSON.parse(readFileSync(file+'.half-fixture','utf8'))
  assert.equal((await buyer('/api/auth/login',frozen.login)).s,200)
  for(const x of frozen.orders){
   const before=await db.orders.findUniqueOrThrow({where:{id:x.id},select:{checkoutReceipt:true,financialSnapshot:true,totalAmount:true}})
   assert.deepEqual(before,x.record);const rep=await buyer(x.route,x.body,'POST',{'Idempotency-Key':x.key})
   assert.equal(rep.s,200);assert.equal(rep.d.orderId,x.id);assert.equal(rep.d.totalAmount,x.total)
   const rr=await buyer('/api/orders/'+x.id+'/receipt');assert.equal(rr.s,200);assert.equal(rr.d.total,x.total)
   assert.deepEqual(await db.orders.findUniqueOrThrow({where:{id:x.id},select:{checkoutReceipt:true,financialSnapshot:true,totalAmount:true}}),before)
  }
  console.log('PASS untouched old Buy Now and selected 12.52 acknowledgements, old 1.25 receipt and stored snapshots after new code.')
 }else{
 assert.equal(await db.orders.count(),0)
 for(const [r,ss,label] of [['admin',admin,'admin'],['supplier',seller,'seller'],['buyer',buyer,'buyer']])await register(r,ss,label)
 const category=await admin('/api/admin/categories',{name:'RFQ SKU fixture '+tag,isActive:true});assert.equal(category.s,201)
 const address=await buyer('/api/addresses',{label:'Local warehouse',addressLine1:'Disposable QA only',city:'Dhaka',district:'Dhaka',postalCode:'1200',country:'Bangladesh'});assert.equal(address.s,201)
 async function listing(ss,label,variants,extra={}){const r=await ss('/api/supplier/products',{name:'QA '+label+' '+tag,description:'Local synthetic catalog SKU',sku:'QA-'+label+'-'+tag,categoryId:category.d.id,unit:'box',moq:5,basePrice:100,stockQuantity:variants.length?variants.reduce((n,v)=>n+v.stockQuantity,0):20,priceTiers:[],images:[],videos:[],variants,...extra});assert.equal(r.s,201,JSON.stringify(r.j));const ap=await admin('/api/admin/products',{productId:r.d.id,action:'approve',reason:'Local QA'},'PATCH');assert.equal(ap.s,200,JSON.stringify(ap.j));return getProduct(r.d.id)}



 const baseline=process.env.QA_HALF_BASELINE==='1'
 const opts={moq:0.25,unit:'kg',basePrice:10.02,stockQuantity:80}
 const first=await listing(seller,'blue roll',[],opts),second=await listing(seller,'pink roll',[],opts)
 const other=await listing(seller,'borderline',[],{...opts,basePrice:5.02})
 const additional=await listing(seller,'balance line',[],{...opts,moq:0.01,basePrice:0.91})
 const small=await listing(seller,'small increment',[],{...opts,moq:0.01,basePrice:0.01})
 const args={shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true}
 const post=async(route,body,key=randomUUID())=>{const res=await buyer(route,body,'POST',{'Idempotency-Key':key});assert.equal(res.s,201,JSON.stringify(res.j));return {route,body,key,id:res.d.orderId,total:res.d.totalAmount}}
 const pack=(p,q)=>({productId:p.id,quantity:q})
 const direct=await post('/api/orders/create-direct',{...args,...pack(first,1.25)})
 const selected=await post('/api/orders',{...args,items:[pack(first,1.25)]})
 const two=await post('/api/orders',{...args,items:[pack(first,1.25),pack(second,1.25)]})
 const below=await post('/api/orders/create-direct',{...args,...pack(first,1.24)})
 const exactOther=await post('/api/orders/create-direct',{...args,...pack(other,0.25)})
 const beforeHalf=await post('/api/orders',{...args,items:[pack(first,1.24),pack(additional,0.11)]})
 const adjacent=await post('/api/orders',{...args,items:[pack(first,1.25),pack(small,0.01)]})
 const at=async id=>{const r=await buyer('/api/orders/'+id+'/receipt');assert.equal(r.s,200);return r.d}
 const initial=await at(direct.id)
 if(baseline){
  assert.equal(direct.total,12.52);assert.equal(selected.total,12.52);assert.equal(exactOther.total,1.25);assert.equal(two.total,25.05)
  if(mode==='save'){
   const orders=[];for(const x of [direct,selected,exactOther])orders.push({...x,record:await db.orders.findUniqueOrThrow({where:{id:x.id},select:{checkoutReceipt:true,financialSnapshot:true,totalAmount:true}})})
   writeFileSync(file+'.half-fixture',JSON.stringify({login:{email:'buyer-buyer-'+tag+'@example.invalid',password:pw},orders}),{mode:0o600,flag:'wx'})
  }
  console.log('BASELINE actual Buy Now + selected checkout billed 12.52 for 1.25×10.02; 0.25×5.02 billed 1.25. Two 12.525 lines billed 25.05. No real money.')
 }else{
  assert.deepEqual([direct.total,selected.total,exactOther.total,two.total,below.total,beforeHalf.total,adjacent.total],[12.53,12.53,1.26,25.05,12.42,12.52,12.53])
  for(const order of [direct,selected,exactOther,two,below,beforeHalf,adjacent]){
   const statement=await at(order.id)
   assert.equal(statement.total,order.total);assert.equal(statement.otherCharge,0);assert.equal(statement.discount,0)
   assert.equal(statement.balanceDue,order.total);assert.equal(statement.verifiedReceived,0)
   assert.equal(statement.lineRoundingAdjustment,order.id===two.id?-0.01:0)
   const rec=await db.orders.findUniqueOrThrow({where:{id:order.id}})
   assert.equal(rec.totalAmount,order.total)
   const replay=await buyer(order.route,order.body,'POST',{'Idempotency-Key':order.key})
   assert.equal(replay.s,200);assert.equal(replay.d.totalAmount,order.total);assert.equal(replay.d.orderId,order.id)
  }
  const catalog=await getProduct(first.id)
  const quote=await guest('/api/products/by-sku?sku='+encodeURIComponent(catalog.sku)+'&quantity=1.25');assert.equal(quote.d.line.lineTotal,12.53)
  const oldGrid=await listing(seller,'restored precision',[],opts);await db.products.update({where:{id:oldGrid.id},data:{basePrice:10.021}})
  const legacy=await post('/api/orders/create-direct',{...args,...pack(oldGrid,1.25)});const recorded=await db.orders.findUniqueOrThrow({where:{id:legacy.id},select:{financialSnapshot:true}})
  assert.equal(legacy.total,Math.round(10.021*1.25*100)/100);assert.equal(JSON.parse(recorded.financialSnapshot).purchaseTotalRule,undefined)
  if(process.env.QA_HALF_BROWSER==='1'){
   const signed=await buyer('/api/auth/login',{email:'buyer-buyer-'+tag+'@example.invalid',password:pw})
   for(const p of [first,second]){const added=await buyer('/api/cart',pack(p,1.25));assert([200,201].includes(added.s))}
   const lines=(await buyer('/api/cart')).d.suppliers.flatMap(s=>s.items)
   const browser=await import('./ordinary-half-poisha-browser.ts')
   const count=await db.orders.count();await browser.runSettlementScreens(base,{id:signed.j.user.id,token:signed.j.token,first:first.id,other:other.id,cart:[first,second].map(p=>lines.find(i=>i.productId===p.id).id)})
   assert.equal(await db.orders.count(),count)
  }
  console.log('PASS new direct and selected totals, a second exact-half case, aggregate rounding once, both adjacent sides, buyer statements, zero fictitious fee/discount and original keyed replay.')
 }
 }
}finally{await db.$disconnect()}
