// Repeat procurement through a current-terms cart preview, not another order against a disposable loopback marketplace.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
const base=new URL(process.env.QA_BASE??'http://127.0.0.1:3147')
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||base.protocol!=='http:'||!['127.0.0.1','localhost'].includes(base.hostname)||base.pathname!=='/'||base.username||base.password||base.search||base.hash||!process.env.ADMIN_BOOTSTRAP_SECRET)throw Error('Fresh disposable fixture, explicit administrator provisioning and loopback API required')
// Optional second loopback application process for durable receipt checks.
const secondary=process.env.QA_REORDER_SECONDARY_BASE?new URL(process.env.QA_REORDER_SECONDARY_BASE):base
if(secondary.protocol!=='http:'||!['127.0.0.1','localhost'].includes(secondary.hostname)||secondary.pathname!=='/'||secondary.username||secondary.password||secondary.search||secondary.hash)throw Error('Secondary application must be a disposable loopback fixture')
const { PrismaClient }=await import('@prisma/client')
const { realpathSync }=await import('node:fs')
const file=(process.env.DATABASE_URL??'').slice(5)
const root=process.env.GITHUB_ACTIONS==='true' && process.env.RUNNER_TEMP?realpathSync(process.env.RUNNER_TEMP):'/tmp'
if(!file.startsWith(root+'/') || process.env.DATABASE_URL!=='file:'+realpathSync(file))throw Error('An isolated disposable SQLite database is required')
const db=new PrismaClient()
const pw='Local!Qa9-'+randomUUID(),tag=randomUUID(),checks=[]
function check(name,cond,detail=''){checks.push({name,ok:!!cond});console.log(`${cond?'PASS':'FAIL'} ${name} ${typeof detail==='string'?detail:JSON.stringify(detail)}`);assert(cond,name)}
function session(){let token='';return async(path,body,method=body===undefined?'GET':'POST',origin=base.origin)=>{const r=await fetch(origin+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(95000)});const j=await r.json().catch(()=>({}));if(typeof j.token==='string')token=j.token;return {s:r.status,j,d:j.data??j}}}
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
 const cloth=await listing(seller,'repeat-stock',[{variantName:'Finish',variantValue:'Raw',stockQuantity:20},{variantName:'Finish',variantValue:'Polished',stockQuantity:20,priceOverride:95}],
  {unit:'kg',moq:3,maxOrderQty:12,basePrice:100,priceTiers:[{minQty:5,maxQty:8,pricePerUnit:70}]})
 const pack=await listing(seller,'repeat-25pack',[],{unit:'pcs',bundleSize:25,moq:1,basePrice:80,stockQuantity:50})
 const raw=cloth.variants.find(v=>v.variantValue==='Raw'),polished=cloth.variants.find(v=>v.variantValue==='Polished')
 const r=await createRfq({basketLines:[{productId:cloth.id,variantId:raw.id,quantity:2,unit:'kg'},{productId:cloth.id,variantId:polished.id,quantity:4,unit:'kg'},{productId:pack.id,quantity:2,unit:'bundle'}]})
 const quoteResult=await quote(seller,r.id,{lines:r.items.map(i=>({requestItemId:i.id,pricePerUnit:i.unit==='kg'?13:17}))});assert.equal(quoteResult.s,201)
 assert.equal((await accept(r.id,quoteResult.d)).s,200)
 const original=await convert(r.id);assert.equal(original.s,201,JSON.stringify(original.j))
 const id=original.d.orderId,path='/api/orders/'+id+'/reorder'
 const cartCount=await db.carts.count(),stocks=async()=>JSON.stringify(await db.products.findMany({orderBy:{id:'asc'},select:{id:true,stockQuantity:true,soldCount:true,inventoryRevision:true}}))
 const beforeStock=await stocks(),beforeOrders=await db.orders.count()
 const initial=await buyer(path);assert.equal(initial.s,200,JSON.stringify(initial.j));const v=initial.d
 const a=v.lines.find(l=>l.variantId===raw.id),b=v.lines.find(l=>l.variantId===polished.id),p=v.lines.find(l=>l.productId===pack.id)
 check('read-only historical repeat identifies exact variants/pack, negotiated prices are not reused, below-MOQ quantity is never silently raised',
  !v.ready&&v.reviewKey===null&&a.issue==='below_current_moq'&&a.selectedQuantity===2&&a.historical.unitPrice===13&&a.unitPrice===null&&a.current.moq===3&&b.unitPrice===95&&b.priceSource==='variant_override'&&p.historical.bundleSize===25&&p.unitPrice===80&&p.historical.unitPrice===17&&await db.carts.count()===cartCount)
 const cartAdd=(product,quantity,variantId)=>buyer('/api/cart',{productId:product.id,quantity,...(variantId?{variantId}:{})})
 assert([200,201].includes((await cartAdd(cloth,3,raw.id)).s))
 const items=[{orderItemId:a.orderItemId,quantity:3},{orderItemId:p.orderItemId,quantity:2}]
 const preview=async(items)=>(await buyer(path,{action:'preview',items})).d
 const initialReview=await preview(items),priced=initialReview.lines.find(l=>l.variantId===raw.id)
 check('repeat merges only with the exact variant; reprices the entire cart line at its live 6kg tier (not at old receipt or current base)',
  initialReview.ready&&priced.cartQuantity===3&&priced.mergedQuantity===6&&priced.unitPrice===70&&priced.priceSource==='tier'&&priced.previousCartLineTotal===300&&priced.mergedCartLineTotal===420&&priced.cartGoodsDelta===120)
 const excess=await preview([{orderItemId:a.orderItemId,quantity:12}]);check('merged live maximum is applied before adding',!excess.ready&&excess.lines[0].issue==='above_current_maximum')
 const overStock=await preview([{orderItemId:p.orderItemId,quantity:100}]);check('unavailable stock cannot become a repeat selection',!overStock.ready&&overStock.lines[0].issue==='insufficient_current_stock')
 const add=(review,operationKey,selection=items,origin=base.origin)=>buyer(path,{action:'add',items:selection,reviewKey:review.reviewKey,operationKey},'POST',origin)
 assert([200,201].includes((await cartAdd(pack,1)).s))
 const stale=await add(initialReview,randomUUID())
 check('changed cart invalidates review without partial cart addition',stale.s===409&&(await db.cartItems.findFirstOrThrow({where:{productId:cloth.id,variantId:raw.id}})).quantity===3&&await db.cartReorderReceipts.count()===0)
 const review=await preview(items),op=randomUUID(),copies=await Promise.all([add(review,op),add(review,op,items,secondary.origin)])
 assert(copies.some(c=>c.s===201),JSON.stringify(copies))
 check('racing identical add-to-cart confirmations replay one receipt, one set of quantities, and no order, stock or payment writes',
  statuses(...copies)==='200,201'&&copies.find(c=>c.s===200).j.replayed===true&&copies[0].d.cartId===copies[1].d.cartId&&await db.cartReorderReceipts.count()===1&&
  (await db.cartItems.findFirstOrThrow({where:{productId:cloth.id,variantId:raw.id}})).quantity===6&&(await db.cartItems.findFirstOrThrow({where:{productId:pack.id}})).quantity===3&&await stocks()===beforeStock&&await db.orders.count()===beforeOrders&&await db.payments.count()===0)
 check('a different operation on a stale review or reusing a key with unrelated selection cannot double-add',
  (await add(review,randomUUID())).s===409&&(await add(review,op,[items[0]])).s===409)
 // A genuine catalog edit must force a new review, not smuggle different
 // packaging into a repeat. The prior successful receipt remains replayable.
 const preChange=await preview([{orderItemId:p.orderItemId,quantity:1}])
 const beforeChangeStock=(await db.products.findUniqueOrThrow({where:{id:pack.id}})).stockQuantity
 const onlyPrice=await seller('/api/supplier/products/'+pack.id,{name:pack.name,sku:pack.sku,description:'Updated local price only',categoryId:category.d.id,unit:'pcs',bundleSize:25,moq:1,basePrice:83,stockQuantity:beforeChangeStock,priceTiers:[],images:[],videos:[],variants:[]},'PATCH')
 assert.equal(onlyPrice.s,200,JSON.stringify(onlyPrice.j))
 const priceUpdate=await preview([{orderItemId:p.orderItemId,quantity:1}])
 check('changed live unit price alone requires a new review even when identity, pack, stock and selected quantities still match',priceUpdate.ready&&priceUpdate.lines[0].unitPrice===83&&priceUpdate.lines[0].current.availableStock===preChange.lines[0].current.availableStock&&(await add(preChange,randomUUID(),[{orderItemId:p.orderItemId,quantity:1}])).s===409)
 const livePack=await db.products.findUniqueOrThrow({where:{id:pack.id}})
 const body={name:pack.name+' updated label',sku:livePack.sku,description:'Updated local catalog listing',
  categoryId:category.d.id,unit:'pcs',bundleSize:25,moq:1,basePrice:110,stockQuantity:livePack.stockQuantity,priceTiers:[],images:[],videos:[],variants:[],
  expectedInventoryRevision:livePack.inventoryRevision,expectedUpdatedAt:livePack.updatedAt.toISOString()}
 const rejectedPack=await seller('/api/supplier/products/'+pack.id,{...body,bundleSize:50},'PATCH')
 assert.equal(rejectedPack.s,409,JSON.stringify(rejectedPack.j));assert.equal(rejectedPack.j.code,'PRODUCT_PACK_IN_USE')
 const changed=await seller('/api/supplier/products/'+pack.id,body,'PATCH');assert.equal(changed.s,200,JSON.stringify(changed.j))
 // Explicit disposable legacy representation: the old editor accepted a
 // 50-pack and a new absolute count. Do not re-enable this mutation publicly.
 await db.products.update({where:{id:pack.id},data:{bundleSize:50,stockQuantity:40,inventoryRevision:{increment:1}}})
 const repriced=await preview([{orderItemId:p.orderItemId,quantity:1}])
 check('current referenced repack is refused; an older renamed/repacked row is shown as changed, not silently reordered or submitted under stale terms',changed.d.basePrice===110&&!repriced.ready&&repriced.lines[0].issue==='purchase_pack_changed'&&repriced.lines[0].historical.bundleSize===25&&repriced.lines[0].current.bundleSize===50&&(await add(preChange,randomUUID(),[{orderItemId:p.orderItemId,quantity:1}])).s===409&&(await add(review,op)).s===200)
 const justB=await preview([{orderItemId:b.orderItemId,quantity:3}]);check('buyer may explicitly select still-valid exact lines, without substituting or auto-skipping selected unavailable goods',justB.ready&&justB.lines.length===1&&justB.lines[0].unitPrice===95)
 const plain=await buyer('/api/orders/create-direct',{productId:pack.id,quantity:1,shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true});assert.equal(plain.s,201)
 const normalPath='/api/orders/'+plain.d.orderId+'/reorder',normal=(await buyer(normalPath)).d
 check('a real ordinary order also repeats at live terms',normal.ready&&normal.lines[0].historical.unitPrice===110&&normal.lines[0].current.bundleSize===50)
 // Disposable migration representation of a pre-snapshot legacy purchase.
 await db.orders.update({where:{id:plain.d.orderId},data:{financialSnapshot:null}})
 const old=(await buyer(normalPath)).d
 check('missing legacy historical pack basis is explicit and cannot fabricate a safe repeat',!old.ready&&old.lines[0].issue==='original_pack_not_verified'&&old.lines[0].historical===null)
 const otherProduct=await listing(other,'repeat-independent-supplier',[],{unit:'box',moq:1,basePrice:41})
 const standard=await buyer('/api/orders',{items:[{productId:pack.id,quantity:2},{productId:otherProduct.id,quantity:3}],shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true})
 assert.equal(standard.s,201,JSON.stringify(standard.j))
 const multi=(await buyer('/api/orders/'+standard.d.orderId+'/reorder')).d
 check('real ordinary multi-supplier order history retains each exact supplier and line at its current price',multi.ready&&new Set(multi.lines.map(l=>l.current.supplierId)).size===2&&multi.lines.find(l=>l.productId===otherProduct.id).unitPrice===41&&multi.lines.find(l=>l.productId===pack.id).unitPrice===110)
 console.log('TALLY',checks.length,'passed')
}catch(error){console.error('REORDER CART REGRESSION STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
