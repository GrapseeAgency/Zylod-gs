// New cart/order input must not round buyer measurements; only local disposable fixtures.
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


 const p=await listing(seller,'precision-rice',[],{unit:'kg',moq:0.1,stockQuantity:50})
 const body={shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true}
 const line=quantity=>({productId:p.id,quantity})
 const sale=(ss,flow,quantity,key)=>ss(flow==='direct'?'/api/orders/create-direct':'/api/orders',flow==='direct'?{...body,...line(quantity)}:{...body,items:[line(quantity)]},'POST',key?{'Idempotency-Key':key}:{})
 const readLine=async()=>db.cartItems.findFirst({where:{productId:p.id}})
 const add=(q)=>buyer('/api/cart',line(q)),bulk=(q)=>buyer('/api/cart/bulk',{items:[line(q)]})
 const invalid=(r)=>r.s===400&&/hundredth|two decimal/i.test(r.j.error??'')
 const rejected=await add(1.235)
 check('new cart add rejects excess precision rather than creating a rounded line',invalid(rejected)&&!await readLine())
 const good=await add('1.2500');assert.equal(good.s,201,JSON.stringify(good.j))
 const badEdit=await buyer('/api/cart/'+good.d.id,{quantity:2.345},'PUT')
 check('valid trailing zeros are preserved and editing to an unsupported quantity leaves the existing cart exact',invalid(badEdit)&&(await readLine()).quantity===1.25)
 const badBulk=await buyer('/api/cart/bulk',{items:[line(0.25),line(1.235)]})
 check('structurally invalid bulk measurements fail before any cart line in the batch is merged',invalid(badBulk)&&(await readLine()).quantity===1.25)
 assert.equal((await bulk(0.25)).s,200)
 check('ordinary bulk cart may still merge valid integer-hundredth inputs',(await readLine()).quantity===1.5)
 const snapshot=async()=>JSON.stringify({counts:[await db.orders.count(),await db.payments.count(),await db.orderItems.count()],stock:await db.products.findUniqueOrThrow({where:{id:p.id},select:{stockQuantity:true,soldCount:true,inventoryRevision:true}})})
 for(const flow of ['direct','standard']){
  const before=await snapshot(),extra=await sale(buyer,flow,'1.23000000000000001',randomUUID())
  check(flow+' validates original decimal text even when Number() would erase the excess precision',invalid(extra)&&await snapshot()===before)
  const no=await sale(buyer,flow,1.235,randomUUID());check(flow+' rejects unsupported explicit inputs before order, stock and unpaid payment writes',invalid(no)&&await snapshot()===before)
  const key=randomUUID(),ordered=await sale(buyer,flow,'1.2400',key);assert.equal(ordered.s,201,JSON.stringify(ordered.j))
  const row=await db.orders.findUniqueOrThrow({where:{id:ordered.d.orderId},include:{subOrders:{include:{items:true}}}}),state=await snapshot()
  const replay=await sale(buyer,flow,1.24,key),changed=await sale(buyer,flow,1.235,key)
  check(flow+' accepts exact decimal strings and valid matching retries without reusing that new receipt for a rounded-off amount',row.checkoutExactQuantity===true&&row.subOrders[0].items[0].quantity===1.24&&row.totalAmount===124&&replay.s===200&&replay.d.orderId===row.id&&[400,409].includes(changed.s)&&await snapshot()===state)
 }
 const rawToken=obj=>JSON.stringify(obj).replace('"RAW_DECIMAL"','1.23000000000000001')
 const cartBefore=await readLine(),orderBefore=await snapshot()
 const literal=[
  await buyer('/api/cart',rawToken(line('RAW_DECIMAL'))),
  await buyer('/api/cart/'+good.d.id,rawToken({quantity:'RAW_DECIMAL'}),'PUT'),
  await buyer('/api/cart/bulk',rawToken({items:[line('RAW_DECIMAL')]})),
  await buyer('/api/orders/create-direct',rawToken({...body,...line('RAW_DECIMAL')})),
  await buyer('/api/orders',rawToken({...body,items:[line('RAW_DECIMAL')]})),
 ]
 check('all five handlers retain the exact unquoted JSON number token even when its IEEE-754 interpretation would hide the third decimal',literal.every(invalid)&&JSON.stringify(await readLine())===JSON.stringify(cartBefore)&&await snapshot()===orderBefore,literal.map(r=>r.s))
 const localized=await sale(buyer,'standard','১.২৫০০',randomUUID())
 check('the exact localized decimal is still purchased as entered, never multiplied into base units or rounded to a whole number',localized.s===201&&(await db.orderItems.findFirstOrThrow({where:{subOrder:{orderId:localized.d.orderId}}})).quantity===1.25)
 const prior=process.env.QA_PREVIOUS_CHECKOUT_BASE
 if(prior){
  const u=new URL(prior)
  assert(u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname)&&u.pathname==='/'&&!u.username&&!u.password&&!u.search&&!u.hash&&u.origin!==base.origin,'previous-version fixture must use a different explicit loopback origin')
  const old=session(u.origin);assert.equal((await old('/api/auth/login',{email:'buyer-buyer-'+tag+'@example.invalid',password:pw})).s,200)
  for(const flow of ['direct','standard']){
   const key=randomUUID(),historic=await sale(old,flow,1.235,key);assert.equal(historic.s,201,JSON.stringify(historic.j))
   const original=await db.orders.findUniqueOrThrow({where:{id:historic.d.orderId},select:{totalAmount:true,financialSnapshot:true,checkoutReceipt:true,checkoutExactQuantity:true}}),state=await snapshot()
   const again=await sale(buyer,flow,1.235,key),after=await db.orders.findUniqueOrThrow({where:{id:historic.d.orderId},select:{totalAmount:true,financialSnapshot:true,checkoutReceipt:true,checkoutExactQuantity:true}})
   check(flow+' replays a real pre-change rounded order using its historical receipt, no new order/restock/reprice',original.checkoutExactQuantity===null&&original.totalAmount===124&&again.s===200&&again.d.orderId===historic.d.orderId&&JSON.stringify(original)===JSON.stringify(after)&&await snapshot()===state)
  }
 }
 console.log('TALLY',checks.length,'passed',prior?'including two real pre-change receipts':'(cross-version legacy receipt checks not run)')
}catch(error){console.error('CHECKOUT MEASUREMENT REGRESSION STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
