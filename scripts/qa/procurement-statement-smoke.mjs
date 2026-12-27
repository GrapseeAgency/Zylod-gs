// Confirmed order-time procurement reference on existing statement detail, never payment or tax evidence.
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
 for(const [r,ss,label] of [['admin',admin,'admin'],['supplier',seller,'seller'],['buyer',buyer,'buyer']])await register(r,ss,label)
 const category=await admin('/api/admin/categories',{name:'RFQ SKU fixture '+tag,isActive:true});assert.equal(category.s,201)
 const address=await buyer('/api/addresses',{label:'Local warehouse',addressLine1:'Disposable QA only',city:'Dhaka',district:'Dhaka',postalCode:'1200',country:'Bangladesh'});assert.equal(address.s,201)
 const convert=id=>buyer(`/api/rfq/${id}/convert-order`,{shippingAddressId:address.d.id,shippingAgreedSeparately:true})
 async function listing(ss,label,variants,extra={}){const r=await ss('/api/supplier/products',{name:'QA '+label+' '+tag,description:'Local synthetic catalog SKU',sku:'QA-'+label+'-'+tag,categoryId:category.d.id,unit:'box',moq:5,basePrice:100,stockQuantity:variants.length?variants.reduce((n,v)=>n+v.stockQuantity,0):20,priceTiers:[],images:[],videos:[],variants,...extra});assert.equal(r.s,201,JSON.stringify(r.j));const ap=await admin('/api/admin/products',{productId:r.d.id,action:'approve',reason:'Local QA'},'PATCH');assert.equal(ap.s,200,JSON.stringify(ap.j));return getProduct(r.d.id)}
 const cloth=await listing(seller,'statement fabric',[{variantName:'Finish',variantValue:'Raw',sku:'FAB-'+tag,stockQuantity:12}],{unit:'kg',moq:1})
 const boxes=await listing(seller,'statement bundle',[],{unit:'pcs',bundleSize:20,moq:1})
 const rfq=await createRfq({basketLines:[{productId:cloth.id,variantId:cloth.variants[0].id,quantity:1.5,unit:'kg'},{productId:boxes.id,quantity:2,unit:'bundle'}]})
 const lines=rfq.items.map(i=>({requestItemId:i.id,pricePerUnit:i.unit==='kg'?12:39}))
 const first=await quote(seller,rfq.id,{lines,message:'Private submitted comment'});assert.equal(first.s,201)
 const last=await quote(seller,rfq.id,{lines:lines.map(x=>({...x,pricePerUnit:x.pricePerUnit+1})),expectedRevision:first.d.revision,message:'Private revised comment',deliveryDays:11});assert.equal(last.s,201)
 assert.equal((await accept(rfq.id,last.d)).s,200)
 const placed=await convert(rfq.id);assert.equal(placed.s,201)
 const orderId=placed.d.orderId,ord=async(ss,id,verb)=>(await ss('/api/orders/'+id+'/'+verb)).d
 const statement=await ord(buyer,orderId,'invoice'),source=(await buyer('/api/orders/'+orderId)).d.procurement
 assert.equal(source.evidence,'verified_at_conversion')
 const reference=statement.procurementReference
 check('confirmed document reference contains only actual RFQ/quote/revision/conversion time and no negotiated notes or line prices',reference.evidence==='verified_at_conversion'&&reference.rfqId===rfq.id&&reference.quoteId===last.d.id&&reference.quoteRevision===2&&reference.convertedAt===source.convertedAt&&Object.keys(reference).sort().join(',')==='convertedAt,evidence,quoteId,quoteRevision,rfqId'&&!JSON.stringify(statement).includes('Private revised comment'))
 const buyerReceipt=await ord(buyer,orderId,'receipt'),winner=await ord(seller,orderId,'invoice'),winnerReceipt=await ord(seller,orderId,'receipt'),multiple=await ord(buyer,orderId,'invoices')
 check('receipt/statement/current invoice and fulfilling supplier state the same exact historical purchase reference', [buyerReceipt,winner,winnerReceipt,multiple.currentInvoice].every(s=>JSON.stringify(s.procurementReference)===JSON.stringify(reference))&&winner.documentType==='supplier_order_statement'&&statement.documentType==='order_statement')
 check('negotiated products retain order-time units and amounts; a reference is not receipt of payment, shipping promise or tax invoice',statement.total===99.5&&statement.paymentStatus==='unpaid'&&!statement.taxDocumentIssued&&statement.vatRate===null&&statement.items.length===2&&statement.items.some(i=>i.unit==='bundle'&&i.bundleSize===20)&&await db.payments.count()===0)
 const update=await seller('/api/supplier/products/'+boxes.id,{name:'Statement later pack '+tag,description:'New fixture terms',sku:boxes.sku,categoryId:category.d.id,unit:'pcs',bundleSize:50,moq:1,stockQuantity:12,basePrice:900,priceTiers:[],images:[],videos:[],variants:[]},'PATCH');assert.equal(update.s,200)
 const after=await ord(buyer,orderId,'invoice')
 check('later repack and list-price change do not rewrite reference, historical pack or order amount',JSON.stringify(after.procurementReference)===JSON.stringify(reference)&&after.total===statement.total&&after.items.some(i=>i.bundleSize===20))
 const ordinary=await buyer('/api/orders/create-direct',{productId:boxes.id,quantity:1,shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true});assert.equal(ordinary.s,201,JSON.stringify(ordinary.j))
 check('ordinary direct checkout statement has no invented RFQ origin',(await ord(buyer,ordinary.d.orderId,'invoice')).procurementReference===null)
 const events=await db.auditLogs.findMany({where:{action:'rfq_converted_to_order',entityId:rfq.id}});assert.equal(events.length,1)
 // Disposable legacy retention case: reference link persists but original conversion evidence does not.
 await db.auditLogs.delete({where:{id:events[0].id}})
 const legacy=await ord(buyer,orderId,'receipt')
 check('missing historical conversion evidence gives request link only, without an invented revision or timestamp',legacy.procurementReference.evidence==='request_link_only'&&legacy.procurementReference.rfqId===rfq.id&&legacy.procurementReference.quoteId===null&&legacy.procurementReference.quoteRevision===null&&legacy.procurementReference.convertedAt===null&&legacy.total===statement.total)
 console.log('TALLY',checks.length,'passed')
}catch(error){console.error('PROCUREMENT STATEMENT REGRESSION STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
