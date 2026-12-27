// Cancellation restores sellable product/variant quantities on their original purchase grid; disposable unpaid orders only.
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
const admin=session(),seller=session(),secondSeller=session(),buyer=session(),guest=session()
async function register(role,ss,suffix){const email=role+'-'+suffix+'-'+tag+'@example.invalid';const r=await ss('/api/auth/register',{email,password:pw,authProvider:'email',userType:role,fullName:'Disposable '+suffix,businessName:'Disposable QA',...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})});assert.equal(r.s,201,JSON.stringify(r.j));assert.equal((await ss('/api/auth/login',{email,password:pw})).s,200)}
const quote=(ss,id,body)=>ss(`/api/supplier/rfqs/${id}/quote`,body)
const accept=(id,q,revision=q.revision)=>buyer(`/api/rfq/${id}/quotes/${q.id}`,{action:'accept',expectedRevision:revision},'PATCH')
const createRfq=async body=>{const r=await buyer('/api/rfq',{title:'RFQ '+randomUUID(),description:'Disposable wholesale fixture',...body});assert.equal(r.s,201,JSON.stringify(r.j));return r.d}
const getProduct=async id=>(await guest(`/api/products/${id}`)).d
try{
 for(const [r,ss,label] of [['admin',admin,'admin'],['supplier',seller,'seller'],['supplier',secondSeller,'other'],['buyer',buyer,'buyer']])await register(r,ss,label)
 const category=await admin('/api/admin/categories',{name:'RFQ SKU fixture '+tag,isActive:true});assert.equal(category.s,201)
 const address=await buyer('/api/addresses',{label:'Local warehouse',addressLine1:'Disposable QA only',city:'Dhaka',district:'Dhaka',postalCode:'1200',country:'Bangladesh'});assert.equal(address.s,201)
 const convert=id=>buyer(`/api/rfq/${id}/convert-order`,{shippingAddressId:address.d.id,shippingAgreedSeparately:true})
 async function listing(ss,label,variants,extra={}){const r=await ss('/api/supplier/products',{name:'QA '+label+' '+tag,description:'Local synthetic catalog SKU',sku:'QA-'+label+'-'+tag,categoryId:category.d.id,unit:'box',moq:5,basePrice:100,stockQuantity:variants.length?variants.reduce((n,v)=>n+v.stockQuantity,0):20,priceTiers:[],images:[],videos:[],variants,...extra});assert.equal(r.s,201,JSON.stringify(r.j));const ap=await admin('/api/admin/products',{productId:r.d.id,action:'approve',reason:'Local QA'},'PATCH');assert.equal(ap.s,200,JSON.stringify(ap.j));return getProduct(r.d.id)}
 const product=await listing(seller,'cancel precision',[{variantName:'Grade',variantValue:'A',stockQuantity:0.8}],{unit:'kg',moq:0.1,stockQuantity:0.8})
 const variant=product.variants[0]
 const reserve=async(p,quantity,v)=>{
  const request=await createRfq({productId:p.id,quantity,unit:'kg',...(v?{variantId:v.id}:{})})
  const q=await quote(seller,request.id,{offeredProductId:p.id,...(v?{offeredVariantId:v.id}:{}),pricePerUnit:75})
  assert.equal(q.s,201,JSON.stringify(q.j));assert.equal((await accept(request.id,q.d)).s,200)
  const ord=await convert(request.id);assert.equal(ord.s,201,JSON.stringify(ord.j));return ord.d
 }
 const cancel=(id)=>buyer('/api/orders/'+id+'/cancel',{})
 const direct=(p,quantity,v)=>buyer('/api/orders/create-direct',{productId:p.id,quantity,...(v?{variantId:v.id}:{}),shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true})
 const normal=(items)=>buyer('/api/orders',{items,shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true})
 const raw=async(table,id,amount)=>table==='products'?
  (await db.$queryRaw`SELECT printf('%!.18g',stockQuantity) AS display, stockQuantity = ${amount} AS ok FROM products WHERE id=${id}`)[0]:
  (await db.$queryRaw`SELECT printf('%!.18g',stockQuantity) AS display, stockQuantity = ${amount} AS ok FROM productVariants WHERE id=${id}`)[0]
 const ord=await reserve(product,0.1,variant),old=await db.products.findUniqueOrThrow({where:{id:product.id}})
 const restored=await cancel(ord.orderId);assert.equal(restored.s,200,JSON.stringify(restored.j))
 const parent=await raw('products',product.id,0.8),child=await raw('variant',variant.id,0.8)
 const restoredRow=await db.products.findUniqueOrThrow({where:{id:product.id}})
 check('RFQ cancellation restores both parent and variant to the exact original 0.80kg sale grid and reverses sold quantity once',Number(parent.ok)===1&&Number(child.ok)===1&&restoredRow.soldCount===0&&restoredRow.inventoryRevision===old.inventoryRevision+1)
 check('duplicate unpaid cancellation cannot credit the same stock twice',(await cancel(ord.orderId)).s===409&&Number((await raw('products',product.id,0.8)).ok)===1)
 const full=await direct(product,0.8,variant)
 check('an ordinary direct checkout can purchase the complete reinstated lot; no amount is stranded below its displayed stock',full.s===201&&Number((await raw('products',product.id,0)).ok)===1&&Number((await raw('variant',variant.id,0)).ok)===1)
 const roundtrip=await cancel(full.d.orderId)
 check('ordinary direct cancellation is also lossless on the parent and variant',roundtrip.s===200&&Number((await raw('products',product.id,0.8)).ok)===1&&Number((await raw('variant',variant.id,0.8)).ok)===1)
 const both=await listing(seller,'cancel two finishes',[{variantName:'Finish',variantValue:'Left',stockQuantity:0.4},{variantName:'Finish',variantValue:'Right',stockQuantity:0.4}],{unit:'kg',moq:0.1}),[left,right]=both.variants
 const cart=await normal([{productId:both.id,variantId:left.id,quantity:0.1},{productId:both.id,variantId:right.id,quantity:0.2}]);assert.equal(cart.s,201,JSON.stringify(cart.j))
 const state=await db.products.findUniqueOrThrow({where:{id:both.id}}),again=await cancel(cart.d.orderId),finish=await db.products.findUniqueOrThrow({where:{id:both.id}})
 check('multi-variant standard order cancellation restores parent aggregate and each exact option, with normal inventory revisions intact',again.s===200&&Number((await raw('products',both.id,0.8)).ok)===1&&Number((await raw('variant',left.id,0.4)).ok)===1&&Number((await raw('variant',right.id,0.4)).ok)===1&&finish.soldCount===0&&finish.inventoryRevision===state.inventoryRevision+2)
 const pending=await reserve(both,0.1,left)
 await db.productVariants.update({where:{id:left.id},data:{stockQuantity:0.299}})
 const snapshot=async()=>JSON.stringify({
  order:await db.orders.findUniqueOrThrow({where:{id:pending.orderId},select:{totalAmount:true,paymentStatus:true}}),
  instructions:await db.payments.findMany({select:{id:true,orderId:true,status:true,amount:true},orderBy:{id:'asc'}}),
  events:await db.auditLogs.count({where:{action:'order_cancelled'}}),
 })
 const snapshotBefore=await snapshot()
 const before=await db.products.findUniqueOrThrow({where:{id:both.id}}),ambiguous=await cancel(pending.orderId),after=await db.products.findUniqueOrThrow({where:{id:both.id}})
 check('an off-grid historical stock count cannot be rounded up into a restock; cancellation and all inventory effects roll back together',ambiguous.s===409&&before.stockQuantity===after.stockQuantity&&before.soldCount===after.soldCount&&before.inventoryRevision===after.inventoryRevision&&(await db.subOrders.findFirstOrThrow({where:{orderId:pending.orderId}})).status==='pending'&&await snapshot()===snapshotBefore&&Number((await raw('variant',left.id,0.299)).ok)===1)
 const pa=await listing(seller,'partial first',[],{unit:'kg',moq:0.1,stockQuantity:0.3})
 const pb=await listing(secondSeller,'partial second',[],{unit:'kg',moq:0.1,stockQuantity:0.3})
 const multi=await normal([{productId:pa.id,quantity:0.1},{productId:pb.id,quantity:0.2}]);assert.equal(multi.s,201,JSON.stringify(multi.j))
 const shipments=await db.subOrders.findMany({where:{orderId:multi.d.orderId},include:{items:{select:{productId:true}}}})
 const chosen=shipments.find(x=>x.items.some(i=>i.productId===pa.id)),remaining=shipments.find(x=>x.id!==chosen.id)
 const beforePartial=await db.products.findUniqueOrThrow({where:{id:pb.id}})
 const partial=await buyer('/api/orders/'+multi.d.orderId+'/cancel',{subOrderIds:[chosen.id]})
 const untouched=await db.products.findUniqueOrThrow({where:{id:pb.id}}),open=await db.orders.findUniqueOrThrow({where:{id:multi.d.orderId},include:{subOrders:true}})
 check('a scoped cancellation restores only the selected supplier lot, leaving other inventory and existing unpaid shipment charges unchanged',partial.s===200&&Number((await raw('products',pa.id,0.3)).ok)===1&&untouched.stockQuantity===beforePartial.stockQuantity&&untouched.inventoryRevision===beforePartial.inventoryRevision&&untouched.soldCount===0.2&&open.totalAmount===remaining.subtotal+(remaining.shippingCost??0)&&open.paymentStatus==='unpaid'&&open.subOrders.find(x=>x.id===chosen.id)?.status==='cancelled'&&open.subOrders.find(x=>x.id===remaining.id)?.status==='pending')
 console.log('TALLY',checks.length,'passed')
}catch(error){console.error('CANCEL STOCK GRID REGRESSION STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
