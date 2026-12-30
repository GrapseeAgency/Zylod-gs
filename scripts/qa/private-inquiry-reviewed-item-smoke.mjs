// Review-to-filing identity for private product inquiries. Synthetic loopback fixture only.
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


 const listed=await listing(seller,'buyer-selected finish',[{variantName:'Finish',variantValue:'Polished',sku:'F-P',stockQuantity:10},{variantName:'Finish',variantValue:'Raw',sku:'F-R',stockQuantity:10}],{unit:'kg',bundleSize:2.5})
 const productId=listed.id,product=await db.products.findUniqueOrThrow({where:{id:productId},include:{variants:true}})
 const selected=product.variants.find(v=>v.variantValue==='Polished')
 const expectedItem={productId,productName:product.name,productSku:product.sku,supplierId:product.supplierId,variantId:selected.id,variantName:selected.variantName,variantValue:selected.variantValue,variantSku:selected.sku,baseUnit:'kg',unit:'bundle',bundleSize:2.5,selection:'variant'}
 const legacy={productId,queryType:'pre_order',subject:'Polished finish availability',message:'Please confirm the packaging for the reviewed finish.'}
 const keyed=(body,key,method='POST')=>buyer('/api/queries',body,method,{'Idempotency-Key':key})
 const key='review-inquiry-'+tag
 const query=body=>keyed(body,key)
 const body={...legacy,variantId:selected.id,expectedItem}
 const state=()=>Promise.all([db.sellerCustomerQueries.count(),db.notifications.count(),db.auditLogs.count({where:{action:'buyer_query_created'}})])
 const get=async id=>(await buyer('/api/queries?queryId='+id)).d.queries[0]
 if(process.env.QA_INQUIRY_VARIANT_BASELINE==='1'){
  await db.products.update({where:{id:productId},data:{bundleSize:25}})
  const old=await query(legacy);assert.equal(old.s,201,JSON.stringify(old.j))
  const saved=await get(old.d.id)
  check('prior caller could only send listing-level question after a repack, historical filed SKU lacked its selected option and recorded the new pack',saved.filedProduct.bundleSize===25&&saved.filedProduct.variantId===null)
 }else if(process.env.QA_INQUIRY_LISTING==='1'){
  const fields={...expectedItem,selection:'listing_with_options'};for(const k of ['variantId','variantName','variantValue','variantSku'])delete fields[k]
  const plain={...legacy,expectedItem:fields},before=await state()
  const raw=await query(JSON.stringify(plain).replace('"bundleSize":2.5','"bundleSize":2.50000000000000001'))
  const hidden=await query({...plain,expectedItem:{...fields,selection:'listing'}})
  check('raw hidden pack digits and a hidden option rail cannot silently produce a different recorded inquiry',raw.s===400&&hidden.s===409&&hidden.j.code==='inquiry_item_changed'&&JSON.stringify(before)===JSON.stringify(await state()))
  const filed=await query(plain);assert.equal(filed.s,201,JSON.stringify(filed.j))
  const picked=await get(filed.d.id)
  check('a listing with options is explicitly unselected and omitting nullable option fields selects no SKU',picked.filedSelection==='listing_with_options'&&picked.filedProduct.variantId===null&&picked.filedProduct.variantSku===null)
  const rawSnapshot=(await db.sellerCustomerQueries.findUniqueOrThrow({where:{id:filed.d.id}})).requestSnapshot
  const prior=JSON.parse(rawSnapshot);delete prior.selection;const old=JSON.stringify(prior)
  await db.sellerCustomerQueries.update({where:{id:filed.d.id},data:{requestSnapshot:old}})
  const historic=await get(filed.d.id)
  check('a pre-selection historical filing never borrows current option availability or rewrites its original receipt',historic.filedSelection===null&&historic.filedProduct.bundleSize===2.5&&(await db.sellerCustomerQueries.findUniqueOrThrow({where:{id:filed.d.id}})).requestSnapshot===old)
 }else if(process.env.QA_INQUIRY_RECOVERY==='1'){
  const no=await keyed({...legacy,recoverOnly:true},key);check('legacy uncertain attempt without receipt cannot create or notify',no.s===409&&no.j.code==='inquiry_receipt_not_found'&&await db.sellerCustomerQueries.count()===0)
  const actual=await keyed(legacy,key);assert.equal(actual.s,201,JSON.stringify(actual.j))
  await db.products.update({where:{id:productId},data:{isActive:false}})
  const replay=await keyed({...legacy,recoverOnly:true},key)
  check('legacy exact receipt recovers after withdrawal without attaching a new option or rewriting historic filing',replay.s===200&&replay.d.id===actual.d.id&&(await get(actual.d.id)).filedProduct.variantId===null)
  const store=await keyed({supplierId:product.supplierId,queryType:'pre_order',subject:'Warehouse hours',message:'What opening hours do you offer?'},'store-only-'+tag)
  check('store-only questions remain independent of products',store.s===201&&(await get(store.d.id)).productEvidence==='store_only')
 }else{
  await db.products.update({where:{id:productId},data:{bundleSize:20}})
  let before=await state()
  const changed=await query(body)
  check('repack rejects before filing, notifying or recording seller inbox activity',changed.s===409&&changed.j.code==='inquiry_item_changed'&&JSON.stringify(await state())===JSON.stringify(before))
  await db.products.update({where:{id:productId},data:{bundleSize:2.5}})
  const created=await query(body);assert.equal(created.s,201,JSON.stringify(created.j))
  const accepted=await get(created.d.id)
  const sellerRow=(await seller('/api/supplier/queries/'+created.d.id)).d
  check('buyer and seller see exact selected SKU and original fractional bundle',accepted.filedProduct.variantSku==='F-P'&&accepted.filedProduct.bundleSize===2.5&&accepted.filedSelection==='variant'&&JSON.stringify(sellerRow.filedProduct)===JSON.stringify(accepted.filedProduct)&&sellerRow.filedSelection==='variant')
  const original=(await db.sellerCustomerQueries.findUniqueOrThrow({where:{id:created.d.id}})).requestSnapshot
  await db.productVariants.update({where:{id:selected.id},data:{variantValue:'Relabelled'}})
  const retry=await query(body)
  const conflict=await query({...body,expectedItem:{...expectedItem,variantValue:'Relabelled'}})
  check('identical keyed filing returns original evidence after relabel; a changed frozen body does not replace it',retry.s===200&&retry.d.id===created.d.id&&conflict.s===409&&original===(await db.sellerCustomerQueries.findUniqueOrThrow({where:{id:created.d.id}})).requestSnapshot&&(await get(created.d.id)).filedProduct.variantValue==='Polished')
 }
 console.log('Private inquiry filing selection checks',checks.length,'passed')
}catch(error){console.error(error);process.exitCode=1}finally{await db.$disconnect()}
