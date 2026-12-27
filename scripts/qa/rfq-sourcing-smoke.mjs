// Competitive multi-supplier sourcing HTTP regression against a disposable loopback marketplace.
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
function session(){let token='';return async(path,body,method=body===undefined?'GET':'POST')=>{const r=await fetch(base.origin+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(95000)});const j=await r.json().catch(()=>({}));if(typeof j.token==='string')token=j.token;return {s:r.status,j,d:j.data??j}}}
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
 const variants=[{variantName:'Finish',variantValue:'Natural',sku:'MAT-N',stockQuantity:15},{variantName:'Finish',variantValue:'White',sku:'MAT-W',stockQuantity:10}]
 const matA=await listing(seller,'A-woven-mats',variants,{unit:'set'}),bagA=await listing(seller,'A-raised-handles',[],{unit:'pcs',bundleSize:25})
 const matB=await listing(other,'B-flat-weave',variants,{unit:'set'}),bagB=await listing(other,'B-paper-handles',[],{unit:'pcs',bundleSize:25})
 const wrongPack=await listing(other,'B-50-pack',[],{unit:'pcs',bundleSize:50})
 const av=matA.variants.find(v=>v.variantValue==='Natural'),originalBv=matB.variants.find(v=>v.variantValue==='Natural'),bv=matB.variants.find(v=>v.variantValue==='White')
 const specs=[{productName:'Woven mat set',specifications:'Show the finish and dimensions of the actual model',quantity:3,unit:'set'},
  {productName:'Retail carry bags',specifications:'25 paper handled bags per purchasing bundle',quantity:2,unit:'bundle',baseUnit:'pcs',bundleSize:25}]
 const bad=lines=>buyer('/api/rfq',{title:'Invalid sourcing fixture',description:'Disposable test',sourcingLines:lines})
 check('source specification, distinct lines, quantity and exact bundle basis are required',statuses(await bad([{...specs[0],specifications:''},specs[1]]),await bad([specs[0],specs[0]]),await bad([specs[0],{...specs[1],bundleSize:null}]),await bad([specs[0],{...specs[1],quantity:0}]))==='400,400,400,400')
 const rfq=await createRfq({sourcingLines:specs}),buyerDetail=await detail(rfq.id)
 const lineId=rfq.items.find(l=>l.unit==='set').id,packId=rfq.items.find(l=>l.unit==='bundle').id
 check('two explicit sourcing requirements stored without pretending any listing already matches',rfq.requestMode==='sourcing-basket'&&rfq.quantity===null&&buyerDetail.lineComparison.length===2&&buyerDetail.lineComparison.every(l=>l.offers.length===0)&&rfq.items.every(i=>i.requestedSku===null))
 const offer=(item,product,price,variant)=>({requestItemId:item,offeredProductId:product.id,pricePerUnit:price,...(variant?{offeredVariantId:variant.id}:{})})
 const A=[offer(lineId,matA,51,av),offer(packId,bagA,199)],B=[offer(packId,bagB,175),offer(lineId,matB,65,originalBv)]
 check('seller cannot omit a selected catalog listing, use a different supplier’s listing, omit variant or substitute a 50-pack for a 25-pack',
   statuses(await quote(seller,rfq.id,{lines:[{requestItemId:lineId,pricePerUnit:5},A[1]]}),await quote(seller,rfq.id,{lines:[B[1],A[1]]}),
   await quote(seller,rfq.id,{lines:[offer(lineId,matA,51),A[1]]}),await quote(other,rfq.id,{lines:[B[1],offer(packId,wrongPack,150)]}))==='400,409,409,409')
 const candidates=await Promise.all([quote(seller,rfq.id,{lines:A,deliveryDays:3,message:'Natural finish'}),quote(other,rfq.id,{lines:B,deliveryDays:6,message:'White finish'})])
 assert(candidates.every(r=>r.s===201),JSON.stringify(candidates.map(r=>r.j.error)))
 const [qa,qb]=candidates.map(r=>r.d)
 const revised=await quote(other,rfq.id,{lines:[B[0],{...B[1],offeredVariantId:bv.id,pricePerUnit:63.5}],deliveryDays:5,expectedRevision:qb.revision})
 assert.equal(revised.s,201);assert.equal(qb.lines.find(l=>l.requestItemId===lineId).variantId,originalBv.id);const review=await detail(rfq.id)
 const matrix=review.lineComparison.find(r=>r.requestItemId===lineId),bTerm=matrix.offers.find(o=>o.quoteId===qb.id)
 check('buyer sees both complete alternatives side by side, stable line IDs, original specs, different exact variants, seller, price, revision, total and lead time',
   matrix.requested.specifications===specs[0].specifications&&matrix.offers.length===2&&new Set(matrix.offers.map(o=>o.supplierId)).size===2&&matrix.offers.find(o=>o.quoteId===qa.id)?.offer.variantValue==='Natural'&&bTerm?.offer.productId===matB.id&&bTerm.offer.variantId===bv.id&&bTerm.offer.variantValue==='White'&&bTerm.offer.pricePerUnit===63.5&&bTerm.revision===revised.d.revision&&bTerm.quoteTotal===540.5&&bTerm.deliveryDays===5&&review.lineComparison.every(r=>r.offers.length===2))
 check('each seller can see their own sheet and never the buyer’s cross-vendor comparison',!(await seller('/api/supplier/rfqs/'+rfq.id)).d.lineComparison&&(await other('/api/supplier/rfqs/'+rfq.id)).d.myQuote.id===qb.id)
 check('out-of-date quote cannot win',(await accept(rfq.id,qb)).s===409)
 const chosen=await accept(rfq.id,revised.d),after=await detail(rfq.id)
 check('one entire reviewed supplier offer wins; other entire offer is rejected',chosen.s===200&&after.quotes.find(q=>q.id===qa.id).status==='rejected'&&after.quotes.find(q=>q.id===qb.id).status==='accepted')
 const list=[matA,bagA,matB,bagB,wrongPack],before=await db.products.findMany({where:{id:{in:list.map(p=>p.id)}},include:{variants:true}})
 const conversions=await Promise.all([convert(rfq.id),convert(rfq.id)]),ok=conversions.find(r=>r.s===201)
 assert.equal(statuses(...conversions),'201,409')
 const o=await db.orders.findUniqueOrThrow({where:{id:ok.d.orderId},include:{subOrders:{include:{items:true}}}}),shipment=o.subOrders[0],stock=await db.products.findMany({where:{id:{in:list.map(p=>p.id)}},include:{variants:true}})
 const matLine=shipment.items.find(l=>l.productId===matB.id),bagLine=shipment.items.find(l=>l.productId===bagB.id)
 check('conversion creates only the reviewed seller’s shipment and exact two SKUs, no guessed freight or money movement',
  o.totalAmount===540.5&&o.paymentStatus==='unpaid'&&o.subOrders.length===1&&shipment.supplierId===matB.supplierId&&shipment.shippingCost===null&&shipment.items.length===2&&matLine?.variantId===bv.id&&matLine?.unitPrice===63.5&&matLine.quantity===3&&bagLine?.unitPrice===175&&bagLine.quantity===2&&JSON.parse(o.financialSnapshot).shipments[0].items.some(i=>i.bundleSize===25))
 const buyerOrder=(await buyer('/api/orders/'+o.id)).d,fulfillingOrder=(await other('/api/supplier/orders/'+o.id)).d
 const origin=buyerOrder.procurement,shipmentOrigin=fulfillingOrder.procurement
 check('buyer and fulfilling seller order details link only the actual awarded revision and original request specs to exact order-item IDs',
  origin?.evidence==='verified_at_conversion'&&origin.request.id===rfq.id&&origin.quote.id===qb.id&&origin.quote.revision===revised.d.revision&&origin.quote.deliveryDays===5&&origin.quote.totalPrice===540.5&&origin.lines.length===2&&
  origin.lines.every(l=>shipment.items.some(i=>i.id===l.orderItemId&&i.productId===l.offer.productId&&i.unitPrice===l.offer.pricePerUnit))&&origin.lines.find(l=>l.requestItemId===lineId)?.requested.specifications===specs[0].specifications&&
  origin.lines.find(l=>l.requestItemId===packId)?.requested.bundleSize===25&&JSON.stringify(origin)===JSON.stringify(shipmentOrigin)&&!JSON.stringify(origin).includes(qa.id))
 for(const old of before){const now=stock.find(p=>p.id===old.id),qty=old.id===matB.id?3:old.id===bagB.id?2:0
  assert.equal(now.stockQuantity,old.stockQuantity-qty);assert.equal(now.inventoryRevision,old.inventoryRevision+(qty?1:0))
  for(const v of old.variants)assert.equal(now.variants.find(x=>x.id===v.id).stockQuantity,v.stockQuantity-(v.id===bv.id?3:0))
 }
 check('no inventory or inventory revision moved for rejected supplier or unselected variants',true)
 const race=await createRfq({sourcingLines:specs})
 const remap=offers=>offers.map(l=>({...l,requestItemId:race.items.find(i=>i.unit===(l.requestItemId===lineId?'set':'bundle')).id}))
 const raceQuotes=await Promise.all([quote(seller,race.id,{lines:remap(A)}),quote(other,race.id,{lines:remap(B)})])
 assert(raceQuotes.every(r=>r.s===201),JSON.stringify(raceQuotes))
 const awards=await Promise.all(raceQuotes.map(r=>accept(race.id,r.d))),raceView=await detail(race.id)
 check('simultaneous competing awards produce one entire accepted sheet, never a mix of suppliers',
  statuses(...awards)==='200,409'&&raceView.quotes.filter(q=>q.status==='accepted').length===1&&raceView.quotes.filter(q=>q.status==='rejected').length===1&&raceView.quotes.every(q=>q.lines.every(l=>l.supplierId===q.supplierId)))
 const selected=raceView.quotes.find(q=>q.status==='accepted'),chosenSeller=selected.supplierId===matA.supplierId?seller:other
 const unavailable=selected.lines.find(l=>l.unit==='bundle'),remainingLine=selected.lines.find(l=>l.unit==='set')
 const untouched=await db.products.findUniqueOrThrow({where:{id:remainingLine.productId}}),count=await db.orders.count()
 assert.equal((await chosenSeller('/api/supplier/products/'+unavailable.productId,{isActive:false},'PATCH')).s,200)
 const refused=await convert(race.id),still=await db.products.findUniqueOrThrow({where:{id:remainingLine.productId}})
 check('an awarded item becoming unavailable blocks the entire sourcing order without touching its other line or switching to the losing quote',
  refused.s===409&&(await detail(race.id)).convertedOrderId===null&&await db.orders.count()===count&&untouched.stockQuantity===still.stockQuantity&&untouched.inventoryRevision===still.inventoryRevision)
 const ordinary=await buyer('/api/orders/create-direct',{productId:wrongPack.id,quantity:5,shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true})
 assert.equal(ordinary.s,201,JSON.stringify(ordinary.j))
 const regular=(await buyer('/api/orders/'+ordinary.d.orderId)).d
 check('ordinary checkout does not acquire an invented negotiation',regular.procurement===null)
 // Represent the *old* pre-revision RFQ rows on this disposable order to
 // verify the historic display contract. Do not synthesize SKU or audit terms.
 const legacy=await db.rfqRequests.create({data:{buyerId:regular.buyerId,title:'Synthetic historical RFQ',description:'Historical source link only',status:'awarded',
  convertedOrderId:regular.id,convertedOrderNumber:regular.orderNumber,quotes:{create:{supplierId:wrongPack.supplierId,status:'accepted',pricePerUnit:100,totalPrice:500}}}})
 await db.auditLogs.create({data:{actorId:regular.buyerId,entityId:legacy.id,entityType:'rfqRequests',action:'rfq_converted_to_order',metadata:JSON.stringify({after:{convertedOrderId:regular.id,convertedOrderNumber:regular.orderNumber,shippingAgreedSeparately:true}})}})
 const historic=(await buyer('/api/orders/'+regular.id)).d.procurement
 check('pre-revision RFQ conversion shows its real request link but never invents a reviewed revision or historical SKU',historic?.evidence==='request_link_only'&&historic.request.id===legacy.id&&historic.quote===null&&historic.lines.length===0)
 // The current listing editor must refuse changing a purchased pack in place.
 const live=await db.products.findUniqueOrThrow({where:{id:bagB.id}})
 const edit={name:bagB.name+' new catalog label',sku:live.sku,description:'Updated disposable listing',
  categoryId:category.d.id,unit:'pcs',bundleSize:25,moq:5,basePrice:660,stockQuantity:live.stockQuantity,priceTiers:[],images:[],videos:[],variants:[],
  expectedInventoryRevision:live.inventoryRevision,expectedUpdatedAt:live.updatedAt.toISOString()}
 const rejectedPack=await other('/api/supplier/products/'+bagB.id,{...edit,bundleSize:50},'PATCH')
 assert.equal(rejectedPack.s,409,JSON.stringify(rejectedPack.j));assert.equal(rejectedPack.j.code,'PRODUCT_PACK_IN_USE')
 const changed=await other('/api/supplier/products/'+bagB.id,edit,'PATCH');assert.equal(changed.s,200,JSON.stringify(changed.j))
 // Older versions did allow repacking a referenced plain listing. The
 // disposable legacy state remains useful for verifying immutable order terms.
 await db.products.update({where:{id:bagB.id},data:{bundleSize:50,inventoryRevision:{increment:1}}})
 const retained=(await other('/api/supplier/orders/'+o.id)).d.procurement
 const agreed=retained?.lines.find(l=>l.requestItemId===packId)?.offer
 check('current referenced pack edit is refused; valid metadata/price edit and a legacy repacked row cannot rewrite original seller order procurement terms',changed.d.basePrice===660&&retained?.evidence==='verified_at_conversion'&&agreed?.productName===bagB.name&&agreed.bundleSize===25&&agreed.pricePerUnit===175&&retained.quote.totalPrice===540.5)
 console.log('TALLY',checks.length,'passed')
}catch(error){console.error('RFQ SOURCING REGRESSION STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
