// Ordinary support ticket history and exact recorded references; disposable synthetic archive only.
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







 const p=await listing(seller,'actual linked order support product',[],{unit:'box',moq:1,stockQuantity:20})
 const placed=await buyer('/api/orders/create-direct',{productId:p.id,quantity:1,shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true});assert.equal(placed.s,201)
 const commerce=async()=>JSON.stringify({orders:await db.orders.findMany({orderBy:{id:'asc'}}),payments:await db.payments.findMany({orderBy:{id:'asc'}}),refunds:await db.refunds.findMany({orderBy:{id:'asc'}}),stock:await db.products.findMany({orderBy:{id:'asc'},select:{id:true,stockQuantity:true,inventoryRevision:true}})})
 const originalCommerce=await commerce()
 const buyerUser=await db.users.findUniqueOrThrow({where:{email:'buyer-buyer-'+tag+'@example.invalid'}}),sellerUser=await db.users.findUniqueOrThrow({where:{email:'supplier-seller-'+tag+'@example.invalid'}})
 const otherUser=await db.users.findUniqueOrThrow({where:{email:'supplier-other-'+tag+'@example.invalid'}}),otherProfile=await db.supplierProfiles.findUniqueOrThrow({where:{userId:otherUser.id}})
 const firstB=await buyer('/api/support/tickets',{category:'order_issue',subject:'Actual oldest linked order support',description:'Disposable buyer order clarification from the archive.',priority:'high',relatedOrderId:placed.d.orderId})
 const firstS=await seller('/api/supplier/support',{category:'orders',subject:'Actual oldest seller fulfillment issue',description:'Disposable seller order support from the archive.',priority:'urgent'})
 assert.equal(firstB.s,201);assert.equal(firstS.s,201)
 const bId=firstB.d.id,sId=firstS.d.id
 const beforeNew=new Date('2020-01-01T00:00:00Z'),tiedCreated=new Date('2024-01-01T00:00:00Z')
 // A real filed ticket represents the old reference; controlled timestamps
 // and historical synthetic rows model an existing large registry, not
 // repeated live filings or an attempted throughput/rate limit exercise.
 await db.supportTickets.update({where:{id:bId},data:{createdAt:beforeNew}})
 await db.sellerSupportTickets.update({where:{id:sId},data:{createdAt:beforeNew}})
 await db.supportTickets.createMany({data:Array.from({length:37},(_,i)=>({id:'local-b-'+String(i).padStart(3,'0')+'-'+tag,userId:buyerUser.id,category:'general',subject:'Archived buyer clarification '+i,description:'Synthetic historical buyer support ticket.',priority:'medium',status:i%3===0?'resolved':'open',createdAt:tiedCreated}))})
 const syntheticSeller=(supplierId,n,prefix)=>Array.from({length:n},(_,i)=>({id:prefix+String(i).padStart(3,'0')+'-'+tag,supplierId,category:'orders',subject:'Historic seller fulfillment question '+i,description:'Synthetic historical seller support ticket.',priority:'medium',status:i%5===0?'resolved':'open',createdAt:tiedCreated}))
 await db.sellerSupportTickets.createMany({data:[...syntheticSeller(p.supplierId,105,'local-s-'),...syntheticSeller(otherProfile.id,4,'local-o-')]})
 const sellerList=await seller('/api/supplier/support'),adminSeller=await admin('/api/supplier/support'),buyerList=await buyer('/api/support/tickets')
 const sellerExact=await seller('/api/supplier/support?ticketId='+encodeURIComponent(sId)),adminExact=await admin('/api/supplier/support?ticketId='+encodeURIComponent(sId))
 const oldSellerDetail=await seller('/api/supplier/support/'+sId),oldBuyerDetail=await buyer('/api/support/tickets/'+bId)
 assert.equal(oldSellerDetail.s,200);assert.equal(oldBuyerDetail.s,200)
 if(process.env.QA_EXPECT_OLD_SUPPORT_ARCHIVE==='1'){
  check('prior normal seller support and admin seller registry cap100 omit real existing oldest thread and ignore requested exact archival reference',sellerList.s===200&&adminSeller.s===200&&sellerList.d.length===100&&adminSeller.d.length===100&&!sellerList.d.some(t=>t.id===sId)&&!adminSeller.d.some(t=>t.id===sId)&&sellerExact.d.length===100&&!sellerExact.d.some(t=>t.id===sId)&&adminExact.d.length===100&&!adminExact.d.some(t=>t.id===sId))
  check('prior buyer list remains legacy complete; explicit limit/ref ignored though actual linked old ticket exists',buyerList.d.length===38&&buyerList.d.some(t=>t.id===bId)&&(await buyer('/api/support/tickets?limit=7&ticketId='+bId)).d.length===38)
  console.log('BASELINE TALLY',checks.length,'passed')
 }else{
  const selected=(res,expected)=>res.s===200&&JSON.stringify(res.d.map(t=>t.id))===JSON.stringify(expected)
  const expectedSeller=await db.sellerSupportTickets.findMany({where:{supplierId:p.supplierId},orderBy:[{createdAt:'desc'},{id:'desc'}],select:{id:true}})
  const expectedBuyer=await db.supportTickets.findMany({where:{userId:buyerUser.id},orderBy:[{createdAt:'desc'},{id:'desc'}],select:{id:true}})
  const ids=rows=>rows.map(t=>t.id)
  const dataFingerprint=async()=>JSON.stringify({buyer:await db.supportTickets.findMany({orderBy:{id:'asc'}}),seller:await db.sellerSupportTickets.findMany({orderBy:{id:'asc'}}),audits:await db.auditLogs.findMany({orderBy:{id:'asc'}}),messages:await db.supportTicketMessages.findMany({orderBy:{id:'asc'}}),sellerMessages:await db.sellerSupportMessages.findMany({orderBy:{id:'asc'}}),commerce:await commerce()})
  const beforeReads=await dataFingerprint()
  check('seller legacy default remains most recent100 with stable ties, full actual 106 count and complete status totals; buyer legacy no-option list stays all 38 original rows',selected(sellerList,ids(expectedSeller).slice(0,100))&&sellerList.j.pagination.total===106&&sellerList.j.pagination.limit===100&&sellerList.j.pagination.hasMore&&sellerList.j.countsByStatus.open===85&&sellerList.j.countsByStatus.resolved===21&&selected(buyerList,ids(expectedBuyer))&&!buyerList.j.pagination)
  check('actual admin seller registry preserves recent100 rows and filer projection; whole 110 and status totals are honest',adminSeller.s===200&&adminSeller.d.length===100&&adminSeller.j.pagination.total===110&&adminSeller.j.countsByStatus.open===88&&adminSeller.j.countsByStatus.resolved===22&&adminSeller.d.every(t=>t.supplier?.id&&t.supplier?.email))
  check('normal seller and admin exact older filed ticket reference resolves original ID/status/priority, honest message facts and existing seller identity',selected(sellerExact,[sId])&&selected(adminExact,[sId])&&sellerExact.d[0].priority==='urgent'&&sellerExact.d[0].status==='open'&&sellerExact.d[0].messageCount===0&&sellerExact.d[0].lastMessage===null&&adminExact.d[0].supplier?.id===p.supplierId&&sellerExact.j.pagination.total===1&&sellerExact.j.countsByStatus.open===85&&adminExact.j.countsByStatus.open===88)
  const buyerExact=await buyer('/api/support/tickets?ticketId='+bId),buyerOrder=await buyer('/api/support/tickets?relatedOrderId='+placed.d.orderId),adminBuyer=await admin('/api/support/tickets?ticketId='+bId)
  check('actual buyer and admin exact old reference and buyer actual linked order lookup retain original ticket/order/priority and admin filer facts',selected(buyerExact,[bId])&&selected(buyerOrder,[bId])&&selected(adminBuyer,[bId])&&buyerExact.d[0].relatedOrderId===placed.d.orderId&&buyerOrder.d[0].relatedOrderId===placed.d.orderId&&buyerExact.d[0].priority==='high'&&buyerExact.d[0]._count.messages===0&&adminBuyer.d[0].user?.id===buyerUser.id&&buyerExact.j.countsByStatus.open===25&&buyerExact.j.countsByStatus.resolved===13)
  const oldOpen=await seller('/api/supplier/support?status=open&page=3&limit=30'),resolved=await admin('/api/supplier/support?status=resolved&limit=8'),buyerOpen=await buyer('/api/support/tickets?status=open&limit=8')
  check('literal existing status filters apply before numbered page selection and preserve registry totals',oldOpen.s===200&&oldOpen.d.length===25&&oldOpen.d.some(t=>t.id===sId)&&oldOpen.d.every(t=>t.status==='open')&&oldOpen.j.pagination.total===85&&oldOpen.j.countsByStatus.resolved===21&&resolved.d.length===8&&resolved.j.pagination.total===22&&resolved.d.every(t=>t.status==='resolved')&&buyerOpen.d.length===8&&buyerOpen.j.pagination.total===25&&buyerOpen.d.every(t=>t.status==='open'))
  async function allPages(ss,path,first,limit){const seen=[...first.d];let response=first
    let remaining=10
    while(response.j.pagination?.hasMore&&remaining--){const cursor=response.j.pagination.nextCursor;assert(cursor);response=await ss(path+(path.includes('?')?'&':'?')+'cursor='+encodeURIComponent(cursor));assert.equal(response.s,200,JSON.stringify(response.j));assert(response.d.length<=limit);seen.push(...response.d)}
    assert.equal(response.j.pagination.hasMore,false);assert.equal(response.j.pagination.nextCursor,null);return seen}
  const bFirst=await buyer('/api/support/tickets?limit=10'),sFirst=await seller('/api/supplier/support?limit=30')
  const bAll=await allPages(buyer,'/api/support/tickets?limit=10',bFirst,10),sAll=await allPages(seller,'/api/supplier/support?limit=30',sFirst,30)
  check('all older real references load once across stable tied-timestamp continuation pages; actual buyer38 and seller106 exactly match stored order',JSON.stringify(ids(bAll))===JSON.stringify(ids(expectedBuyer))&&JSON.stringify(ids(sAll))===JSON.stringify(ids(expectedSeller))&&new Set(ids(sAll)).size===106&&new Set(ids(bAll)).size===38)
  check('all ordinary archive and detail reads leave actual ticket, audit, message and commerce rows unchanged',await dataFingerprint()===beforeReads)
  const newSeller=await seller('/api/supplier/support',{category:'orders',subject:'New deliberately filed clarification',description:'Disposable newly filed support question.',priority:'medium'})
  assert.equal(newSeller.s,201)
  const sAfter=await allPages(seller,'/api/supplier/support?limit=30',sFirst,30),sRefresh=await seller('/api/supplier/support?limit=30')
  check('a deliberate real new filing before the old keyset anchor appears on refresh, never displaces/repeats any original older ticket during continuation',JSON.stringify(ids(sAfter))===JSON.stringify(ids(expectedSeller))&&sRefresh.d[0].id===newSeller.d.id&&sRefresh.j.pagination.total===107&&sRefresh.j.countsByStatus.open===86)
  console.log('TALLY',checks.length,'passed')
 }
}catch(error){console.error('SUPPORT TICKET ARCHIVE STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
