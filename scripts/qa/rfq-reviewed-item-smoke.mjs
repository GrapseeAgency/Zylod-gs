// Verify actual reviewed catalog scope for an RFQ; disposable, no supplier quote or payment.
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
const admin=session(),seller=session(),buyer=session(),guest=session()
async function register(role,ss,suffix){const email=role+'-'+suffix+'-'+tag+'@example.invalid';const r=await ss('/api/auth/register',{email,password:pw,authProvider:'email',userType:role,fullName:'Disposable '+suffix,businessName:'Disposable QA',...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})});assert.equal(r.s,201,JSON.stringify(r.j));assert.equal((await ss('/api/auth/login',{email,password:pw})).s,200)}
const getProduct=async id=>(await guest(`/api/products/${id}`)).d
try{
 for(const [r,ss,label] of [['admin',admin,'admin'],['supplier',seller,'seller'],['buyer',buyer,'buyer']])await register(r,ss,label)
 const category=await admin('/api/admin/categories',{name:'RFQ SKU fixture '+tag,isActive:true});assert.equal(category.s,201)
 async function listing(ss,label,variants,extra={}){const r=await ss('/api/supplier/products',{name:'QA '+label+' '+tag,description:'Local synthetic catalog SKU',sku:'QA-'+label+'-'+tag,categoryId:category.d.id,unit:'box',moq:5,basePrice:100,stockQuantity:variants.length?variants.reduce((n,v)=>n+v.stockQuantity,0):20,priceTiers:[],images:[],videos:[],variants,...extra});assert.equal(r.s,201,JSON.stringify(r.j));const ap=await admin('/api/admin/products',{productId:r.d.id,action:'approve',reason:'Local QA'},'PATCH');assert.equal(ap.s,200,JSON.stringify(ap.j));return getProduct(r.d.id)}


 const p=await listing(seller,'RFQ reviewed',[{variantName:'Finish',variantValue:'Polished',sku:'ORIGINAL-P',stockQuantity:20}],{unit:'kg',bundleSize:2.5})
 const q=await listing(seller,'second listed',[],{unit:'kg'})
 const row=await db.products.findUniqueOrThrow({where:{id:p.id},include:{variants:true}}),v=row.variants[0],second=await db.products.findUniqueOrThrow({where:{id:q.id}})
 const first={productId:p.id,productName:row.name,productSku:row.sku,supplierId:row.supplierId,variantId:v.id,variantName:v.variantName,variantValue:v.variantValue,variantSku:v.sku,baseUnit:'kg',unit:'bundle',bundleSize:2.5,selection:'variant'}
 const other={productId:q.id,productName:second.name,productSku:second.sku,supplierId:second.supplierId,variantId:null,variantName:null,variantValue:null,variantSku:null,baseUnit:'kg',unit:'kg',bundleSize:null,selection:'listing'}
 const simple={title:'One reviewed finish',description:'Disposable procurement test',productId:p.id,variantId:v.id,unit:'bundle',quantity:2.25}
 const basket={title:'A reviewed basket',description:'Two precise orderable offerings',basketLines:[{productId:p.id,variantId:v.id,quantity:2,unit:'bundle'},{productId:q.id,quantity:3,unit:'kg'}]}
 const checked={...basket,basketLines:basket.basketLines.map((x,i)=>({...x,expectedItem:i===0?first:other}))}
 const req=(data,key='rfq-guard-'+tag)=>buyer('/api/rfq',data,'POST',{'Idempotency-Key':key})
 const pack=n=>db.products.update({where:{id:p.id},data:{bundleSize:n}})
 const count=()=>db.rfqRequests.count()
 if(process.env.QA_RFQ_REVIEW_BASELINE==='1'){
  await pack(25)
  const a=await req(simple,'simple-'+tag),b=await req(basket,'basket-'+tag)
  check('previous single and catalog basket requests both record a different pack without any change of submitted product or variant ID',a.s===201&&JSON.parse(a.d.requestedSkuSnapshot).bundleSize===25&&b.s===201&&b.d.items.some(i=>i.requestedSku?.bundleSize===25))
 }else if(process.env.QA_RFQ_REVIEW_RECOVERY==='1'){
  const a=await req({...basket,recoverOnly:true})
  check('recovery-only cannot publish a catalog request when no such historical receipt exists',a.s===409&&a.j.code==='rfq_filing_not_found'&&await count()===0)
  const accepted=await req(basket),snap=accepted.d.items.map(i=>i.requestedSku)
  await pack(5)
  const again=await req({...basket,recoverOnly:true}),wrong=await req({...basket,title:'Different',recoverOnly:true})
  check('legacy keyed body recovers the original catalog basket after a repack; a different original request conflicts',accepted.s===201&&again.s===200&&again.j.replayed&&JSON.stringify(again.d.items.map(i=>i.requestedSku))===JSON.stringify(snap)&&wrong.s===409&&wrong.j.code==='rfq_filing_changed'&&await count()===1)
  const sourcing={title:'Competitive sourcing',description:'Two freeform requirements',sourcingLines:[{productName:'Textile',specifications:'Raw',unit:'kg',quantity:1},{productName:'Tools',specifications:'Two handles',unit:'pcs',quantity:3}]}
  const lookup=await req({...sourcing,recoverOnly:true},'sourcing-'+tag),created=await req(sourcing,'sourcing-'+tag),replay=await req({...sourcing,recoverOnly:true},'sourcing-'+tag)
  check('strict freeform sourcing-basket recovery never first-writes but can recover the actual filing',lookup.s===409&&lookup.j.code==='rfq_filing_not_found'&&created.s===201&&replay.s===200&&replay.j.filingReceipt.id===created.d.id)
  const noKey=await buyer('/api/rfq',{...simple,recoverOnly:true}),freeform=await req({...simple,productId:null,variantId:null,expectedItem:first},'freeform-'+tag)
  check('recovery without a key and attaching catalog terms to a freeform inquiry are explicit errors',noKey.s===400&&freeform.s===400&&await count()===2)
 }else{
  await pack(25)
  const a=await req({...simple,expectedItem:first}),b=await req(checked,'basket-'+tag)
  check('same IDs after repack fail both reviewed filing modes, creating neither parent, item nor receipt',a.s===409&&a.j.code==='rfq_item_changed'&&b.s===409&&b.j.code==='rfq_item_changed'&&await count()===0&&await db.rfqItems.count()===0&&await db.rfqFilingReceipts.count()===0)
  await pack(2.5)
  const stale=await req({...simple,expectedItem:{...first,variantSku:'Old label'}})
  const excess=await req(JSON.stringify(checked).replace('"bundleSize":2.5','"bundleSize":2.50000000000000001'),'basket-'+tag)
  check('stale variant SKU and hidden excess raw pack digits never pass as a reviewed catalog identity',stale.s===409&&stale.j.code==='rfq_item_changed'&&excess.s===400&&await count()===0)
  const single=await req({...simple,expectedItem:first}),multi=await req(checked,'basket-'+tag)
  check('same-basis filing records the original option, SKU, fractional pack and independent per-line quantities',single.s===201&&JSON.parse(single.d.requestedSkuSnapshot).variantSku==='ORIGINAL-P'&&multi.s===201&&multi.d.items.some(i=>i.requestedSku?.variantSku==='ORIGINAL-P'&&i.requestedSku.bundleSize===2.5&&i.quantity===2)&&multi.d.items.some(i=>i.requestedSku?.productId===q.id&&i.quantity===3))
  await db.productVariants.update({where:{id:v.id},data:{variantValue:'Later label'}})
  const recovered=await req({...simple,expectedItem:first,recoverOnly:true})
  check('guarded original receipt is recovered before live comparison; supplier quote, order and inventory were not mutated',recovered.s===200&&recovered.d.id===single.d.id&&JSON.parse(recovered.d.requestedSkuSnapshot).variantValue==='Polished'&&await db.rfqQuotes.count()===0&&await db.orders.count()===0&&await db.payments.count()===0&&(await db.products.findUniqueOrThrow({where:{id:p.id}})).stockQuantity===20)
 }
 console.log('Reviewed RFQ filing checks',checks.length,'passed')
}catch(e){console.error(e);process.exitCode=1}finally{await db.$disconnect()}
