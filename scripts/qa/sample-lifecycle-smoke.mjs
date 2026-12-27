// Local sample request lifecycle and recorded original buying terms. No real dispatch, payment or external communication.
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
function session(origin=base.origin){let token='';return async(path,body,method=body===undefined?'GET':'POST',extra={})=>{const r=await fetch(origin+path,{method,headers:{...extra,...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(95000)});const j=await r.json().catch(()=>({}));if(typeof j.token==='string')token=j.token;return {s:r.status,j,d:j.data??j}}}
const admin=session(),seller=session(),buyer=session(),guest=session()
async function register(role,ss,suffix){const email=role+'-'+suffix+'-'+tag+'@example.invalid';const r=await ss('/api/auth/register',{email,password:pw,authProvider:'email',userType:role,fullName:'Disposable '+suffix,businessName:'Disposable QA',...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})});assert.equal(r.s,201,JSON.stringify(r.j));assert.equal((await ss('/api/auth/login',{email,password:pw})).s,200)}
const getProduct=async id=>(await guest(`/api/products/${id}`)).d
try{
 for(const [r,ss,label] of [['admin',admin,'admin'],['supplier',seller,'seller'],['buyer',buyer,'buyer']])await register(r,ss,label)
 const category=await admin('/api/admin/categories',{name:'RFQ SKU fixture '+tag,isActive:true});assert.equal(category.s,201)
 const address=await buyer('/api/addresses',{label:'Local warehouse',addressLine1:'Disposable QA only',city:'Dhaka',district:'Dhaka',postalCode:'1200',country:'Bangladesh'});assert.equal(address.s,201)
 async function listing(ss,label,variants,extra={}){const r=await ss('/api/supplier/products',{name:'QA '+label+' '+tag,description:'Local synthetic catalog SKU',sku:'QA-'+label+'-'+tag,categoryId:category.d.id,unit:'box',moq:5,basePrice:100,stockQuantity:variants.length?variants.reduce((n,v)=>n+v.stockQuantity,0):20,priceTiers:[],images:[],videos:[],variants,...extra});assert.equal(r.s,201,JSON.stringify(r.j));const ap=await admin('/api/admin/products',{productId:r.d.id,action:'approve',reason:'Local QA'},'PATCH');assert.equal(ap.s,200,JSON.stringify(ap.j));return getProduct(r.d.id)}


 const p=await listing(seller,'sample weighted',[],{unit:'kg',moq:5,stockQuantity:20})
 const buy=(body)=>buyer('/api/samples',{productId:p.id,...body})
 const tooPrecise=await buy({quantity:1.235,shippingAddressId:address.d.id})
 check('unsupported new quantity is rejected before creating any sample',tooPrecise.s===400&&await db.sampleOrders.count()===0)
 const one=await buy({quantity:1.25,shippingAddressId:address.d.id});assert.equal(one.s,201,JSON.stringify(one.j))
 const id=one.d.sampleId
 const change=await buyer('/api/addresses/'+address.d.id,{label:'Updated book entry',addressLine1:'Changed after sample request',city:'Dhaka',district:'Dhaka',postalCode:'1200',country:'Bangladesh'},'PUT')
 assert.equal(change.s,200,JSON.stringify(change.j))
 const buyerRow=async id=>(await buyer('/api/samples')).d.samples.find(r=>r.id===id)
 const sellerRow=async id=>(await seller('/api/supplier/samples')).d.samples.find(r=>r.id===id)
 const x=await sellerRow(id),y=await buyerRow(id)
 check('valid weighted amount below ordinary bulk MOQ remains a sample inquiry; both parties see original saved address after a later edit',x.quantity===1.25&&y.quantity===1.25&&x.shippingAddress.addressLine1==='Disposable QA only'&&y.shippingAddress.addressLine1===x.shippingAddress.addressLine1&&y.addressEvidence==='request_snapshot'&&x.addressEvidence===y.addressEvidence&&y.requestedItem.unit==='kg'&&y.declaredValueStatus==='not_declared')
 const declared=await seller('/api/samples/'+id,{action:'ship',samplePrice:12.5},'PATCH');assert.equal(declared.s,200,JSON.stringify(declared.j))
 const receipt=await buyer('/api/samples/'+id,{action:'deliver'},'PATCH')
 const completed=await buyerRow(id)
 check('supplier-recorded shipment and buyer receipt preserve declared sample value, original request quantity and address, no charge',receipt.s===200&&completed.status==='delivered'&&completed.samplePrice===12.5&&completed.valueDeclaredAt&&completed.declaredValueStatus==='declared'&&completed.shippingAddress.addressLine1==='Disposable QA only'&&await db.orders.count()===0&&await db.payments.count()===0)
 const re=await buy({quantity:1});assert.equal(re.s,201,JSON.stringify(re.j));assert.equal((await buyer('/api/samples/'+re.d.sampleId,{action:'cancel'},'PATCH')).s,200)
 check('terminal delivered/cancelled sample history does not block a new listing request',(await buy({quantity:1})).s===201)
 const bundle=await listing(seller,'sample pack',[{variantName:'Color',variantValue:'Blue',sku:'PACK-BLUE',stockQuantity:16},{variantName:'Color',variantValue:'Red',sku:'PACK-RED',stockQuantity:4}],{unit:'pcs',bundleSize:25,moq:5})
 const blue=bundle.variants.find(v=>v.variantValue==='Blue')
 const explicit=await buyer('/api/samples',{productId:bundle.id,variantId:blue.id,quantity:2});assert.equal(explicit.s,201,JSON.stringify(explicit.j))
 const requested=explicit.d.requestedItem
 check('an explicitly selected sample pack and variant is captured as exactly two 25-piece bundles, never 2 pieces',requested.selection==='variant'&&requested.variantId===blue.id&&requested.variantSku==='PACK-BLUE'&&requested.unit==='bundle'&&requested.baseUnit==='pcs'&&requested.bundleSize===25)
 const beforeCatalog=await db.products.findUniqueOrThrow({where:{id:bundle.id}})
 await db.products.update({where:{id:bundle.id},data:{name:'Later catalog name',bundleSize:50}})
 await db.productVariants.update({where:{id:blue.id},data:{variantValue:'New label'}})
 const original=await buyerRow(explicit.d.sampleId),originalSupplier=await sellerRow(explicit.d.sampleId)
 check('both histories keep original pack/name/option despite actual subsequent catalog relabel and repack; missing address remains unknown',original.requestedItem.bundleSize===25&&original.requestedItem.variantValue==='Blue'&&original.requestedItem.productName===beforeCatalog.name&&original.product.unit==='bundle'&&originalSupplier.requestedItem.bundleSize===25&&original.shippingAddress===null&&original.addressEvidence==='not_recorded')
 assert.equal((await buyer('/api/samples/'+explicit.d.sampleId,{action:'cancel'},'PATCH')).s,200)
 const listingLevel=await buyer('/api/samples',{productId:bundle.id,quantity:1});assert.equal(listingLevel.s,201)
 check('existing listing-level requests with available options remain explicit unselected coordination, not an inferred option',listingLevel.d.requestedItem.selection==='listing_with_options'&&listingLevel.d.requestedItem.variantId===null&&listingLevel.d.requestedItem.bundleSize===50)
 const secondary=process.env.QA_SAMPLE_SECONDARY_BASE
 let buyerPeer=buyer
 if(secondary){
  const u=new URL(secondary)
  assert(u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname)&&u.pathname==='/'&&!u.username&&!u.password&&!u.search&&!u.hash&&u.origin!==base.origin)
  buyerPeer=session(u.origin)
  assert.equal((await buyerPeer('/api/auth/login',{email:'buyer-buyer-'+tag+'@example.invalid',password:pw})).s,200)
 }
 const raceProduct=await listing(seller,'sample concurrent',[],{unit:'pcs',moq:5})
 const submissions=await Promise.all([buyer,buyerPeer,buyer,buyerPeer].map(ss=>ss('/api/samples',{productId:raceProduct.id,quantity:1})))
 const accepted=submissions.filter(r=>r.s===201),stored=await db.sampleOrders.findMany({where:{productId:raceProduct.id}})
 check('parallel normal retries create one active sample and one audit with the same existing request reference',accepted.length===1&&submissions.every(r=>r.s===201||(r.s===409&&r.j.sampleId===accepted[0].d.sampleId))&&stored.length===1&&await db.auditLogs.count({where:{entityId:stored[0].id,action:'sample_requested'}})===1,submissions.map(r=>r.s))
 const sampleId=stored[0].id,actions=await Promise.all([seller('/api/samples/'+sampleId,{action:'ship',samplePrice:0},'PATCH'),buyer('/api/samples/'+sampleId,{action:'cancel'},'PATCH')])
 const state=await db.sampleOrders.findUniqueOrThrow({where:{id:sampleId}})
 check('competing buyer cancellation and seller shipment commit one actual decision/audit only',actions.filter(r=>r.s===200).length===1&&actions.some(r=>r.s===409)&&['cancelled','shipped'].includes(state.status)&&await db.auditLogs.count({where:{entityId:sampleId,action:{in:['sample_cancelled','sample_shipped']}}})===1,actions.map(r=>r.s))
 const final=await db.products.findUniqueOrThrow({where:{id:bundle.id}})
 check('sample lifecycle never reserves or decrements ordinary stock or creates finance records',final.stockQuantity===beforeCatalog.stockQuantity&&final.soldCount===beforeCatalog.soldCount&&await db.orders.count()===0&&await db.payments.count()===0)
 console.log('TALLY',checks.length,'passed',secondary?'with independent application processes':'(single app process)')
}catch(error){console.error('SAMPLE LIFECYCLE STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
