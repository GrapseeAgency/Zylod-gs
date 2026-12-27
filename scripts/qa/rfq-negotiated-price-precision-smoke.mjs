// Exact original negotiated unit-price tokens for ordinary orderable RFQ offers.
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
function session(origin=base.origin){let token='';return async(path,body,method=body===undefined?'GET':'POST')=>{const r=await fetch(origin+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:typeof body==='string'?body:JSON.stringify(body),signal:AbortSignal.timeout(95000)});const j=await r.json().catch(()=>({}));if(typeof j.token==='string')token=j.token;return {s:r.status,j,d:j.data??j}}}
const admin=session(),seller=session(),other=session(),buyer=session(),guest=session()
async function register(role,ss,suffix){const email=role+'-'+suffix+'-'+tag+'@example.invalid';const r=await ss('/api/auth/register',{email,password:pw,authProvider:'email',userType:role,fullName:'Disposable '+suffix,businessName:'Disposable QA',...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})});assert.equal(r.s,201,JSON.stringify(r.j));assert.equal((await ss('/api/auth/login',{email,password:pw})).s,200)}
const statuses=(...res)=>res.map(r=>r.s).sort((a,b)=>a-b).join(',')
const quote=(ss,id,body)=>ss(`/api/supplier/rfqs/${id}/quote`,body)
const accept=(id,q,revision=q.revision)=>buyer(`/api/rfq/${id}/quotes/${q.id}`,{action:'accept',expectedRevision:revision},'PATCH')
const detail=async id=>(await buyer(`/api/rfq/${id}`)).d
const createRfq=async body=>{const r=await buyer('/api/rfq',{title:'RFQ '+randomUUID(),description:'Disposable wholesale fixture',...body});assert.equal(r.s,201,JSON.stringify(r.j));return r.d}
const getProduct=async id=>(await guest(`/api/products/${id}`)).d
try{
 for(const [r,ss,label] of [['admin',admin,'admin'],['supplier',seller,'seller'],['supplier',other,'other'],['buyer',buyer,'buyer']])await register(r,ss,label)
 const category=await admin('/api/admin/categories',{name:'RFQ SKU fixture '+tag,isActive:true});assert.equal(category.s,201)
 const address=await buyer('/api/addresses',{label:'Local warehouse',addressLine1:'Disposable QA only',city:'Dhaka',district:'Dhaka',postalCode:'1200',country:'Bangladesh'});assert.equal(address.s,201)
 const convert=id=>buyer(`/api/rfq/${id}/convert-order`,{shippingAddressId:address.d.id,shippingAgreedSeparately:true})
 async function listing(ss,label,variants,extra={}){const r=await ss('/api/supplier/products',{name:'QA '+label+' '+tag,description:'Local synthetic catalog SKU',sku:'QA-'+label+'-'+tag,categoryId:category.d.id,unit:'box',moq:5,basePrice:100,stockQuantity:variants.length?variants.reduce((n,v)=>n+v.stockQuantity,0):20,priceTiers:[],images:[],videos:[],variants,...extra});assert.equal(r.s,201,JSON.stringify(r.j));const ap=await admin('/api/admin/products',{productId:r.d.id,action:'approve',reason:'Local QA'},'PATCH');assert.equal(ap.s,200,JSON.stringify(ap.j));return getProduct(r.d.id)}
 const plain=await listing(seller,'local exact RFQ box',[]),pack=await listing(seller,'local exact RFQ pack',[],{unit:'pcs',bundleSize:25})
 const linked=await createRfq({productId:plain.id,quantity:2,unit:'box',items:[{productName:plain.name,quantity:2,unit:'box'}]})
 const basket=await createRfq({basketLines:[{productId:plain.id,quantity:2,unit:'box'},{productId:pack.id,quantity:1,unit:'bundle'}]})
 const sourcing=await createRfq({sourcingLines:[{productName:'Actual required box',specifications:'Local exact source catalog box',quantity:2,unit:'box'},{productName:'Actual selected pack',specifications:'25 pieces per exact purchase bundle',quantity:1,unit:'bundle',baseUnit:'pcs',bundleSize:25}]})
 const inquiry=await createRfq({quantity:2,unit:'box'})
 const catalogPrices=basket.items.map(i=>({requestItemId:i.id,pricePerUnit:i.unit==='box'?10:20}))
 const sourcePrices=sourcing.items.map(i=>({requestItemId:i.id,offeredProductId:i.unit==='box'?plain.id:pack.id,pricePerUnit:i.unit==='box'?10:20}))
 const rawSingle=(price,extra={})=>'{"pricePerUnit":'+price+',"offeredProductId":'+JSON.stringify(plain.id)+','+JSON.stringify({message:'Negotiated explicit local price',...extra}).slice(1)
 const rawBasket=(lines,price,extra={})=>'{"lines":['+lines.map((line,i)=>JSON.stringify(line).replace(/"pricePerUnit":\d+(?:\.\d+)?/, '"pricePerUnit":'+(i===1?price:line.pricePerUnit))).join(',')+'],'+JSON.stringify(extra).slice(1)
 // Actual prior valid catalog quote, then a revision with meaningful raw precision.
 const original=await quote(seller,basket.id,{lines:catalogPrices,deliveryDays:4});assert.equal(original.s,201,JSON.stringify(original.j))
 const fingerprint=async()=>JSON.stringify({requests:await db.rfqRequests.findMany({orderBy:{id:'asc'}}),quotes:await db.rfqQuotes.findMany({orderBy:{id:'asc'}}),items:await db.rfqItems.findMany({orderBy:{id:'asc'}}),audits:await db.auditLogs.findMany({orderBy:{id:'asc'}}),notices:await db.notifications.findMany({orderBy:{id:'asc'}}),products:await db.products.findMany({orderBy:{id:'asc'},include:{variants:true}}),orders:await db.orders.findMany({orderBy:{id:'asc'}}),payments:await db.payments.findMany({orderBy:{id:'asc'}})})
 const beforeBad=await fingerprint()
 const badSingle=await quote(seller,linked.id,rawSingle('1.23000000000000001'))
 const badBasket=await quote(seller,basket.id,rawBasket(catalogPrices,'2.34000000000000001',{expectedRevision:original.d.revision,deliveryDays:3}))
 const badSource=await quote(seller,sourcing.id,rawBasket(sourcePrices,'3.45000000000000001',{deliveryDays:5}))
 if(process.env.QA_EXPECT_OLD_RFQ_PRICE_PRECISION==='1'){
  check('prior single explicit SKU quote silently stores a different rounded raw negotiated unit price',badSingle.s===201&&badSingle.d.offer.pricePerUnit===1.23&&badSingle.d.pricePerUnit===1.23&&badSingle.d.totalPrice===2.46&&(await detail(linked.id)).quotes[0].offer.pricePerUnit===1.23)
  check('prior whole catalog basket revision silently replaces exact submitted line amount with rounded price and increments revision',badBasket.s===201&&badBasket.d.id===original.d.id&&badBasket.d.revision===original.d.revision+1&&badBasket.d.lines.some(l=>l.pricePerUnit===2.34)&&(await detail(basket.id)).quotes[0].revision===badBasket.d.revision)
  check('prior sourcing basket accepts actual selected supplier SKU line at different rounded price',badSource.s===201&&badSource.d.lines.some(l=>l.pricePerUnit===3.45)&&badSource.d.lines.every(l=>l.supplierId===plain.supplierId))
  console.log('BASELINE TALLY',checks.length,'passed')
 }else{
  check('actual orderable single SKU rejects meaningful hidden raw precision before creating any quote',badSingle.s===400&&(await detail(linked.id)).quotes.length===0)
  check('actual catalog basket rejects a hidden-precision revised line without touching original full quote or revision',badBasket.s===400&&(await detail(basket.id)).quotes[0].revision===original.d.revision&&JSON.stringify((await detail(basket.id)).quotes[0].lines)===JSON.stringify(original.d.lines))
  check('actual explicit sourcing basket rejects hidden raw precision without creating a quote or changing any RFQ, audit, notice, inventory, order or payment record',badSource.s===400&&(await detail(sourcing.id)).quotes.length===0&&await fingerprint()===beforeBad)
  const third=await quote(seller,linked.id,rawSingle('1.234')),ordinaryBasketThird=await quote(seller,basket.id,rawBasket(catalogPrices,'2.345',{expectedRevision:original.d.revision}))
  check('existing ordinary third decimal and original positive grid remain unchanged',third.s===400&&ordinaryBasketThird.s===400&&await fingerprint()===beforeBad)
  const single=await quote(seller,linked.id,rawSingle('1.2300')),catalog=await quote(seller,basket.id,rawBasket(catalogPrices,'2.3400',{expectedRevision:original.d.revision,deliveryDays:3})),source=await quote(seller,sourcing.id,rawBasket(sourcePrices,'345e-2',{deliveryDays:5}))
  check('genuine equivalent exact trailing-zero and exponent decimals remain accepted; actual complete selected SKUs, line prices, totals/revision preserved',single.s===201&&single.d.offer.pricePerUnit===1.23&&single.d.totalPrice===2.46&&catalog.s===201&&catalog.d.revision===original.d.revision+1&&catalog.d.lines.find(l=>l.requestItemId===catalogPrices[1].requestItemId).pricePerUnit===2.34&&source.s===201&&source.d.lines.find(l=>l.requestItemId===sourcePrices[1].requestItemId).pricePerUnit===3.45&&source.d.lines.every(l=>l.supplierId===plain.supplierId))
  const advisory=await quote(seller,inquiry.id,'{"pricePerUnit":1.2345,"offeredProductId":null,"message":"Ordinary advisory inquiry, not an orderable SKU"}')
  check('existing advisory-only inquiry keeps its established fractional price convention without a new orderable grid',advisory.s===201&&advisory.d.offerMode==='inquiry'&&advisory.d.offer===null&&advisory.d.pricePerUnit===1.2345&&advisory.d.totalPrice===2.469)
  const history=await buyer('/api/rfq/'+basket.id+'/quotes/'+catalog.d.id+'/history'),versions=history.d.history
  check('real valid basket revision keeps original persisted submitted quote unchanged in participant history',history.s===200&&Array.isArray(versions)&&versions.some(v=>v.revision===original.d.revision&&v.evidence==='submission'&&JSON.stringify(v.terms.lines)===JSON.stringify(original.d.lines))&&versions.some(v=>v.revision===catalog.d.revision&&v.evidence==='submission'&&JSON.stringify(v.terms.lines)===JSON.stringify(catalog.d.lines)))
  const previous=process.env.QA_RFQ_PRICE_PREVIOUS_BASE
  if(previous){
   const u=new URL(previous);assert(u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname)&&u.pathname==='/'&&u.origin!==base.origin&&!u.username&&!u.password&&!u.search&&!u.hash)
   const oldSeller=session(u.origin);assert.equal((await oldSeller('/api/auth/login',{email:'supplier-seller-'+tag+'@example.invalid',password:pw})).s,200)
   const historic=await createRfq({productId:plain.id,quantity:2,unit:'box',items:[{productName:plain.name,quantity:2,unit:'box'}]})
   const old=await quote(oldSeller,historic.id,rawSingle('1.23000000000000001'));assert.equal(old.s,201,JSON.stringify(old.j))
   const stored=await db.rfqQuotes.findUniqueOrThrow({where:{id:old.d.id}}),viewed=(await detail(historic.id)).quotes[0]
   check('authentic previous-handler recorded price remains exact persisted historical evidence, no retrospective rewriting or invalidation',old.d.pricePerUnit===1.23&&viewed.offer.pricePerUnit===1.23&&viewed.revision===old.d.revision&&JSON.stringify(await db.rfqQuotes.findUniqueOrThrow({where:{id:old.d.id}}))===JSON.stringify(stored))
   const award=await accept(historic.id,old.d)
   check('buyer can still award the actual previously persisted revision and historical price; no order, reservation or payment invented',award.s===200&&(await detail(historic.id)).quotes[0].status==='accepted'&&(await db.rfqQuotes.findUniqueOrThrow({where:{id:old.d.id}})).pricePerUnit===1.23&&await db.orders.count()===0&&await db.payments.count()===0)
  }
  console.log('TALLY',checks.length,'passed',previous?'with authentic prior handler':'')
 }
}catch(error){console.error('RFQ PRICE PRECISION STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
