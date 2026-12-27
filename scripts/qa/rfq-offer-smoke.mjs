// One-SKU RFQ, accepted revision, and concurrency ledger. Loopback only.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
const base=new URL(process.env.QA_BASE??'http://127.0.0.1:3147')
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||base.protocol!=='http:'||!['127.0.0.1','localhost'].includes(base.hostname)||base.pathname!=='/'||base.username||base.password||base.search||base.hash||!process.env.ADMIN_BOOTSTRAP_SECRET)throw Error('Fresh disposable fixture, explicit administrator provisioning and loopback API required')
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
 const variants=[{variantName:'Pack',variantValue:'A',sku:'QA-A',stockQuantity:12},{variantName:'Pack',variantValue:'B',sku:'QA-B',stockQuantity:10}]
 const p=await listing(seller,'variant',variants),q=await listing(other,'other',variants),plain=await listing(seller,'plain',[]),bundle=await listing(seller,'bundle',[],{unit:'pcs',bundleSize:50})
 const a=p.variants.find(v=>v.variantValue==='A'),b=p.variants.find(v=>v.variantValue==='B'),qa=q.variants.find(v=>v.variantValue==='A');assert(a&&b&&qa)
 const wrong=(await buyer('/api/rfq',{title:'Wrong variant',description:'Local only',quantity:3,unit:'box',productId:p.id,variantId:qa.id}));check('buyer cannot link a foreign variant',wrong.s===400,wrong.s)
 const linked=await createRfq({productId:p.id,variantId:a.id,quantity:3,unit:'box',items:[{productName:p.name,quantity:3,unit:'box'}]})
 check('linked request persists exact requested variant',(await detail(linked.id)).requestedSku?.variantId===a.id)
 const otherOffer=await quote(other,linked.id,{pricePerUnit:77,offeredProductId:q.id,offeredVariantId:qa.id})
 const wrongVariant=await quote(seller,linked.id,{pricePerUnit:77,offeredProductId:p.id,offeredVariantId:b.id})
 const noVariant=await quote(seller,linked.id,{pricePerUnit:77,offeredProductId:p.id})
 check('seller cannot substitute other owner or variant, or omit required variant',statuses(otherOffer,wrongVariant,noVariant)==='409,409,409',statuses(otherOffer,wrongVariant,noVariant))
 const initial=await quote(seller,linked.id,{pricePerUnit:80,offeredProductId:p.id,offeredVariantId:a.id});assert.equal(initial.s,201,JSON.stringify(initial.j))
 const revised=await quote(seller,linked.id,{pricePerUnit:77,offeredProductId:p.id,offeredVariantId:a.id,expectedRevision:initial.d.revision});assert.equal(revised.s,201,JSON.stringify(revised.j))
 const stale=await accept(linked.id,initial.d),omitted=await buyer(`/api/rfq/${linked.id}/quotes/${initial.d.id}`,{action:'accept'},'PATCH')
 check('stale and omitted explicit revision cannot be awarded',stale.s===409&&omitted.s===409&&revised.d.revision===initial.d.revision+1,[stale.s,omitted.s])
 const current=(await detail(linked.id)).quotes[0];check('buyer sees immutable product, variant, quote revision and total',current.offer?.productId===p.id&&current.offer.variantId===a.id&&current.offer.quantity===3&&current.offer.totalPrice===231&&current.revision===revised.d.revision)
 check('buyer confirms exact latest negotiated revision',(await accept(linked.id,current)).s===200)
 check('accepted offer cannot be edited',(await quote(seller,linked.id,{pricePerUnit:1,offeredProductId:p.id,offeredVariantId:a.id,expectedRevision:current.revision})).s===409)
 const cv=await Promise.all([convert(linked.id),convert(linked.id)]),winner=cv.find(r=>r.s===201);check('concurrent variant RFQ conversion creates one order',statuses(...cv)==='201,409',statuses(...cv))
 const order=(await buyer(`/api/orders/${winner.d.orderId}`)).d,after=await getProduct(p.id)
 const line=order.subOrders?.[0]?.items?.[0]
 check('single-SKU order exposes original quote revision and linked order-item identity',order.procurement?.evidence==='verified_at_conversion'&&order.procurement.quote.id===current.id&&order.procurement.quote.revision===current.revision&&order.procurement.lines[0].orderItemId===line.id&&order.procurement.lines[0].offer.variantId===a.id)
 check('negotiated price and exact variant once, below negotiated MOQ; other SKU unchanged',order.totalAmount===231&&order.paymentStatus==='unpaid'&&line?.variant?.id===a.id&&line.quantity===3&&line.unitPrice===77&&after.stockQuantity===19&&after.variants.find(v=>v.id===a.id).stockQuantity===9&&after.variants.find(v=>v.id===b.id).stockQuantity===10)
 check('repeat accepted RFQ conversion cannot reserve stock twice',(await convert(linked.id)).s===409)
 const free=await createRfq({quantity:2,unit:'box'})
 const offers=await Promise.all([quote(seller,free.id,{pricePerUnit:71,offeredProductId:p.id,offeredVariantId:b.id}),quote(other,free.id,{pricePerUnit:72,offeredProductId:q.id,offeredVariantId:qa.id})]);assert(offers.every(r=>r.s===201),JSON.stringify(offers.map(r=>r.j.error)))
 const awards=await Promise.all(offers.map(r=>accept(free.id,r.d)));const view=await detail(free.id),accepted=view.quotes.filter(v=>v.status==='accepted');check('competing freeform SKU offers: precisely one revision awarded',statuses(...awards)==='200,409'&&accepted.length===1&&view.quotes.filter(v=>v.status==='rejected').length===1,statuses(...awards))
 const freeOrder=await convert(free.id);check('freeform one-SKU offer converts exclusively accepted seller product/variant',freeOrder.s===201&&freeOrder.d.productId===accepted[0].offer.productId&&freeOrder.d.variantId===accepted[0].offer.variantId&&freeOrder.d.totalAmount===accepted[0].totalPrice)
 const mixed=await createRfq({unit:'box',items:[{productName:'Item one',quantity:2,unit:'box'},{productName:'Item two',quantity:3,unit:'box'}]});const mix=await quote(seller,mixed.id,{pricePerUnit:75,offeredProductId:plain.id});check('multi-line sourcing cannot be coerced into one SKU',mix.s===409,mix.s)
 const inquiry=await quote(seller,mixed.id,{pricePerUnit:75});assert.equal(inquiry.s,201);check('multi-line inquiry can be accepted without creating an order',(await accept(mixed.id,inquiry.d)).s===200&&(await convert(mixed.id)).s===409)
 const vague=await createRfq({unit:'box'});check('description-only quote cannot silently become quantity one',(await quote(seller,vague.id,{pricePerUnit:75,offeredProductId:plain.id})).s===409)
 const wrongPack=await createRfq({quantity:50,unit:'pcs'});check('pieces cannot silently become bundles',(await quote(seller,wrongPack.id,{pricePerUnit:10,offeredProductId:bundle.id})).s===409)
 const exactPack=await createRfq({quantity:2,unit:'bundle'});const pack=await quote(seller,exactPack.id,{pricePerUnit:200,offeredProductId:bundle.id});check('explicit bundle offer describes base unit and size',pack.s===201&&pack.d.offer.unit==='bundle'&&pack.d.offer.baseUnit==='pcs'&&pack.d.offer.bundleSize===50&&pack.d.offer.quantity===2)
 const legacy=await createRfq({quantity:2,unit:'box',productId:p.id});const oldQuote=await quote(seller,legacy.id,{pricePerUnit:60});assert.equal(oldQuote.s,201);check('legacy unbound variant remains honest inquiry-only',(await buyer(`/api/rfq/${legacy.id}/quotes/${oldQuote.d.id}`,{action:'accept'},'PATCH')).s===200&&(await convert(legacy.id)).s===409)
 const simple=await createRfq({quantity:2,unit:'box',productId:plain.id});const old=await quote(seller,simple.id,{pricePerUnit:61});assert.equal(old.s,201);check('legacy safe nonvariant linked RFQ still exposes the orderable legacy offer',(await detail(simple.id)).quotes[0].legacyOffer?.productId===plain.id);const explicitInquiry=await quote(seller,simple.id,{pricePerUnit:61,offeredProductId:null,offeredVariantId:null,expectedRevision:old.d.revision});assert.equal(explicitInquiry.s,201);check('explicit inquiry mode overrides legacy linked-product conversion',(await detail(simple.id)).quotes[0].legacyOffer===null&&(await accept(simple.id,explicitInquiry.d)).s===200&&(await convert(simple.id)).s===409)
 const race=await createRfq({quantity:1,unit:'box'});const createRace=await Promise.all([quote(seller,race.id,{pricePerUnit:55,offeredProductId:plain.id}),quote(seller,race.id,{pricePerUnit:55,offeredProductId:plain.id})]);check('concurrent explicit offer creates exactly one seller quote',statuses(...createRace)==='201,409'&&(await detail(race.id)).quotes.length===1,statuses(...createRace))
 const rq=(await detail(race.id)).quotes[0];const editAward=await Promise.all([quote(seller,race.id,{pricePerUnit:58,offeredProductId:plain.id,expectedRevision:rq.revision}),accept(race.id,rq)]),afterRace=(await detail(race.id)).quotes[0];check('concurrent edit versus award never changes accepted revision',((editAward[0].s===201&&editAward[1].s===409&&afterRace.status==='pending'&&afterRace.pricePerUnit===58)||(editAward[0].s===409&&editAward[1].s===200&&afterRace.status==='accepted'&&afterRace.pricePerUnit===55)),editAward.map(r=>r.s))
 console.log('TALLY',checks.length,'passed')
}catch(error){console.error('RFQ OFFER REGRESSION STOPPED:',error.message);process.exitCode=1}
