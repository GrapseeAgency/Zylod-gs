// Existing ordinary support conversation history, exact stored timestamps and stable older-message continuation.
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
 const buyerUser=await db.users.findUniqueOrThrow({where:{email:'buyer-buyer-'+tag+'@example.invalid'}}),sellerUser=await db.users.findUniqueOrThrow({where:{email:'supplier-seller-'+tag+'@example.invalid'}}),adminUser=await db.users.findUniqueOrThrow({where:{email:'admin-admin-'+tag+'@example.invalid'}})
 const bTicket=await buyer('/api/support/tickets',{category:'order_issue',subject:'Actual long linked order conversation',description:'Disposable local support clarification.',priority:'high',relatedOrderId:placed.d.orderId})
 const sTicket=await seller('/api/supplier/support',{category:'orders',subject:'Actual long supplier conversation',description:'Disposable local seller support clarification.',priority:'urgent'})
 assert.equal(bTicket.s,201);assert.equal(sTicket.s,201)
 const bid=bTicket.d.id,sid=sTicket.d.id,bPath='/api/support/tickets/'+bid,sPath='/api/supplier/support/'+sid
 const bOld=await buyer(bPath+'/messages',{message:'Actual earlier buyer clarification.'}),sOld=await seller(sPath,{message:'Actual earlier seller clarification.'})
 assert.equal(bOld.s,201);assert.equal(sOld.s,201)
 const bLatest=await admin(bPath+'/messages',{message:'Actual latest admin response to buyer.'}),sLatest=await admin(sPath,{message:'Actual latest admin response to seller.'})
 assert.equal(bLatest.s,201);assert.equal(sLatest.s,201)
 // Actual original older reply, plus controlled past synthetic history
 // representing a long ordinary conversation, not repeated live requests.
 const firstTime=new Date('2020-01-01T00:00:00Z'),tiedTime=new Date('2024-01-01T00:00:00Z')
 await db.supportTicketMessages.update({where:{id:bOld.d.id},data:{createdAt:firstTime}})
 await db.sellerSupportMessages.update({where:{id:sOld.d.id},data:{createdAt:firstTime}})
 await db.supportTicketMessages.createMany({data:Array.from({length:45},(_,i)=>({id:'history-b-'+String(i).padStart(3,'0')+'-'+tag,ticketId:bid,senderId:i%2?adminUser.id:buyerUser.id,senderType:i%2?'admin':'user',message:'Disposable older buyer thread message '+i,createdAt:tiedTime}))})
 await db.sellerSupportMessages.createMany({data:Array.from({length:53},(_,i)=>({id:'history-s-'+String(i).padStart(3,'0')+'-'+tag,ticketId:sid,senderId:i%2?adminUser.id:sellerUser.id,senderRole:i%2?'admin':'supplier',message:'Disposable older seller thread message '+i,createdAt:tiedTime}))})
 const bState=()=>db.supportTickets.findUniqueOrThrow({where:{id:bid}}),sState=()=>db.sellerSupportTickets.findUniqueOrThrow({where:{id:sid}})
 const bRows=()=>db.supportTicketMessages.findMany({where:{ticketId:bid},orderBy:[{createdAt:'asc'},{id:'asc'}]})
 const sRows=()=>db.sellerSupportMessages.findMany({where:{ticketId:sid},orderBy:[{createdAt:'asc'},{id:'asc'}]})
 const fingerprint=async()=>JSON.stringify({b:await bState(),s:await sState(),bMessages:await bRows(),sMessages:await sRows(),audit:await db.auditLogs.findMany({orderBy:{id:'asc'}}),notices:await db.notifications.findMany({orderBy:{id:'asc'}}),commerce:await commerce()})
 const initial=await fingerprint()
 const bLegacy=await buyer(bPath),sLegacy=await seller(sPath),bPager=await buyer(bPath+'?limit=10'),sPager=await seller(sPath+'?limit=10'),bMessagePage=await buyer(bPath+'/messages?limit=10')
 if(process.env.QA_EXPECT_OLD_SUPPORT_MESSAGES==='1'){
  check('prior buyer detail and separate message read ignore explicit requested page size, returning all actual 47 message rows; current stored thread state and known old reference exist',bLegacy.s===200&&bLegacy.d.messages.length===47&&bPager.d.messages.length===47&&bMessagePage.d.length===47&&bPager.d.messages.some(m=>m.id===bOld.d.id)&&bPager.d.status==='in_progress')
  check('prior ordinary seller detail likewise returns all actual 55 messages and ignores requested page size/continuation, despite actual old/new messages and current status',sLegacy.s===200&&sLegacy.d.messages.length===55&&sPager.d.messages.length===55&&sPager.d.messages.some(m=>m.id===sOld.d.id)&&sPager.d.status==='in_progress'&&!sPager.j.pagination)
  console.log('BASELINE TALLY',checks.length,'passed')
 }else{
  const bExpected=await bRows(),sExpected=await sRows(),ids=rows=>rows.map(r=>r.id),same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
  const timestamps=(rows,expected)=>rows.every(m=>expected.some(x=>x.id===m.id&&x.createdAt.toISOString()===m.createdAt))
  check('legacy no-option buyer and seller detail and buyer message list retain complete chronological conversation and original actual timestamps',bLegacy.s===200&&sLegacy.s===200&&same(ids(bLegacy.d.messages),ids(bExpected))&&same(ids(sLegacy.d.messages),ids(sExpected))&&same(ids((await buyer(bPath+'/messages')).d),ids(bExpected))&&!bLegacy.j.pagination&&!sLegacy.j.pagination&&timestamps(bLegacy.d.messages,bExpected)&&timestamps(sLegacy.d.messages,sExpected))
  check('opt-in buyer/seller latest page is ten newest actual messages in chronological order, full 47/55 count and true older continuation preserved',bPager.s===200&&sPager.s===200&&bPager.d.messageCount===47&&sPager.d.messageCount===55&&bPager.j.pagination.total===47&&sPager.j.pagination.total===55&&bPager.j.pagination.hasMore&&sPager.j.pagination.hasMore&&same(ids(bPager.d.messages),ids(bExpected).slice(-10))&&same(ids(sPager.d.messages),ids(sExpected).slice(-10))&&bPager.d.messages.at(-1).id===bLatest.d.id&&sPager.d.messages.at(-1).id===sLatest.d.id)
  const bAdmin=await admin(bPath+'?limit=10'),sAdmin=await admin(sPath+'?limit=10'),bPage2=await buyer(bPath+'?limit=10&page=2')
  check('ordinary admin detail keeps current real filer/order/status projection and same actual page, numbered pages retain existing stable chronological message positions',bAdmin.s===200&&sAdmin.s===200&&bAdmin.d.user.id===buyerUser.id&&sAdmin.d.supplier.user.email===sellerUser.email&&bAdmin.d.relatedOrderId===placed.d.orderId&&bAdmin.d.status==='in_progress'&&sAdmin.d.status==='in_progress'&&same(ids(bAdmin.d.messages),ids(bPager.d.messages))&&same(ids(sAdmin.d.messages),ids(sPager.d.messages))&&same(ids(bPage2.d.messages),ids(bExpected).slice(-20,-10)))
  check('existing separate buyer own messages route has same actual cursor/total/ordered latest messages as detail',bMessagePage.s===200&&same(ids(bMessagePage.d),ids(bPager.d.messages))&&same(bMessagePage.j.pagination,bPager.j.pagination))
  async function allOlder(ss,path,initial,detail=true){let page=initial,all=detail?[...page.d.messages]:[...page.d],remaining=10
    while(page.j.pagination.hasMore&&remaining--){const next=page.j.pagination.nextCursor;assert(next);page=await ss(path+'?limit=10&cursor='+encodeURIComponent(next));assert.equal(page.s,200,JSON.stringify(page.j));const rows=detail?page.d.messages:page.d;assert(rows.length<=10);all=[...rows,...all]}
    assert.equal(page.j.pagination.hasMore,false);assert.equal(page.j.pagination.nextCursor,null);return all}
  const bAll=await allOlder(buyer,bPath,bPager),sAll=await allOlder(seller,sPath,sPager),msgAll=await allOlder(buyer,bPath+'/messages',bMessagePage,false)
  check('all actual historical message positions including tied timestamps and genuine older first reply load exactly once, chronological same stored sender/time/body',same(ids(bAll),ids(bExpected))&&same(ids(sAll),ids(sExpected))&&same(ids(msgAll),ids(bExpected))&&new Set(ids(bAll)).size===47&&new Set(ids(sAll)).size===55&&timestamps(bAll,bExpected)&&timestamps(sAll,sExpected)&&bAll[0].id===bOld.d.id&&sAll[0].id===sOld.d.id)
  check('all ordinary detail and conversation pages are read-only, preserving exact status, timestamps, messages, notices, audit and commerce rows',await fingerprint()===initial&&bPager.d.status==='in_progress'&&sPager.d.status==='in_progress'&&bPager.d.updatedAt===(await bState()).updatedAt.toISOString()&&sPager.d.updatedAt===(await sState()).updatedAt.toISOString())
  const newB=await buyer(bPath+'/messages',{message:'Actual newer buyer clarification while browsing.'}),newS=await seller(sPath,{message:'Actual newer seller clarification while browsing.'})
  assert.equal(newB.s,201);assert.equal(newS.s,201)
  const bAfter=await allOlder(buyer,bPath,bPager),sAfter=await allOlder(seller,sPath,sPager),latestB=await buyer(bPath+'?limit=10'),latestS=await seller(sPath+'?limit=10')
  check('new actual ordinary reply between older pages does not repeat/displace any original message; refresh shows new real reply, actual count/status and latest activity',same(ids(bAfter),ids(bExpected))&&same(ids(sAfter),ids(sExpected))&&latestB.d.messages.at(-1).id===newB.d.id&&latestS.d.messages.at(-1).id===newS.d.id&&latestB.d.messageCount===48&&latestS.d.messageCount===56&&latestB.d.status==='in_progress'&&latestS.d.status==='in_progress'&&latestB.d.updatedAt===(await bState()).updatedAt.toISOString()&&latestS.d.updatedAt===(await sState()).updatedAt.toISOString())
  console.log('TALLY',checks.length,'passed')
 }
}catch(error){console.error('SUPPORT CONVERSATION HISTORY STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
