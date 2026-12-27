// Existing compact buyer order history reads original address, no guessed legacy terms. Disposable loopback only.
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
const admin=session(),seller=session(),secondSeller=session(),buyer=session(),guest=session()
async function register(role,ss,suffix){const email=role+'-'+suffix+'-'+tag+'@example.invalid';const r=await ss('/api/auth/register',{email,password:pw,authProvider:'email',userType:role,fullName:'Disposable '+suffix,businessName:'Disposable QA',...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})});assert.equal(r.s,201,JSON.stringify(r.j));assert.equal((await ss('/api/auth/login',{email,password:pw})).s,200)}
const getProduct=async id=>(await guest(`/api/products/${id}`)).d
try{
 for(const [r,ss,label] of [['admin',admin,'admin'],['supplier',seller,'seller'],['supplier',secondSeller,'other'],['buyer',buyer,'buyer']])await register(r,ss,label)
 const category=await admin('/api/admin/categories',{name:'RFQ SKU fixture '+tag,isActive:true});assert.equal(category.s,201)
 const address=await buyer('/api/addresses',{label:'Local warehouse',addressLine1:'Disposable QA only',city:'Dhaka',district:'Dhaka',postalCode:'1200',country:'Bangladesh'});assert.equal(address.s,201)
 async function listing(ss,label,variants,extra={}){const r=await ss('/api/supplier/products',{name:'QA '+label+' '+tag,description:'Local synthetic catalog SKU',sku:'QA-'+label+'-'+tag,categoryId:category.d.id,unit:'box',moq:5,basePrice:100,stockQuantity:variants.length?variants.reduce((n,v)=>n+v.stockQuantity,0):20,priceTiers:[],images:[],videos:[],variants,...extra});assert.equal(r.s,201,JSON.stringify(r.j));const ap=await admin('/api/admin/products',{productId:r.d.id,action:'approve',reason:'Local QA'},'PATCH');assert.equal(ap.s,200,JSON.stringify(ap.j));return getProduct(r.d.id)}







 const p=await listing(seller,'actual original compact order address',[],{unit:'pcs',bundleSize:25,moq:1,stockQuantity:20})
 const placed=await buyer('/api/orders/create-direct',{productId:p.id,quantity:2,shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true});assert.equal(placed.s,201)
 const orderId=placed.d.orderId,original=await db.orders.findUniqueOrThrow({where:{id:orderId}})
 const snapshot=JSON.parse(original.shippingAddressSnapshot);assert.equal(snapshot.addressLine1,'Disposable QA only')
 // Explicit independent historical fixture without the newer snapshot field.
 const legacy=await db.orders.create({data:{buyerId:original.buyerId,orderNumber:'QA-LEGACY-'+tag,totalAmount:100,shippingAddressId:address.d.id}})
 const list=async ref=>{const r=await buyer('/api/orders/my-orders?search='+encodeURIComponent(ref));assert.equal(r.s,200);assert.equal(r.d.length,1);return r.d[0]}
 const actual=()=>list(original.orderNumber),old=()=>list(legacy.orderNumber)
 const initial=await actual(),oldInitial=await old()
 const edit=await buyer('/api/addresses/'+address.d.id,{label:'New address book label',addressLine1:'Synthetic changed warehouse address',city:'Chattogram',district:'Chattogram',postalCode:'4000',country:'Bangladesh'},'PUT')
 assert.equal(edit.s,200)
 const changed=await actual(),oldChanged=await old(),detailChanged=await buyer('/api/orders/'+orderId)
 assert.equal(detailChanged.s,200);assert.equal(detailChanged.d.shippingAddress.addressLine1,snapshot.addressLine1)
 const deleted=await buyer('/api/addresses/'+address.d.id,undefined,'DELETE');assert.equal(deleted.s,200)
 const after=await actual(),oldAfter=await old(),detailAfter=await buyer('/api/orders/'+orderId)
 assert.equal(detailAfter.s,200);assert.equal(detailAfter.d.shippingAddress.addressLine1,snapshot.addressLine1)
 if(process.env.QA_EXPECT_OLD_BUYER_ORDER_ADDRESS==='1'){
  check('actual old compact order list displayed unrelated later address-book edit',changed.shipping_address.address_line1==='Synthetic changed warehouse address')
  check('actual address-book deletion erased compact order address while order detail retained immutable original',after.shipping_address===null&&detailAfter.d.shippingAddress.addressLine1===snapshot.addressLine1)
  console.log('BASELINE TALLY',checks.length,'passed')
 }else{
  const hasOriginal=row=>row.shipping_address_evidence==='order_snapshot'&&row.shipping_address.from_snapshot===true&&row.shipping_address.address_line1===snapshot.addressLine1&&row.shipping_address.city===snapshot.city&&row.shipping_address.label===snapshot.label
  check('actual compact original order shows recorded shipment address rather than todays edited/deleted address-book entry',[initial,changed,after].every(hasOriginal))
  check('previous legacy live relation is explicit unverified and disappears honestly when address is deleted',oldInitial.shipping_address_evidence==='live_unverified'&&oldInitial.shipping_address.from_snapshot===false&&oldChanged.shipping_address.address_line1==='Synthetic changed warehouse address'&&oldChanged.shipping_address_evidence==='live_unverified'&&oldAfter.shipping_address===null&&oldAfter.shipping_address_evidence==='not_recorded')
  const persisted=await db.orders.findUniqueOrThrow({where:{id:orderId}})
  check('original historical purchase and address snapshots remain unchanged; address deletion only clears live relation, no payment/refund/stock action',persisted.shippingAddressSnapshot===original.shippingAddressSnapshot&&persisted.financialSnapshot===original.financialSnapshot&&persisted.totalAmount===original.totalAmount&&persisted.paymentStatus===original.paymentStatus&&persisted.shippingAddressId===null&&await db.refunds.count()===0)
  console.log('TALLY',checks.length,'passed')
 }
}catch(error){console.error('BUYER ORDER ADDRESS STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
