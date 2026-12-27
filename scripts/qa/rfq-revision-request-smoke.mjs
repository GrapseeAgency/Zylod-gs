// Private non-binding quote revision request regression against a disposable loopback marketplace.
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
 const rfq=await createRfq({sourcingLines:specs})
 const set=rfq.items.find(i=>i.unit==='set').id,pack=rfq.items.find(i=>i.unit==='bundle').id
 const offer=(requestItemId,offeredProductId,pricePerUnit,offeredVariantId)=>({requestItemId,offeredProductId,pricePerUnit,...(offeredVariantId?{offeredVariantId}:{})})
 const A=[offer(set,matA.id,100,av.id),offer(pack,bagA.id,175)],B=[offer(set,matB.id,110,bv.id),offer(pack,bagB.id,165)]
 const [ar,br]=await Promise.all([quote(seller,rfq.id,{lines:A}),quote(other,rfq.id,{lines:B})])
 assert.equal(ar.s,201);assert.equal(br.s,201);const qa=ar.d,qb=br.d
 const url=(id,q)=>'/api/rfq/'+id+'/quotes/'+q.id+'/revision-request'
 const view=id=>detail(id),mine=async(ss,id)=>(await ss('/api/supplier/rfqs/'+id)).d.myQuote
 const queue=async ss=>(await ss('/api/supplier/rfqs?needsRevision=true')).d
 const before=async()=>JSON.stringify([await db.orders.count(),await db.payments.count(),await db.escrowAccounts.count(),await db.products.findMany({orderBy:{id:'asc'},select:{id:true,stockQuantity:true,inventoryRevision:true}})])
 const baseline=await before()
 const req={expectedRevision:qa.revision,note:'Please review these terms for the same packs.',targets:[{requestItemId:pack,targetPricePerUnit:152.25}]}
 check('requires a real note/target, current revision and unchanged catalog quantity and unit',
  statuses(await buyer(url(rfq.id,qa),{expectedRevision:qa.revision}),await buyer(url(rfq.id,qa),{...req,expectedRevision:qa.revision+1}),
  await buyer(url(rfq.id,qa),{...req,targets:[{...req.targets[0],quantity:1}]}),await buyer(url(rfq.id,qa),{...req,targets:[{requestItemId:'another-line',targetPricePerUnit:20}]}))==='400,400,400,409')
 const posts=await Promise.all([buyer(url(rfq.id,qa),req),buyer(url(rfq.id,qa),req)])
 const first=posts.find(r=>r.s===201)?.d
 check('simultaneous identical buyer requests create one private immutable record and preserve reviewed per-bundle terms',statuses(...posts)==='200,201'&&posts[0].d.id===posts[1].d.id&&first?.status==='pending'&&first.quoteRevision===qa.revision&&first.targets[0].quantity===2&&first.targets[0].unit==='bundle'&&first.targets[0].bundleSize===25&&first.targets[0].quotedPricePerUnit===175&&first.targets[0].targetPricePerUnit===152.25)
 const firstView=await view(rfq.id),sellerA=await mine(seller,rfq.id),sellerB=await mine(other,rfq.id)
 check('buyer and only contacted supplier see pending targets; other vendor’s own sheet and queue contain none',
  firstView.quotes.find(q=>q.id===qa.id).revisionRequest.id===first.id&&sellerA.revisionRequest.targets[0].targetPricePerUnit===152.25&&sellerB.revisionRequest===null&&(await queue(seller)).some(r=>r.id===rfq.id)&&!(await queue(other)).some(r=>r.id===rfq.id))
 const realSeller=await db.supplierProfiles.findUniqueOrThrow({where:{id:matA.supplierId}})
 check('one notification to intended supplier and no quote change, inventory reservation, payment, escrow or order',
  await db.notifications.count({where:{relatedEntityId:rfq.id,title:'Buyer requested a quote revision',userId:realSeller.userId}})===1&&sellerA.totalPrice===qa.totalPrice&&sellerA.revision===qa.revision&&await before()===baseline)
 const declined=await seller(url(rfq.id,qa),{action:'decline',expectedRevision:qa.revision,note:'The offered pack price stands.'},'PATCH')
 const retry=await seller(url(rfq.id,qa),{action:'decline',expectedRevision:qa.revision,note:'The offered pack price stands.'},'PATCH')
 check('supplier decline is idempotent and leaves original offer pending at its original price',declined.s===200&&retry.s===200&&retry.d.id===first.id&&declined.d.status==='declined'&&(await mine(seller,rfq.id)).status==='pending'&&!(await queue(seller)).some(r=>r.id===rfq.id)&&await db.notifications.count({where:{relatedEntityId:rfq.id,title:'Supplier declined your revision request'}})===1)
 const bReq=await buyer(url(rfq.id,qb),{expectedRevision:qb.revision,targets:[{requestItemId:pack,targetPricePerUnit:144}],note:'Quote your best full sheet.'})
 assert.equal(bReq.s,201)
 assert.equal((await quote(other,rfq.id,{expectedRevision:qb.revision,lines:B.slice(0,1)})).s,400)
 check('an invalid partial response leaves the negotiation pending',(await mine(other,rfq.id)).revisionRequest.status==='pending')
 const answer=await quote(other,rfq.id,{expectedRevision:qb.revision,lines:[B[0],{...B[1],pricePerUnit:159}],deliveryDays:4})
 assert.equal(answer.s,201,JSON.stringify(answer.j))
 const response=(await mine(other,rfq.id)).revisionRequest,answered=answer.d
 check('valid seller full-sheet revision resolves request, retains buyer target separately, and requires fresh buyer award',
  answered.revisionRequest?.status==='revised'&&response.status==='revised'&&response.responseRevision===answered.revision&&response.targets[0].targetPricePerUnit===144&&answered.lines.find(l=>l.requestItemId===pack).pricePerUnit===159&&(await accept(rfq.id,qb)).s===409&&await before()===baseline)
 const noteOnly=await buyer(url(rfq.id,answered),{expectedRevision:answered.revision,note:'Can you improve delivery time?'})
 assert.equal(noteOnly.s,201);assert.deepEqual(noteOnly.d.targets,[])
 check('an outstanding non-binding request does not prevent awarding the unchanged reviewed sheet',
  (await accept(rfq.id,answered)).s===200&&(await mine(other,rfq.id)).revisionRequest.status==='closed'&&!(await queue(other)).some(r=>r.id===rfq.id))
 const buyerHistory=await buyer(url(rfq.id,answered)),sellerHistory=await other(url(rfq.id,answered))
 check('private history retains prior target alongside a later note-only request linked to its own exact revision',
  buyerHistory.s===200&&JSON.stringify(buyerHistory.d)===JSON.stringify(sellerHistory.d)&&buyerHistory.d.history.length===2&&buyerHistory.d.history[0].status==='closed'&&buyerHistory.d.history[1].status==='revised'&&buyerHistory.d.history[1].targets[0].targetPricePerUnit===144&&(await buyer(url(rfq.id,answered)+'?beforeRevision='+answered.revision)).d.history.length===1)
 const cv=await convert(rfq.id)
 check('only supplier prices were accepted, not the unaccepted buyer target; freight stays separate',cv.s===201&&cv.d.totalAmount===648&&cv.d.lines.find(l=>l.requestItemId===pack).pricePerUnit===159&&await db.orders.count()===1)
 const closed=await createRfq({sourcingLines:specs}),map=A.map(l=>({...l,requestItemId:closed.items.find(i=>i.unit===(l.requestItemId===set?'set':'bundle')).id}))
 const cq=(await quote(seller,closed.id,{lines:map})).d
 assert.equal((await buyer(url(closed.id,cq),{expectedRevision:cq.revision,note:'Check timing.'})).s,201)
 const mod=await admin('/api/admin/rfqs/'+closed.id,{status:'closed'},'PATCH')
 check('moderator closing a still-live request closes its negotiation without replacing an awarded request',
  mod.s===200&&mod.d.status==='closed'&&(await mine(seller,closed.id)).revisionRequest.status==='closed'&&(await admin('/api/admin/rfqs/'+rfq.id,{status:'closed'},'PATCH')).s===409)
 const race=await createRfq({sourcingLines:specs}),rLines=A.map(l=>({...l,requestItemId:race.items.find(i=>i.unit===(l.requestItemId===set?'set':'bundle')).id}))
 const rOffer=(await quote(seller,race.id,{lines:rLines})).d
 const [proposal,reprice]=await Promise.all([buyer(url(race.id,rOffer),{expectedRevision:rOffer.revision,note:'Please revisit these terms.'}),
  quote(seller,race.id,{expectedRevision:rOffer.revision,lines:rLines.map(l=>({...l,pricePerUnit:l.pricePerUnit+1}))})])
 const last=await mine(seller,race.id)
 check('simultaneous buyer revision request and supplier repricing never attach targets to an unreviewed sheet',reprice.s===201&&last.revision===rOffer.revision+1&&
  ((proposal.s===201&&last.revisionRequest.status==='revised'&&last.revisionRequest.quoteRevision===rOffer.revision&&last.revisionRequest.responseRevision===last.revision)||(proposal.s===409&&last.revisionRequest===null)))
 console.log('TALLY',checks.length,'passed')
}catch(error){console.error('RFQ REVISION REQUEST REGRESSION STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
