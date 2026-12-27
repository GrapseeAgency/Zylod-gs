// Existing ordinary sample and inspection history volume, exact references and stable record projections.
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







 const p=await listing(seller,'actual sample pack history',[{variantName:'Color',variantValue:'Blue',sku:'LOCAL-HISTORY-BLUE-'+tag,stockQuantity:20}],{unit:'pcs',bundleSize:25,moq:1})
 const q=await listing(seller,'actual measured sample history',[],{unit:'kg',moq:1,stockQuantity:20})
 const extra=await listing(seller,'actual later separate sample and inspection',[],{unit:'box',moq:1,stockQuantity:20})
 const variant=p.variants[0],body={shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true}
 const o1=await buyer('/api/orders/create-direct',{...body,productId:p.id,variantId:variant.id,quantity:1})
 const o2=await buyer('/api/orders/create-direct',{...body,productId:q.id,quantity:1})
 const o3=await buyer('/api/orders/create-direct',{...body,productId:extra.id,quantity:1})
 assert.equal(o1.s,201,JSON.stringify(o1.j));assert.equal(o2.s,201,JSON.stringify(o2.j));assert.equal(o3.s,201,JSON.stringify(o3.j))
 const buyerId=(await db.orders.findUniqueOrThrow({where:{id:o1.d.orderId}})).buyerId
 const sFirst=await buyer('/api/samples',{productId:p.id,variantId:variant.id,quantity:1.25,shippingAddressId:address.d.id})
 assert.equal(sFirst.s,201);const sampleId=sFirst.d.sampleId
 assert.equal((await buyer('/api/samples/'+sampleId,{action:'cancel'},'PATCH')).s,200)
 const sCurrent=await buyer('/api/samples',{productId:p.id,variantId:variant.id,quantity:1.25}),sOther=await buyer('/api/samples',{productId:q.id,quantity:1.25})
 assert.equal(sCurrent.s,201);assert.equal(sOther.s,201)
 const requestNote='Actual earlier buyer inspection request evidence.'
 const iFirst=await buyer('/api/inspections',{orderId:o1.d.orderId,inspectorType:'self',note:requestNote})
 assert.equal(iFirst.s,201);const inspectionId=iFirst.d.inspectionId
 assert.equal((await admin('/api/inspections/'+inspectionId,{action:'schedule',scheduledAt:'2030-05-10T09:00:00+06:00',note:'Local recorded slot only.'},'PATCH')).s,200)
 assert.equal((await admin('/api/inspections/'+inspectionId,{action:'fail',note:'Local actual recorded failure finding.'},'PATCH')).s,200)
 const iCurrent=await buyer('/api/inspections',{orderId:o1.d.orderId,inspectorType:'self',note:'Current actual first-order request.'}),iOther=await buyer('/api/inspections',{orderId:o2.d.orderId,inspectorType:'self',note:'Current actual second-order request.'})
 assert.equal(iCurrent.s,201);assert.equal(iOther.s,201)
 // Original actual request records and tied timestamps in a historical
 // disposable registry. Only terminal synthetic older entries are seeded.
 const oldest=new Date('2020-01-01T00:00:00Z'),tied=new Date('2024-01-01T00:00:00Z')
 await db.sampleOrders.update({where:{id:sampleId},data:{createdAt:oldest}})
 await db.inspectionRequests.update({where:{id:inspectionId},data:{createdAt:oldest,requestNote:null}})
 await db.sampleOrders.createMany({data:Array.from({length:38},(_,i)=>({id:'local-sample-history-'+String(i).padStart(3,'0')+'-'+tag,buyerId,supplierId:p.supplierId,productId:i%2?p.id:q.id,quantity:1.25,status:i%2?'cancelled':'delivered',samplePrice:0,createdAt:tied,updatedAt:tied}))})
 await db.inspectionRequests.createMany({data:Array.from({length:42},(_,i)=>({id:'local-inspection-history-'+String(i).padStart(3,'0')+'-'+tag,buyerId,orderId:i%2?o1.d.orderId:o2.d.orderId,inspectorType:'self',status:i%2?'failed':'completed',requestNote:'Synthetic historical request.',scheduledAt:tied,completedAt:tied,...(i%2?{failureReason:'Synthetic old local finding.'}:{reportUrl:'https://example.invalid/local-historical-report'}),createdAt:tied}))})
 const snapshot=async()=>JSON.stringify({samples:await db.sampleOrders.findMany({orderBy:{id:'asc'}}),inspections:await db.inspectionRequests.findMany({orderBy:{id:'asc'}}),audit:await db.auditLogs.findMany({orderBy:{id:'asc'}}),notices:await db.notifications.findMany({orderBy:{id:'asc'}}),products:await db.products.findMany({orderBy:{id:'asc'}}),orders:await db.orders.findMany({orderBy:{id:'asc'}}),payments:await db.payments.findMany({orderBy:{id:'asc'}})})
 const before=await snapshot()
 const bs=await buyer('/api/samples'),ss=await seller('/api/supplier/samples'),bi=await buyer('/api/inspections'),ai=await admin('/api/admin/inspections')
 const bSampleExact=await buyer('/api/samples?limit=1&sampleId='+sampleId),sSampleExact=await seller('/api/supplier/samples?limit=1&sampleId='+sampleId)
 const bInspectExact=await buyer('/api/inspections?limit=1&inspectionId='+inspectionId),aInspectExact=await admin('/api/admin/inspections?limit=1&inspectionId='+inspectionId)
 if(process.env.QA_EXPECT_OLD_SERVICE_HISTORY==='1'){
  check('prior actual sample buyer/seller list ignores explicit exact older sample reference and requested limit; all 41 rows returned despite existing real old snapshot and global stats',bs.d.samples.length===41&&ss.d.samples.length===41&&bSampleExact.d.samples.length===41&&sSampleExact.d.samples.length===41&&ss.d.stats.total===41&&bSampleExact.d.samples.some(x=>x.id===sampleId&&x.requestedItem.bundleSize===25))
  check('prior actual inspection buyer/admin list ignores explicit exact older inspection reference and requested limit; all 45 rows returned despite actual recorded original order and note evidence',bi.d.inspections.length===45&&ai.d.inspections.length===45&&bInspectExact.d.inspections.length===45&&aInspectExact.d.inspections.length===45&&ai.d.stats.total===45&&bInspectExact.d.inspections.some(x=>x.id===inspectionId&&x.requestNote===requestNote))
  console.log('BASELINE TALLY',checks.length,'passed')
 }else{
  const ids=rows=>rows.map(r=>r.id),equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
  const expectedSamples=await db.sampleOrders.findMany({where:{buyerId},orderBy:[{createdAt:'desc'},{id:'desc'}]})
  const expectedInspections=await db.inspectionRequests.findMany({where:{buyerId},orderBy:[{createdAt:'desc'},{id:'desc'}]})
  check('legacy no-option histories remain complete actual 41 sample and 45 inspection rows with stable original positions and existing full global stats',equal(ids(bs.d.samples),ids(expectedSamples))&&equal(ids(ss.d.samples),ids(expectedSamples))&&equal(ids(bi.d.inspections),ids(expectedInspections))&&equal(ids(ai.d.inspections),ids(expectedInspections))&&!bs.j.pagination&&!ss.j.pagination&&!bi.j.pagination&&!ai.j.pagination&&ss.d.stats.total===41&&ss.d.stats.requested===2&&ss.d.stats.delivered===19&&ss.d.stats.cancelled===20&&ai.d.stats.total===45&&ai.d.stats.pending===2&&ai.d.stats.failed===22&&ai.d.stats.completed===21)
  const bOld=bSampleExact.d.samples[0],sOld=sSampleExact.d.samples[0]
  check('actual exact older sampleId lookup returns only original request, variant/25-pack/quantity/address snapshot and truthful cancellation/value evidence, seller global counts unchanged',bSampleExact.s===200&&sSampleExact.s===200&&bSampleExact.j.pagination.total===1&&sSampleExact.j.pagination.total===1&&bOld.id===sampleId&&sOld.id===sampleId&&bOld.status==='cancelled'&&bOld.quantity===1.25&&bOld.requestedItem.variantId===variant.id&&bOld.requestedItem.bundleSize===25&&bOld.shippingAddress.addressLine1==='Disposable QA only'&&sOld.shippingAddress.addressLine1===bOld.shippingAddress.addressLine1&&bOld.itemEvidence==='request_snapshot'&&bOld.valueDeclarationEvidence==='not_declared'&&sSampleExact.d.stats.total===41)
  const biOld=bInspectExact.d.inspections[0],aiOld=aInspectExact.d.inspections[0]
  check('actual exact older inspectionId lookup returns only original failed request/order and audit-only original request note/finding; existing admin global stats stay entire registry',bInspectExact.s===200&&aInspectExact.s===200&&bInspectExact.j.pagination.total===1&&aInspectExact.j.pagination.total===1&&biOld.id===inspectionId&&aiOld.id===inspectionId&&biOld.orderId===o1.d.orderId&&biOld.status==='failed'&&biOld.requestNote===requestNote&&aiOld.requestNote===requestNote&&biOld.failureReason==='Local actual recorded failure finding.'&&aiOld.failureReason===biOld.failureReason&&aInspectExact.d.stats.total===45)
  const bProduct=await buyer('/api/samples?productId='+p.id+'&limit=10'),sProduct=await seller('/api/supplier/samples?productId='+p.id+'&limit=10'),bOrder=await buyer('/api/inspections?orderId='+o1.d.orderId+'&limit=10'),aOrder=await admin('/api/admin/inspections?orderId='+o1.d.orderId+'&limit=10')
  check('exact existing linked product/order filters apply before selection and count, without changing seller/admin global stats',bProduct.j.pagination.total===21&&sProduct.j.pagination.total===21&&sProduct.d.stats.total===41&&bProduct.d.samples.every(s=>s.product.id===p.id)&&bOrder.j.pagination.total===23&&aOrder.j.pagination.total===23&&aOrder.d.stats.total===45&&aOrder.d.inspections.every(i=>i.orderId===o1.d.orderId))
  const adminLegacyStatus=await admin('/api/admin/inspections?status=failed'),adminPagedStatus=await admin('/api/admin/inspections?status=failed&limit=5'),sellerPagedStatus=await seller('/api/supplier/samples?status=cancelled&limit=5'),buyerSampleStatus=await buyer('/api/samples?status=requested&limit=5')
  check('admin legacy status-only stays complete filtered list and actual global counts; explicit bounded existing statuses filter before paging without page-local headline totals',adminLegacyStatus.s===200&&adminLegacyStatus.d.inspections.length===22&&!adminLegacyStatus.j.pagination&&adminLegacyStatus.d.stats.total===45&&adminPagedStatus.d.inspections.length===5&&adminPagedStatus.j.pagination.total===22&&adminPagedStatus.d.stats.failed===22&&sellerPagedStatus.d.samples.length===5&&sellerPagedStatus.j.pagination.total===20&&sellerPagedStatus.d.stats.cancelled===20&&buyerSampleStatus.j.pagination.total===2&&buyerSampleStatus.d.samples.every(s=>s.status==='requested'))
  const bFirst=await buyer('/api/samples?limit=10'),sFirstPage=await seller('/api/supplier/samples?limit=10'),iFirstPage=await buyer('/api/inspections?limit=10'),adminFirst=await admin('/api/admin/inspections?limit=10')
  const bNumber=await buyer('/api/samples?limit=10&page=2')
  check('numbered page and first windows preserve stable stored tied-timestamp ID order with real continuation',equal(ids(bFirst.d.samples),ids(expectedSamples).slice(0,10))&&equal(ids(bNumber.d.samples),ids(expectedSamples).slice(10,20))&&equal(ids(sFirstPage.d.samples),ids(expectedSamples).slice(0,10))&&equal(ids(iFirstPage.d.inspections),ids(expectedInspections).slice(0,10))&&equal(ids(adminFirst.d.inspections),ids(expectedInspections).slice(0,10)))
  async function allPages(ss,path,initial,key){let page=initial,all=[...page.d[key]],remaining=10;while(page.j.pagination.hasMore&&remaining--){assert(page.j.pagination.nextCursor);page=await ss(path+'?limit=10&cursor='+encodeURIComponent(page.j.pagination.nextCursor));assert.equal(page.s,200,JSON.stringify(page.j));all.push(...page.d[key])}assert.equal(page.j.pagination.hasMore,false);assert.equal(page.j.pagination.nextCursor,null);return all}
  const bAll=await allPages(buyer,'/api/samples',bFirst,'samples'),sAll=await allPages(seller,'/api/supplier/samples',sFirstPage,'samples'),iAll=await allPages(buyer,'/api/inspections',iFirstPage,'inspections'),aAll=await allPages(admin,'/api/admin/inspections',adminFirst,'inspections')
  check('all actual older sample and inspection rows load exactly once across buyer/seller/admin stable pages, including genuine old snapshots and note-only evidence',equal(ids(bAll),ids(expectedSamples))&&equal(ids(sAll),ids(expectedSamples))&&equal(ids(iAll),ids(expectedInspections))&&equal(ids(aAll),ids(expectedInspections))&&new Set(ids(bAll)).size===41&&new Set(ids(iAll)).size===45&&bAll.at(-1).id===sampleId&&iAll.at(-1).id===inspectionId&&iAll.at(-1).requestNote===requestNote)
  check('all ordinary legacy and opt-in reads preserve exact recorded service history, audit, notices and actual commerce',await snapshot()===before)
  const newSample=await buyer('/api/samples',{productId:extra.id,quantity:1}),newInspection=await buyer('/api/inspections',{orderId:o3.d.orderId,inspectorType:'self',note:'Actual newer local request.'})
  assert.equal(newSample.s,201);assert.equal(newInspection.s,201)
  const sAfter=await allPages(seller,'/api/supplier/samples',sFirstPage,'samples'),iAfter=await allPages(admin,'/api/admin/inspections',adminFirst,'inspections'),sRefresh=await seller('/api/supplier/samples?limit=10'),iRefresh=await admin('/api/admin/inspections?limit=10')
  check('actual newer deliberate local sample/inspection filing between pages does not displace older records; refresh shows real new ID and whole actual totals',equal(ids(sAfter),ids(expectedSamples))&&equal(ids(iAfter),ids(expectedInspections))&&sRefresh.d.samples[0].id===newSample.d.sampleId&&iRefresh.d.inspections[0].id===newInspection.d.inspectionId&&sRefresh.d.stats.total===42&&sRefresh.d.stats.requested===3&&iRefresh.d.stats.total===46&&iRefresh.d.stats.pending===3)
  console.log('TALLY',checks.length,'passed')
 }
}catch(error){console.error('SAMPLE INSPECTION HISTORY STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
