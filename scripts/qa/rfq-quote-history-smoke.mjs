// Actual participant quote submissions, before images, legacy gaps and private per-supplier reads.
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
 // No third fixture listing is needed for history.
 const av=matA.variants.find(v=>v.variantValue==='Natural'),originalBv=matB.variants.find(v=>v.variantValue==='Natural'),bv=matB.variants.find(v=>v.variantValue==='White')
 const specs=[{productName:'Woven mat set',specifications:'Show the finish and dimensions of the actual model',quantity:3,unit:'set'},
  {productName:'Retail carry bags',specifications:'25 paper handled bags per purchasing bundle',quantity:2,unit:'bundle',baseUnit:'pcs',bundleSize:25}]
 const rfq=await createRfq({sourcingLines:specs})
 const set=rfq.items.find(i=>i.unit==='set').id,pack=rfq.items.find(i=>i.unit==='bundle').id
 const offer=(requestItemId,offeredProductId,pricePerUnit,offeredVariantId)=>({requestItemId,offeredProductId,pricePerUnit,...(offeredVariantId?{offeredVariantId}:{})})
 const A=[offer(set,matA.id,100,av.id),offer(pack,bagA.id,175)],B=[offer(set,matB.id,110,bv.id),offer(pack,bagB.id,165)]
 const [ar,br]=await Promise.all([quote(seller,rfq.id,{lines:A}),quote(other,rfq.id,{lines:B})])
 assert.equal(ar.s,201);assert.equal(br.s,201);const qa=ar.d,qb=br.d
 const history=(ss,id,q,suffix='')=>ss('/api/rfq/'+id+'/quotes/'+q.id+'/history'+suffix)
 const qa2=await quote(seller,rfq.id,{lines:[offer(set,matA.id,89,av.id),offer(pack,bagA.id,160)],expectedRevision:qa.revision,deliveryDays:4,message:'Four days after confirmed order.'})
 assert.equal(qa2.s,201,JSON.stringify(qa2.j))
 const buyerA=await history(buyer,rfq.id,qa),sellerA=await history(seller,rfq.id,qa)
 assert.equal(buyerA.s,200,JSON.stringify(buyerA));const ar1=buyerA.d.history.find(x=>x.revision===1),ar2=buyerA.d.history.find(x=>x.revision===2)
 check('buyer and submitting supplier see the same two historically submitted sheets with actual event times',JSON.stringify(buyerA.d)===JSON.stringify(sellerA.d)&&buyerA.d.history.length===2&&buyerA.d.originRevision===1&&buyerA.d.currentRevision===2&&ar1.evidence==='submission'&&ar2.evidence==='submission'&&Date.parse(ar2.submittedAt)>Date.parse(ar1.submittedAt))
 check('exact original and revised SKU/variant, purchasing bundle, quantity, price, explicit lead time and note are retained without repricing',ar1.terms.lines.find(l=>l.requestItemId===set).variantId===av.id&&ar2.terms.lines.find(l=>l.requestItemId===set).pricePerUnit===89&&ar1.terms.lines.find(l=>l.requestItemId===pack).bundleSize===25&&ar1.terms.lines.find(l=>l.requestItemId===pack).quantity===2&&ar1.terms.totalPrice===650&&ar2.terms.totalPrice===587&&ar2.terms.deliveryDays===4&&ar2.terms.message==='Four days after confirmed order.'&&ar1.terms.message===null)
 const bOwn=await history(other,rfq.id,qb)
 check('independent participating supplier sees only its submitted sheet; submitted history is not a cross-supplier comparison',bOwn.d.history.length===1&&bOwn.d.supplierId===qb.supplierId&&bOwn.d.history[0].terms.lines.every(l=>l.supplierId===qb.supplierId)&&ar1.terms.lines.every(l=>l.supplierId===qa.supplierId))
 const partial=await history(buyer,rfq.id,qa,'?beforeRevision=2')
 check('older-page cursor returns only its evidence window, no fabricated revision zero on a known explicit origin',partial.d.history.length===1&&partial.d.history[0].revision===1&&partial.d.nextBeforeRevision===null)
 assert.equal((await accept(rfq.id,qa2.d)).s,200)
 const decided=await history(buyer,rfq.id,qa),lost=await history(other,rfq.id,qb)
 check('decision status is reported separately; award/rejection never edits either submitted history',decided.d.currentStatus==='accepted'&&lost.d.currentStatus==='rejected'&&JSON.stringify(decided.d.history)===JSON.stringify(buyerA.d.history))
 const originalListing=await db.products.findUniqueOrThrow({where:{id:bagA.id}})
 const edit={name:'Updated catalog label '+tag,sku:originalListing.sku,description:'Disposable later metadata',categoryId:category.d.id,unit:'pcs',bundleSize:25,moq:2,stockQuantity:originalListing.stockQuantity,basePrice:999,priceTiers:[],images:[],videos:[],variants:[],
  expectedInventoryRevision:originalListing.inventoryRevision,expectedUpdatedAt:originalListing.updatedAt.toISOString()}
 const rejectedPack=await seller('/api/supplier/products/'+bagA.id,{...edit,bundleSize:50},'PATCH')
 assert.equal(rejectedPack.s,409,JSON.stringify(rejectedPack.j));assert.equal(rejectedPack.j.code,'PRODUCT_PACK_IN_USE')
 const change=await seller('/api/supplier/products/'+bagA.id,edit,'PATCH');assert.equal(change.s,200,JSON.stringify(change.j))
 // Isolated historical row as it could have existed under the earlier editor.
 await db.products.update({where:{id:bagA.id},data:{bundleSize:50,inventoryRevision:{increment:1}}})
 check('current referenced repack is refused; valid metadata/price edit and older repacked row cannot rewrite earlier submitted offers',change.d.basePrice===999&&JSON.stringify((await history(buyer,rfq.id,qa)).d.history)===JSON.stringify(buyerA.d.history))
 const free=await createRfq({quantity:4,unit:'box'})
 const inquiry=await quote(other,free.id,{offeredProductId:null,pricePerUnit:31,message:'Inquiry only'});assert.equal(inquiry.s,201,JSON.stringify(inquiry.j))
 const iv=(await history(buyer,free.id,inquiry.d)).d.history[0]
 check('inquiry-only quote retains submitted scalar terms but never acquires a SKU or orderable basket',iv.terms.offerMode==='inquiry'&&iv.terms.pricePerUnit===31&&iv.terms.totalPrice===124&&iv.terms.offer===null&&iv.terms.lines===null)
 const exact=await quote(seller,free.id,{offeredProductId:matA.id,offeredVariantId:av.id,pricePerUnit:19})
 // The request is boxes, not mat sets: the supported writer must not invent a match.
 assert.equal(exact.s,409)
 const single=await createRfq({quantity:2,unit:'set'})
 const sq=await quote(seller,single.id,{offeredProductId:matA.id,offeredVariantId:av.id,pricePerUnit:19})
 assert.equal(sq.s,201,JSON.stringify(sq.j))
 const sr=(await history(buyer,single.id,sq.d)).d.history[0]
 check('explicit one-SKU history preserves the actual variant, agreed unit price, quantity and total without fabricating basket lines',sr.terms.offerMode==='sku'&&sr.terms.offer.variantId===av.id&&sr.terms.offer.unit==='set'&&sr.terms.offer.quantity===2&&sr.terms.offer.pricePerUnit===19&&sr.terms.totalPrice===38&&sr.terms.lines===null)
 const legacyReq=await createRfq({quantity:2,unit:'box'})
 const legacy=await quote(seller,legacyReq.id,{pricePerUnit:7});assert.equal(legacy.s,201,JSON.stringify(legacy.j))
 const historical=await history(seller,legacyReq.id,legacy.d)
 check('a genuinely recorded revision zero is not silently discarded or converted to an identified listing',historical.d.originRevision===0&&historical.d.history[0].revision===0&&historical.d.history[0].terms.offerMode===null&&historical.d.history[0].terms.totalPrice===14)
 // Represent older retention/migration states in this synthetic fixture only.
 const submissions=await db.auditLogs.findMany({where:{action:'rfq_quoted',entityId:rfq.id},orderBy:{createdAt:'asc'}})
 const mine=submissions.filter(e=>JSON.parse(e.metadata).quoteId===qa.id)
 assert.equal(mine.length,2)
 const altered=JSON.parse(mine[0].metadata)
 altered.after.message='Disputed historical term'
 await db.auditLogs.update({where:{id:mine[0].id},data:{metadata:JSON.stringify(altered)}})
 const contradicted=(await history(buyer,rfq.id,qa)).d.history.find(x=>x.revision===1)
 check('two contradictory persisted images of a revision are flagged rather than silently picking one',contradicted.evidence==='inconsistent'&&contradicted.terms===null)
 await db.auditLogs.delete({where:{id:mine[0].id}})
 const older=(await history(buyer,rfq.id,qa)).d.history.find(x=>x.revision===1)
 check('missing submission with a persisted preceding snapshot retains terms but not an invented submission date',older.evidence==='preceding_snapshot'&&older.submittedAt===null&&older.capturedAt===ar2.submittedAt&&older.terms.totalPrice===650)
 await db.auditLogs.update({where:{id:mine[1].id},data:{metadata:'historical audit summary only'}})
 const baseline=[await db.orders.count(),await db.payments.count(),await db.auditLogs.count(),await db.rfqQuotes.count()]
 const missing=(await history(buyer,rfq.id,qa)).d
 check('unrecorded legacy history remains explicitly unknown, even when a mutable current quote still exists; a read creates nothing',missing.originRevision===null&&missing.history.length===2&&missing.history.every(h=>h.evidence==='not_recorded'&&h.terms===null&&h.submittedAt===null)&&JSON.stringify(baseline)===JSON.stringify([await db.orders.count(),await db.payments.count(),await db.auditLogs.count(),await db.rfqQuotes.count()]))
 // Seed a long sequence of coherent persisted submissions in an isolated
 // import fixture to exercise cursor boundaries without backdating live bids.
 const seed=await db.auditLogs.findFirstOrThrow({where:{action:'rfq_quoted',entityId:legacyReq.id}}),first=JSON.parse(seed.metadata)
 let prev=first.after
 for(let i=1;i<=24;i++){
  const after={...prev,revision:i,pricePerUnit:7+i,totalPrice:2*(7+i)}
  await db.auditLogs.create({data:{action:seed.action,actorId:seed.actorId,entityType:seed.entityType,entityId:seed.entityId,createdAt:new Date(+seed.createdAt+i*1000),metadata:JSON.stringify({...first,before:prev,after})}})
  prev=after
 }
 await db.rfqQuotes.update({where:{id:legacy.d.id},data:{revision:24,pricePerUnit:31,totalPrice:62}})
 const pg1=(await history(buyer,legacyReq.id,legacy.d)).d,pg2=(await history(seller,legacyReq.id,legacy.d,'?beforeRevision='+pg1.nextBeforeRevision)).d
 check('long historical record paginates by stable revision, not dates or competitor events; all 25 preserved sheets are visible once',pg1.history.length===20&&pg1.history[0].revision===24&&pg1.nextBeforeRevision===5&&pg2.history.length===5&&pg2.history[4].revision===0&&pg2.nextBeforeRevision===null&&new Set([...pg1.history,...pg2.history].map(x=>x.revision)).size===25&&[...pg1.history,...pg2.history].every(x=>x.evidence==='submission'))
 console.log('TALLY',checks.length,'passed')
}catch(error){console.error('RFQ QUOTE HISTORY REGRESSION STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
