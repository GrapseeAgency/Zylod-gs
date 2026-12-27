// Ordinary order-linked commercial complaint archive continuation; disposable local review-only decisions.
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


 const p=await listing(seller,'actual complaint order product',[],{unit:'box',moq:1,stockQuantity:20}),q=await listing(secondSeller,'actual second shipment product',[],{unit:'box',moq:1,stockQuantity:20})
 const parent=await buyer('/api/orders',{shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true,items:[{productId:p.id,quantity:1},{productId:q.id,quantity:1}]})
 assert.equal(parent.s,201,JSON.stringify(parent.j))
 const split=await db.subOrders.findMany({where:{orderId:parent.d.orderId}}),selected=split.find(r=>r.supplierId===p.supplierId),other=split.find(r=>r.supplierId===q.supplierId)
 assert.equal(split.length,2);assert(selected&&other)
 const buyerUser=await db.users.findUniqueOrThrow({where:{email:'buyer-buyer-'+tag+'@example.invalid'}})

 const actual=await buyer('/api/complaints',{category:'order_issue',title:'Exact earliest actual commercial complaint',description:'Disposable ordinary order-linked complaint for archive proof.',orderId:parent.d.orderId,subOrderId:selected.id})
 assert.equal(actual.s,201,JSON.stringify(actual.j));const id=actual.d.id
 assert.equal((await admin('/api/admin/complaints/'+id,{action:'start_review'},'PATCH')).s,200)
 const resolved=await admin('/api/admin/complaints/'+id,{action:'resolve',resolutionNote:'Actual local review-only outcome.',},'PATCH')
 assert.equal(resolved.s,200);assert.equal(resolved.d.remedy.kind,'review_only')
 // Model a lengthy legitimate history using synthetic historical rows only.
 // All seeded rows reference the actual local parent/shipment. Tied timestamps
 // exercise the stable persisted id secondary ordering.
 const oldTime=new Date('2025-01-01T00:00:00.000Z')
 await db.complaints.update({where:{id},data:{createdAt:oldTime}})
 const newerTime=new Date('2025-02-01T00:00:00.000Z')
 await db.complaints.createMany({data:Array.from({length:205},(_,i)=>({
   buyerId:buyerUser.id,orderId:parent.d.orderId,subOrderId:i%2?selected.id:other.id,
   category:'order_issue',title:'Synthetic historical commercial complaint '+i,
   description:'Disposable historical order-linked ordinary issue only.',status:'open',createdAt:newerTime,
  }))})
 const buyerPath='/api/complaints',adminPath='/api/admin/complaints'
 const bDefault=await buyer(buyerPath),aDefault=await admin(adminPath),aMax=await admin(adminPath+'?take=200')
 assert.equal(bDefault.s,200);assert.equal(aDefault.s,200);assert.equal(aMax.s,200)
 const bLookup=await buyer(buyerPath+'?complaintId='+id),aLookup=await admin(adminPath+'?complaintId='+id)
 if(process.env.QA_EXPECT_OLD_COMMERCIAL_COMPLAINT_ARCHIVE==='1'){
   check('prior actual buyer and admin list caps omit oldest actual commercial complaint',bDefault.d.length===100&&!bDefault.d.some(r=>r.id===id)&&aMax.d.complaints.length===200&&!aMax.d.complaints.some(r=>r.id===id)&&aDefault.d.counts.total===206)
   check('prior actual archive exact complaintId ignored; older resolved order complaint not reachable in list',bLookup.s===200&&!bLookup.d.some(r=>r.id===id)&&aLookup.s===200&&!aLookup.d.complaints.some(r=>r.id===id))
   console.log('BASELINE TALLY',checks.length,'passed')
 }else{
   check('existing buyer/admin no-option and maximum take sizes retained; accurate continuation and global admin status counts',bDefault.d.length===100&&aDefault.d.complaints.length===100&&aMax.d.complaints.length===200&&bDefault.j.pagination.total===206&&aMax.j.pagination.hasMore===true&&aDefault.d.counts.total===206&&aDefault.d.counts.open===205&&aDefault.d.counts.resolved===1)
   check('exact older complaint lookup finds actual review-only resolved complaint in both existing roles before limit, with unchanged admin global counts',bLookup.s===200&&bLookup.d.length===1&&bLookup.d[0].id===id&&bLookup.d[0].status==='resolved'&&bLookup.d[0].remedy.kind==='review_only'&&bLookup.d[0].orderId===parent.d.orderId&&bLookup.d[0].subOrderId===selected.id&&aLookup.s===200&&aLookup.d.complaints.length===1&&aLookup.d.complaints[0].id===id&&aLookup.d.complaints[0].remedy.kind==='review_only'&&aLookup.d.complaints[0].evidence.length===0&&aLookup.d.counts.total===206)
   const wanted=(await db.complaints.findMany({where:{buyerId:buyerUser.id},orderBy:[{createdAt:'desc'},{id:'desc'}],select:{id:true}})).map(r=>r.id)
   const first=await buyer(buyerPath+'?take=37');assert.equal(first.s,200)
   // An actual deliberate new filing between pages must not displace the
   // older persisted cursor window or be mistaken for the previous request.
   const newest=await buyer(buyerPath,{category:'order_issue',title:'New commercial complaint during archive viewing',description:'Disposable actual deliberately new order-linked issue.',orderId:parent.d.orderId,subOrderId:other.id});assert.equal(newest.s,201)
   const beforeReads=JSON.stringify({complaints:await db.complaints.findMany({orderBy:{id:'asc'}}),notices:await db.notifications.findMany({orderBy:{id:'asc'}}),audits:await db.auditLogs.findMany({orderBy:{id:'asc'}}),orders:await db.orders.findMany(),shipments:await db.subOrders.findMany(),lines:await db.orderItems.findMany(),products:await db.products.findMany(),payments:await db.payments.findMany(),refunds:await db.refunds.findMany(),transfers:await db.outboundTransferRecords.findMany()})
   const collect=async(ss,path,page,shape)=>{const ids=shape(page.d).map(r=>r.id);while(page.j.pagination.hasMore){assert(page.j.pagination.nextCursor);page=await ss(path+'&cursor='+encodeURIComponent(page.j.pagination.nextCursor));assert.equal(page.s,200,JSON.stringify(page.j));ids.push(...shape(page.d).map(r=>r.id))}assert.equal(page.j.pagination.nextCursor,null);return ids}
   const bIds=await collect(buyer,buyerPath+'?take=37',first,d=>d)
   check('actual buyer cursor enumerates all 206 older complaints once in stable order despite deliberate newer filing and 205 tied timestamps',JSON.stringify(bIds)===JSON.stringify(wanted)&&new Set(bIds).size===206&&!bIds.includes(newest.d.id))
   const full=(await db.complaints.findMany({orderBy:[{createdAt:'desc'},{id:'desc'}],select:{id:true}})).map(r=>r.id)
   const firstAdmin=await admin(adminPath+'?take=43');const aIds=await collect(admin,adminPath+'?take=43',firstAdmin,d=>d.complaints)
   check('actual admin stable continuation returns 207 total exact records once including new filing and oldest reviewed complaint',firstAdmin.j.pagination.total===207&&JSON.stringify(aIds)===JSON.stringify(full)&&new Set(aIds).size===207&&firstAdmin.d.counts.total===207)
   const secondPage=await buyer(buyerPath+'?take=37&page=2')
   check('numbered page fallback uses same stable order after new filing',secondPage.s===200&&secondPage.j.pagination.page===2&&JSON.stringify(secondPage.d.map(r=>r.id))===JSON.stringify(full.slice(37,74)))
   const exactCtx='?orderId='+parent.d.orderId+'&subOrderId='+selected.id+'&take=27'
   const bCtx=await buyer(buyerPath+exactCtx),aCtx=await admin(adminPath+exactCtx)
   const expectedCtx=(await db.complaints.findMany({where:{orderId:parent.d.orderId,subOrderId:selected.id},orderBy:[{createdAt:'desc'},{id:'desc'}],select:{id:true}})).map(r=>r.id)
   check('both actual archives filter exact original parent/shipment before pagination and retain admin global counts',bCtx.j.pagination.total===103&&aCtx.j.pagination.total===103&&aCtx.d.counts.total===207&&JSON.stringify(await collect(buyer,buyerPath+exactCtx,bCtx,d=>d))===JSON.stringify(expectedCtx)&&JSON.stringify(await collect(admin,adminPath+exactCtx,aCtx,d=>d.complaints))===JSON.stringify(expectedCtx))
   const completed=await admin(adminPath+exactCtx+'&status=resolved'),empty=await buyer(buyerPath+exactCtx+'&status=in_review')
   check('existing status semantics combine with exact references and real counts, including legitimate empty result',completed.s===200&&completed.j.pagination.total===1&&completed.d.complaints[0].id===id&&completed.d.counts.resolved===1&&completed.d.counts.total===207&&empty.s===200&&empty.d.length===0&&empty.j.pagination.total===0&&empty.j.pagination.hasMore===false)
   check('existing take validation preserved for both archives',(await buyer(buyerPath+'?take=101')).s===400&&(await admin(adminPath+'?take=201')).s===400)
   const afterReads=JSON.stringify({complaints:await db.complaints.findMany({orderBy:{id:'asc'}}),notices:await db.notifications.findMany({orderBy:{id:'asc'}}),audits:await db.auditLogs.findMany({orderBy:{id:'asc'}}),orders:await db.orders.findMany(),shipments:await db.subOrders.findMany(),lines:await db.orderItems.findMany(),products:await db.products.findMany(),payments:await db.payments.findMany(),refunds:await db.refunds.findMany(),transfers:await db.outboundTransferRecords.findMany()})
   check('archive continuation, reference and status reads change no actual complaint/notification/audit or commerce rows',beforeReads===afterReads)
   console.log('TALLY',checks.length,'passed')
 }
}catch(error){console.error('COMMERCIAL COMPLAINT ARCHIVE STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
