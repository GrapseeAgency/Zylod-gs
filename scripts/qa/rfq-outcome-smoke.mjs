// Durable in-app outcome notifications from real, ordinary whole-request decisions. No external channels.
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
 assert.equal(ar.s,201);assert.equal(br.s,201)
 const ar2=await quote(seller,rfq.id,{lines:A,expectedRevision:ar.d.revision});assert.equal(ar2.s,201)
 const stock=async()=>JSON.stringify(await db.products.findMany({orderBy:{id:'asc'},select:{id:true,stockQuantity:true,inventoryRevision:true,soldCount:true}})),baseline=await stock()
 const feed=async(ss,id)=>(await ss('/api/notifications?types=system')).d.filter(x=>x.rfqOutcome?.rfqId===id)
 const stale=await accept(rfq.id,ar.d)
 check('stale review produces no supplier decision notice',stale.s===409&&(await feed(seller,rfq.id)).length===0&&(await feed(other,rfq.id)).length===0)
 const decisions=await Promise.all([accept(rfq.id,ar2.d),accept(rfq.id,ar2.d)])
 assert.deepEqual(decisions.map(r=>r.s).sort((a,b)=>a-b),[200,409])
 const [win,lose,buyerInbox]=await Promise.all([feed(seller,rfq.id),feed(other,rfq.id),feed(buyer,rfq.id)])
 check('whole award persists exactly one accepted and one not-selected own-sheet notice even on racing confirmation',win.length===1&&lose.length===1&&!buyerInbox.length&&win[0].rfqOutcome.quoteId===ar.d.id&&win[0].rfqOutcome.revision===2&&win[0].rfqOutcome.status==='accepted'&&win[0].rfqOutcome.reason==='accepted'&&lose[0].rfqOutcome.quoteId===br.d.id&&lose[0].rfqOutcome.revision===1&&lose[0].rfqOutcome.status==='rejected'&&lose[0].rfqOutcome.reason==='not_selected')
 check('buyer and competing suppliers are never named or priced in another supplier’s stored outcome; recipient can reopen their own decision offline',!JSON.stringify(lose).includes(ar.d.id)&&!JSON.stringify(win).includes(br.d.id)&&Object.keys(lose[0].rfqOutcome).sort().join(',')==='quoteId,reason,revision,rfqId,status'&&lose[0].title==='Your RFQ quote was not selected'&&win[0].message.includes('not a placed or paid order')&&(await other('/api/notifications/'+lose[0].id)).d.rfqOutcome.quoteId===br.d.id)
 check('outcome delivery never reserves goods, creates orders, charges or changes the previous whole-quote decision',await stock()===baseline&&await db.orders.count()===0&&await db.payments.count()===0&&(await detail(rfq.id)).quotes.filter(q=>q.status==='accepted').length===1)
 const next=await createRfq({sourcingLines:specs})
 const ids=new Map(next.items.map(i=>[i.unit,i.id]))
 const ac=await quote(seller,next.id,{lines:A.map(l=>({...l,requestItemId:ids.get(l.requestItemId===set?'set':'bundle')}))}),bc=await quote(other,next.id,{lines:B.map(l=>({...l,requestItemId:ids.get(l.requestItemId===set?'set':'bundle')}))})
 assert.equal(ac.s,201);assert.equal(bc.s,201)
 const decline=()=>buyer('/api/rfq/'+next.id+'/quotes/'+bc.d.id,{action:'reject',expectedRevision:bc.d.revision},'PATCH')
 assert.equal((await decline()).s,200);assert.equal((await decline()).s,409)
 const explicit=await feed(other,next.id)
 check('buyer-declined sheet is distinguished from a whole-award loss; repeat rejection cannot duplicate the account notice',explicit.length===1&&explicit[0].rfqOutcome.reason==='declined'&&explicit[0].rfqOutcome.quoteId===bc.d.id&&explicit[0].title==='Your RFQ quote was declined')
 assert.equal((await accept(next.id,ac.d)).s,200)
 check('a later award never notifies an already decided supplier twice, and no external delivery or payment setup is needed',(await feed(other,next.id)).length===1&&(await feed(seller,next.id)).length===1&&await db.orders.count()===0&&await db.payments.count()===0&&await stock()===baseline)
 console.log('TALLY',checks.length,'passed')
}catch(error){console.error('RFQ OUTCOME REGRESSION STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
