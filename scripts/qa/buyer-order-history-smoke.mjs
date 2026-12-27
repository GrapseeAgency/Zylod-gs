// Existing compact buyer order history explicitly requested limits and address history; disposable loopback only.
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







 const p=await listing(seller,'actual older buyer order',[],{unit:'pcs',bundleSize:25,moq:1,stockQuantity:20})
 const q=await listing(secondSeller,'archive supplier cartons',[],{unit:'box',moq:1,stockQuantity:10})
 const placed=await buyer('/api/orders/create-direct',{productId:p.id,quantity:2,shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true});assert.equal(placed.s,201,JSON.stringify(placed.j))
 const orderId=placed.d.orderId,original=await db.orders.findUniqueOrThrow({where:{id:orderId}})
 assert.equal(JSON.parse(original.shippingAddressSnapshot).addressLine1,'Disposable QA only')
 const prefix='z-'+tag,stableDate=new Date(original.placedAt.getTime()+1),latestDate=new Date(original.placedAt.getTime()+2)
 const patterns=[[],['pending'],['confirmed'],['packed'],['shipped'],['delivered'],['cancelled'],['returned'],['delivered','pending'],['returned','cancelled'],['shipped','confirmed'],['confirmed','packed']]
 // Explicit separate synthetic older-version history/cardinality records only.
 // No payment, capture, actual stock allocation or provider is simulated.
 async function historyRows(start,count,at){
  const orders=[],subs=[],items=[]
  for(let n=start;n<start+count;n++){
   const ref=prefix+'-'+String(n).padStart(4,'0'),statuses=patterns[n%patterns.length]
   orders.push({id:ref+'-order',buyerId:original.buyerId,orderNumber:'QA-ARCHIVE-'+ref,totalAmount:statuses.length*100,createdAt:at,placedAt:at,shippingAddressId:n===1?address.d.id:null})
   statuses.forEach((status,i)=>{
    const product=i===0?p:q
    subs.push({id:ref+'-sub-'+i,orderId:ref+'-order',supplierId:product.supplierId,subtotal:100,status,createdAt:at,updatedAt:at})
    items.push({id:ref+'-item-'+i,subOrderId:ref+'-sub-'+i,productId:product.id,quantity:1,unitPrice:100,totalPrice:100})
   })
  }
  await db.$transaction(async tx=>{await tx.orders.createMany({data:orders});await tx.subOrders.createMany({data:subs});await tx.orderItems.createMany({data:items})})
 }
 await historyRows(0,36,stableDate)
 // Distinct already displayed original-marketplace supplier identities in this local fixture.
 await db.supplierProfiles.update({where:{id:p.supplierId},data:{companyName:'Actual Local Supply'}})
 await db.supplierProfiles.update({where:{id:q.supplierId},data:{companyName:'Árchive বাংলা Supply'}})
 const path='/api/orders/my-orders',legacy=await buyer(path),asked20=await buyer(path+'?limit=20'),asked10=await buyer(path+'?limit=10')
 assert.equal(legacy.s,200);assert.equal(legacy.d.length,37);assert.equal(legacy.j.total,37)
 assert.equal(asked20.s,200);assert.equal(asked10.s,200)
 const edited=await buyer('/api/addresses/'+address.d.id,{label:'New address book label',addressLine1:'Synthetic changed warehouse address',city:'Chattogram',district:'Chattogram',postalCode:'4000',country:'Bangladesh'},'PUT');assert.equal(edited.s,200,JSON.stringify(edited.j))
 const beforeDelete=await buyer(path+'?search='+encodeURIComponent(original.orderNumber)),detailBefore=await buyer('/api/orders/'+orderId)
 assert.equal(beforeDelete.s,200);assert.equal(detailBefore.s,200)
 assert.equal(detailBefore.d.shippingAddress.addressLine1,'Disposable QA only')
 const legacyAfterEdit=await buyer(path+'?search='+encodeURIComponent('QA-ARCHIVE-'+prefix+'-0001'))
 const deleted=await buyer('/api/addresses/'+address.d.id,undefined,'DELETE');assert.equal(deleted.s,200)
 const afterDelete=await buyer(path+'?search='+encodeURIComponent(original.orderNumber)),detailAfter=await buyer('/api/orders/'+orderId)
 assert.equal(afterDelete.s,200);assert.equal(detailAfter.s,200)
 assert.equal(detailAfter.d.shippingAddress.addressLine1,'Disposable QA only')
 if(process.env.QA_EXPECT_OLD_BUYER_ORDER_LIST==='1'){
  check('existing profile and support/report requests explicitly ask for limit20/10 but actual compact history returns all 37 each time with no pagination',asked20.d.length===37&&asked10.d.length===37&&!asked20.j.pagination&&!asked10.j.pagination)
  check('actual original shipment address snapshot survives address-book edits in detail but compact order history wrongly displays newly edited unrelated address',beforeDelete.d[0].shipping_address.address_line1==='Synthetic changed warehouse address'&&detailBefore.d.shippingAddress.addressLine1==='Disposable QA only')
  check('deleting actual address-book row erases historical compact address even though same original order snapshot remains recorded',afterDelete.d[0].shipping_address===null&&detailAfter.d.shippingAddress.addressLine1==='Disposable QA only')
  console.log('BASELINE TALLY',checks.length,'passed')
 }else{
  const ids=r=>r.d.map(row=>row.id),page=r=>r.j.pagination
  const good=(r,total,limit,count)=>r.s===200&&r.d.length===count&&r.j.total===total&&page(r).total===total&&page(r).limit===limit&&page(r).totalPages===Math.ceil(total/limit)
  check('explicit profile limit20 and support/report limit10 are honored with matching total while no-limit legacy/native still gets all original rows',good(asked20,37,20,20)&&good(asked10,37,10,10)&&page(asked10).hasMore&&!legacy.j.pagination&&legacy.d.length===37)
  const byNumber=await buyer(path+'?limit=1&search='+encodeURIComponent(original.orderNumber.toLowerCase())),byId=await buyer(path+'?limit=1&q='+encodeURIComponent(orderId)),byExact=await buyer(path+'?limit=1&orderId='+encodeURIComponent(orderId))
  const fullNameLegacy=await buyer(path+'?search='+encodeURIComponent('árchive বাংলা')),fullNamePaged=await buyer(path+'?limit=100&search='+encodeURIComponent('ÁRCHIVE বাংলা'))
  check('actual older parent ID/ref and existing literal Unicode supplier-name search can be found before hydration, including one-row picker lookup',[byNumber,byId,byExact].every(r=>good(r,1,1,1)&&r.d[0].id===orderId)&&fullNameLegacy.d.length>0&&good(fullNamePaged,fullNameLegacy.d.length,100,fullNameLegacy.d.length)&&JSON.stringify(ids(fullNameLegacy))===JSON.stringify(ids(fullNamePaged)))
  for(const status of ['pending','confirmed','packed','shipped','delivered','cancelled','returned','partial','processing']){
   const old=await buyer(path+'?status='+status),selected=await buyer(path+'?status='+status+'&limit=100')
   assert(old.d.length>0,JSON.stringify({status,old:old.d.length}))
   assert(good(selected,old.d.length,100,old.d.length),JSON.stringify({status,old:old.d.length,paged:selected.j}))
   assert.deepEqual(ids(selected),ids(old),status)
  }
  check('explicit paged filtering matches existing canonical derived order state across all nine common statuses including mixed partial, processing and empty old shipments',true)
  const second=await buyer(path+'?limit=10&page=2'),more=()=>buyer(path+'?limit=10&cursor='+encodeURIComponent(page(asked10).nextCursor)),cursorSecond=await more()
  check('placed-at tie is stable across numbered and cursor pages; matching newer rows do not repeat',good(second,37,10,10)&&good(cursorSecond,37,10,10)&&JSON.stringify(ids(second))===JSON.stringify(ids(cursorSecond))&&ids(second).every(id=>!ids(asked10).includes(id)))
  await historyRows(36,1,latestDate)
  const repeated=await more(),fresh=await buyer(path+'?page=1')
  check('new insertion ahead of continuation leaves older selection unchanged; opt-in page default20 and total correct',good(repeated,38,10,10)&&JSON.stringify(ids(repeated))===JSON.stringify(ids(second))&&good(fresh,38,20,20)&&fresh.d[0].id===prefix+'-0036-order')
  let cursor=asked10,seen=new Set(ids(asked10))
  while(page(cursor).hasMore){cursor=await buyer(path+'?limit=10&cursor='+encodeURIComponent(page(cursor).nextCursor));assert.equal(cursor.s,200);for(const id of ids(cursor)){assert(!seen.has(id));seen.add(id)}}
  check('complete history continuation reaches actual original older order exactly once',seen.size===37&&seen.has(orderId)&&page(cursor).nextCursor===null)
  const empty=await buyer(path+'?limit=10&search=no-such-ordinary-order-ref')
  check('empty legitimate result has truthful zero and no continuation',good(empty,0,10,0)&&!page(empty).hasMore&&page(empty).nextCursor===null)
  const correctAddress=row=>row.shipping_address_evidence==='order_snapshot'&&row.shipping_address.from_snapshot&&row.shipping_address.address_line1==='Disposable QA only'
  check('existing historical address proof still true in legacy and paged compact records after actual address-book edit and deletion',[beforeDelete.d[0],afterDelete.d[0],byExact.d[0]].every(correctAddress)&&legacyAfterEdit.d[0].shipping_address_evidence==='live_unverified'&&(await buyer(path+'?limit=1&orderId='+encodeURIComponent(prefix+'-0001-order'))).d[0].shipping_address_evidence==='not_recorded')
  const stored=await db.orders.findUniqueOrThrow({where:{id:orderId}})
  check('existing original commercial evidence remains unchanged; neither archive nor address reads create a payment/refund or alter original purchase amount',stored.financialSnapshot===original.financialSnapshot&&stored.shippingAddressSnapshot===original.shippingAddressSnapshot&&stored.totalAmount===original.totalAmount&&stored.paymentStatus===original.paymentStatus&&await db.refunds.count()===0)
  console.log('TALLY',checks.length,'passed')
 }
}catch(error){console.error('BUYER ORDER HISTORY STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
