// Restored legacy catalog rows may retain a non-BDT currency or unsupported subunit pack. All sessions, orders and lines here are synthetic; no exchange provider or live payment.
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


 const testPack = process.env.QA_ORDINARY_BOUNDARY === 'pack'
 const subject = testPack ? '0.5 kg recorded pack' : 'USD recorded price'
 const code = testPack ? 'UNSUPPORTED_PURCHASE_BASIS' : 'UNSUPPORTED_CURRENCY'
 const opts={unit:'kg',moq:1,basePrice:10,stockQuantity:50}
 const past=await listing(seller,'future legacy listing',[],opts),bdt=await listing(seller,'BDT goods',[],{...opts,basePrice:7})
 const args={shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true}
 const order=(items,key=randomUUID(),extra={})=>buyer('/api/orders',{...args,items,...extra},'POST',{'Idempotency-Key':key})
 const direct=(q,key=randomUUID())=>buyer('/api/orders/create-direct',{...args,productId:past.id,quantity:q},'POST',{'Idempotency-Key':key})
 const pack=(id,qty)=>({productId:id,quantity:qty})
 const pk=randomUUID(),dk=randomUUID(),previous=await order([pack(past.id,1)],pk),priorDirect=await direct(1,dk)
 assert.equal(previous.s,201,JSON.stringify(previous.j));assert.equal(priorDirect.s,201,JSON.stringify(priorDirect.j))
 const add=(id,q)=>buyer('/api/cart',pack(id,q)),bulk=(items,k)=>buyer('/api/cart/bulk',{items},'POST',k?{'Idempotency-Key':k}:{})
 assert([200,201].includes((await add(past.id,2)).s));assert([200,201].includes((await add(bdt.id,1)).s))
 const oldBulkKey=randomUUID(),oldBulk=await bulk([pack(past.id,1)],oldBulkKey);assert.equal(oldBulk.s,200)
 const init=(await buyer('/api/cart')).d.suppliers.flatMap(s=>s.items),foreignLine=init.find(i=>i.productId===past.id),domesticLine=init.find(i=>i.productId===bdt.id)
 await db.products.update({where:{id:past.id},data:testPack ? {bundleSize:0.5} : {currency:'USD'}})
 const state=async()=>JSON.stringify({orders:await db.orders.findMany({orderBy:{id:'asc'},select:{id:true,financialSnapshot:true}}),payments:await db.payments.count(),cart:await db.cartItems.findMany({orderBy:{id:'asc'},select:{id:true,productId:true,quantity:true}}),stock:await db.products.findMany({where:{id:{in:[past.id,bdt.id]}},orderBy:{id:'asc'},select:{id:true,stockQuantity:true,soldCount:true,inventoryRevision:true,bundleSize:true,currency:true}})})
 const before=await state()
 const current=(await buyer('/api/cart')).d,unavailable=current.suppliers.flatMap(s=>s.items).find(i=>i.id===foreignLine.id)
 const selected=()=>order([pack(past.id,foreignLine.quantity),pack(bdt.id,domesticLine.quantity)],randomUUID(),{cartItemIds:[foreignLine.id,domesticLine.id]})
 if(process.env.QA_CURRENCY_BASELINE==='1'||process.env.QA_PACK_BASELINE==='1'){
  check('old cart offers an ordinary BDT/plain-unit price for '+subject,unavailable.unitPrice===10&&unavailable.totalPrice===foreignLine.quantity*10&&!unavailable.pricingIssue&&current.totalAmount===foreignLine.quantity*10+7)
  const placed=await selected(),now=await direct(1);check('selected unpaid checkout and Buy Now both accept the nominal price for '+subject,placed.s===201&&placed.d.totalAmount===foreignLine.quantity*10+7&&now.s===201&&now.d.totalAmount===10,{placed:placed.s,direct:now.s,total:now.d.totalAmount})
 }else{
  check('unsupported line keeps its original catalog value with no ordinary quotation; unaffected line remains 7',(testPack ? unavailable.product.bundleSize===0.5 && unavailable.product.unit==='kg' : unavailable.product.currency==='USD')&&unavailable.pricingIssueCode===code&&unavailable.pricingIssue&&unavailable.unitPrice===null&&unavailable.totalPrice===null&&current.totalAmountComplete===false&&current.unpricedItems===1&&current.totalAmount===7&&current.suppliers.flatMap(s=>s.items).find(i=>i.id===domesticLine.id).unitPrice===7)
  const update=await buyer('/api/cart/'+foreignLine.id,{quantity:4},'PUT'),sameAdd=await add(past.id,1)
  check('ordinary add/update refuse the unsupported basis before mutating the retained line',update.s===422&&sameAdd.s===422&&update.j.code===code&&sameAdd.j.code===code&&await state()===before)
  const a=await selected(),b=await direct(1)
  check('both purchase entry points refuse the unsupported line before order, cart, stock or pending payment changes',a.s===422&&b.s===422&&a.j.code===code&&b.j.code===code&&await state()===before)
  const again=await order([pack(past.id,1)],pk),againDirect=await direct(1,dk),oldReceipt=await bulk([pack(past.id,1)],oldBulkKey)
  check('completed purchases and cart attempts replay their original receipts after a catalog change',again.s===200&&again.d.orderId===previous.d.orderId&&againDirect.s===200&&againDirect.d.orderId===priorDirect.d.orderId&&oldReceipt.s===200&&oldReceipt.j.replayed===true&&await state()===before)
  const nowKey=randomUUID(),mixed=await bulk([pack(past.id,1),pack(bdt.id,1)],nowKey),blocked=mixed.j.results?.find(x=>x.productId===past.id),ok=mixed.j.results?.find(x=>x.productId===bdt.id)
  check('new bulk attempt rejects unavailable line but retains valid sibling with exact mixed receipt',mixed.s===200&&blocked?.status==='rejected'&&blocked.details?.code===code.toLowerCase()&&ok?.status==='merged'&&(await db.cartItems.findUniqueOrThrow({where:{id:foreignLine.id}})).quantity===foreignLine.quantity&&(await db.cartItems.findUniqueOrThrow({where:{id:domesticLine.id}})).quantity===domesticLine.quantity+1,{blocked,ok})
  const twice=await bulk([pack(past.id,1),pack(bdt.id,1)],nowKey);check('mixed bulk receipt replay neither adds the valid item twice nor resurrects the rejected item',twice.s===200&&twice.j.replayed&&JSON.stringify(twice.j.results)===JSON.stringify(mixed.j.results)&&(await db.cartItems.findUniqueOrThrow({where:{id:domesticLine.id}})).quantity===domesticLine.quantity+1)
  const removed=await buyer('/api/cart/'+foreignLine.id,undefined,'DELETE');check('buyer can remove an unavailable existing line',removed.s===200&&!(await db.cartItems.findUnique({where:{id:foreignLine.id}})))
  const fresh=await order([pack(bdt.id,1.25)]);check('unrelated plain-kg listing still buys fractional quantities at its recorded price',fresh.s===201&&fresh.d.totalAmount===8.75)
 }
 console.log(checks.length+' ordinary commercial checks passed for '+subject+'; no live payment or exchange rate.')
}catch(e){console.error(e);process.exitCode=1}finally{await db.$disconnect()}
