// Negotiated whole-basket HTTP regression against a disposable loopback marketplace.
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
 const variants=[{variantName:'Pack',variantValue:'A',sku:'QA-A',stockQuantity:12},{variantName:'Pack',variantValue:'B',sku:'QA-B',stockQuantity:10}]
 const p=await listing(seller,'variant',variants),q=await listing(other,'other',variants),plain=await listing(seller,'plain',[]),bundle=await listing(seller,'bundle',[],{unit:'pcs',bundleSize:50})
 const a=p.variants.find(v=>v.variantValue==='A'),b=p.variants.find(v=>v.variantValue==='B'),qa=q.variants.find(v=>v.variantValue==='A');assert(a&&b&&qa)
 const sku=(product,quantity,unit,variant)=>({productId:product.id,quantity,unit,...(variant?{variantId:variant.id}:{})})
 const basketLines=[sku(p,3,'box',a),sku(p,2,'box',b),sku(bundle,2,'bundle'),sku(plain,1.25,'box')]
 const invalid=lines=>buyer('/api/rfq',{title:'Invalid test',description:'No order',basketLines:lines})
 check('refuses duplicate SKU, cross-supplier basket, missing variant and pieces in place of bundle',
   statuses(await invalid([basketLines[0],basketLines[0]]),await invalid([basketLines[0],sku(q,1,'box',qa)]),await invalid([sku(p,2,'box'),basketLines[2]]),await invalid([basketLines[0],sku(bundle,50,'pcs')]))==='400,400,400,409')
 const rfq=await createRfq({basketLines}),sid=p.supplierId
 const sellerView=(await seller('/api/supplier/rfqs/'+rfq.id)).d
 check('request read returns four exact lines, both variants, no summed quantity and the bundle pack size',
  rfq.requestMode==='basket'&&rfq.quantity===null&&sellerView.items.length===4&&sellerView.items.find(i=>i.requestedSku?.productId===bundle.id)?.requestedSku.bundleSize===50&&sellerView.items.filter(i=>i.requestedSku.productId===p.id).length===2)
 const priceFor=i=>i.requestedSku.productId===bundle.id?215.15:i.requestedSku.productId===plain.id?12.34:i.requestedSku.variantId===a.id?78.11:62.5
 const prices=items=>items.map(i=>({requestItemId:i.id,pricePerUnit:priceFor(i)}))
 const lines=prices(rfq.items),baseReq='/api/rfq/'+rfq.id
 check('cannot quote as other owner, omit one line, repeat a line, substitute a line or set an overall price',
  statuses(await quote(other,rfq.id,{lines}),await quote(seller,rfq.id,{lines:lines.slice(1)}),await quote(seller,rfq.id,{lines:[lines[1],...lines.slice(1)]}),
  await quote(seller,rfq.id,{lines:[{...lines[0],requestItemId:'another-line'},...lines.slice(1)]}),await quote(seller,rfq.id,{pricePerUnit:51,lines}))==='400,409,409,409,409')
 const first=await quote(seller,rfq.id,{lines,deliveryDays:4,message:'All four lines only'});assert.equal(first.s,201,JSON.stringify(first.j))
 const editedLines=lines.map(l=>({...l,pricePerUnit:l.pricePerUnit+1}))
 const next=await quote(seller,rfq.id,{lines:editedLines,deliveryDays:3,expectedRevision:first.d.revision})
 assert.equal(next.s,201,JSON.stringify(next.j));const qv=next.d
 const expected=rfq.items.reduce((n,i)=>n+Math.round(Math.round(i.quantity*100)*Math.round((priceFor(i)+1)*100)/100),0)/100
 check('whole-basket price is the sum of individually rounded money lines, not a synthetic unit price',
  qv.offerMode==='basket'&&qv.revision===first.d.revision+1&&qv.totalPrice===expected&&qv.pricePerUnit===null&&qv.lines.every(l=>l.requestItemId&&l.supplierId===sid))
 const viewed=(await detail(rfq.id)).quotes[0],own=(await seller('/api/supplier/rfqs/'+rfq.id)).d.myQuote
 check('seller and buyer overview retain identical exact revised terms',JSON.stringify(viewed.lines)===JSON.stringify(qv.lines)&&JSON.stringify(own.lines)===JSON.stringify(qv.lines))
 check('cannot award stale or unreviewed price revision or change an awarded basket',
   (await accept(rfq.id,first.d)).s===409&&(await buyer(baseReq+'/quotes/'+qv.id,{action:'accept'},'PATCH')).s===409&&(await accept(rfq.id,qv)).s===200&&(await quote(seller,rfq.id,{lines,expectedRevision:qv.revision})).s===409)
 check('owned address and separate freight consent are still mandatory',
   (await buyer(baseReq+'/convert-order',{shippingAddressId:address.d.id})).s===400&&(await buyer(baseReq+'/convert-order',{shippingAddressId:'not-this-account',shippingAgreedSeparately:true})).s===400)
 const before=await db.products.findMany({where:{id:{in:[p.id,plain.id,bundle.id]}},include:{variants:true}})
 const countBefore=await db.orders.count()
 const pair=await Promise.all([convert(rfq.id),convert(rfq.id)]),ok=pair.find(x=>x.s===201)
 check('simultaneous conversion stamps exactly one new negotiated order',statuses(...pair)==='201,409'&&await db.orders.count()===countBefore+1)
 const persisted=await db.orders.findUniqueOrThrow({where:{id:ok.d.orderId},include:{subOrders:{include:{items:true}}}})
 const ship=persisted.subOrders[0],snapshot=JSON.parse(persisted.financialSnapshot)
 const after=await db.products.findMany({where:{id:{in:[p.id,plain.id,bundle.id]}},include:{variants:true}})
 const persistedLines=qv.lines.every(l=>ship.items.some(it=>it.productId===l.productId&&it.variantId===l.variantId&&it.quantity===l.quantity&&it.unitPrice===l.pricePerUnit&&it.totalPrice===l.totalPrice))
 check('all four goods delivered by one quoted supplier, exact price, unit, address, unpaid and freight undetermined',
  persisted.totalAmount===expected&&persisted.paymentStatus==='unpaid'&&persisted.shippingAddressId===address.d.id&&persisted.subOrders.length===1&&ship.supplierId===sid&&ship.subtotal===expected&&ship.shippingCost===null&&persistedLines&&ship.items.length===4&&snapshot.shipments[0].items.some(i=>i.unit==='bundle'&&i.bundleSize===50)&&snapshot.originalTotal===expected&&snapshot.shipments[0].shipping===null)
 const negotiated=(await buyer('/api/orders/'+persisted.id)).d.procurement
 check('pinned basket order can recover exact accepted sheet and request-to-order lines without live repricing',negotiated?.evidence==='verified_at_conversion'&&negotiated.quote.id===qv.id&&negotiated.quote.revision===qv.revision&&negotiated.quote.totalPrice===expected&&negotiated.lines.every(l=>qv.lines.some(a=>a.requestItemId===l.requestItemId&&a.productId===l.offer.productId&&a.variantId===l.offer.variantId&&a.pricePerUnit===l.offer.pricePerUnit)))
 for(const product of before){const now=after.find(p=>p.id===product.id),offers=qv.lines.filter(l=>l.productId===product.id),qty=offers.reduce((n,l)=>n+l.quantity,0)
  assert.equal(now.stockQuantity,product.stockQuantity-qty);assert.equal(now.inventoryRevision,product.inventoryRevision+1);assert.equal(now.soldCount,product.soldCount+qty)
  for(const v of product.variants)assert.equal(now.variants.find(n=>n.id===v.id).stockQuantity,v.stockQuantity-(offers.find(l=>l.variantId===v.id)?.quantity??0))
 }
 check('exact variant and aggregate stock changed once per touched listing',true)
 const audit=await db.auditLogs.findMany({where:{entityId:rfq.id,action:'rfq_quoted'},orderBy:{createdAt:'asc'}})
 check('previous and current negotiated price sheets remain auditable',audit.length===2&&JSON.parse(audit[1].metadata).before.lines.some(l=>l.pricePerUnit===first.d.lines[0].pricePerUnit)&&JSON.parse(audit[1].metadata).after.revision===qv.revision)
 // Two separately awarded requests compete for the last pack. Quoting/awarding
 // does not reserve anything. The unsuccessful conversion changes nothing.
 const remaining=after.find(x=>x.id===bundle.id).stockQuantity,competing=[sku(plain,1,'box'),sku(bundle,remaining,'bundle')]
 const r1=await createRfq({basketLines:competing}),r2=await createRfq({basketLines:competing})
 for(const r of [r1,r2]){const res=await quote(seller,r.id,{lines:prices(r.items)});assert.equal(res.s,201,JSON.stringify(res.j));assert.equal((await accept(r.id,res.d)).s,200)}
 const qBefore=await db.products.findUniqueOrThrow({where:{id:plain.id}})
 const results=await Promise.all([convert(r1.id),convert(r2.id)])
 const loser=[r1,r2][results.findIndex(r=>r.s===409)],checked=await detail(loser.id)
 const qAfter=await db.products.findUniqueOrThrow({where:{id:plain.id}})
 check('competing awarded baskets cannot oversell or partially reserve a losing request',
  statuses(...results)==='201,409'&&checked.convertedOrderId===null&&qAfter.stockQuantity===qBefore.stockQuantity-1&&qAfter.inventoryRevision===qBefore.inventoryRevision+1&&(await getProduct(bundle.id)).stockQuantity===0&&await db.orders.count()===countBefore+2)
 console.log('TALLY',checks.length,'passed')
}catch(error){console.error('RFQ BASKET REGRESSION STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
