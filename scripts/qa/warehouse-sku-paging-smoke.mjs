// Warehouse reconciliation reads for exact sellable SKUs.; isolated DB, no providers.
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
const admin=session(),seller=session(),buyer=session()
async function register(role,ss,label){const email=role+'-'+label+'-'+tag+'@example.invalid';const r=await ss('/api/auth/register',{email,password:pw,authProvider:'email',userType:role,fullName:'Disposable '+label,businessName:'Disposable QA',...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})});assert.equal(r.s,201,JSON.stringify(r.j));assert.equal((await ss('/api/auth/login',{email,password:pw})).s,200);return email}
async function waitFor(predicate){for(let i=0;i<120;i++){const r=await predicate();if(r)return r;await new Promise(resolve=>setTimeout(resolve,100))}return null}
try{
 await register('admin',admin,'admin'); await register('supplier',seller,'seller'); const email=await register('buyer',buyer,'buyer')
 const u=await db.users.findUniqueOrThrow({where:{email}})
 const cat=await admin('/api/admin/categories',{name:'QA watch '+tag,isActive:true}); assert.equal(cat.s,201)
 const data={name:'Fixture '+tag,sku:'P-'+tag,description:'Synthetic watch fixture',categoryId:cat.d.id,unit:'pcs',bundleSize:1,moq:1,basePrice:120,stockQuantity:4.25,priceTiers:[],images:[],videos:[],variants:[]}
 const variants=Array.from({length:33},(_,i)=>({variantName:'Finish',variantValue:'Grade '+i,sku:'W'+String(i).padStart(2,'0')+'-'+tag,stockQuantity:1.25}))
 const pp=await seller('/api/supplier/products',{...data,name:'Coated rolls '+tag,variants,stockQuantity:41.25});assert.equal(pp.s,201,JSON.stringify(pp.j))
 const standard=await seller('/api/supplier/products',{...data,name:'Plain cartons '+tag,sku:'BASE-'+tag,variants:[],stockQuantity:5});assert.equal(standard.s,201)
 const read=async(q='',limit=15,after='')=>seller('/api/supplier/warehouse-stock?'+new URLSearchParams({q,limit:String(limit),...(after?{after}:{})}))
 const exact=await read(variants[26].sku,5),all=await read('',5);assert.equal(exact.s,200);assert.equal(all.s,200)
 if(process.env.QA_SKU_PAGE_BASELINE==='1'){
  check('old exact-option search emits unrelated siblings and a page larger than its requested SKU limit',exact.d.items.length===33&&exact.d.items.some(x=>x.sku!==variants[26].sku)&&all.d.items.length===34&&!all.d.nextCursor)
 }else{
  check('exact option search displays only the requested sellable SKU',exact.d.items.length===1&&exact.d.items[0].sku===variants[26].sku&&exact.d.items[0].aggregateQuantity===1.25&&exact.d.items[0].productAggregateQuantity===41.25&&!exact.d.nextCursor)
  let rows=[...all.d.items],next=all.d.nextCursor,visits=1
  while(next&&visits<12){const n=await read('',5,next);assert.equal(n.s,200,JSON.stringify(n.j));assert(n.d.items.length<=5);rows.push(...n.d.items);next=n.d.nextCursor;visits++}
  check('exactly 5 rows per full SKU page, all 34 identities once through split product and base SKU',all.d.items.length===5&&visits===7&&new Set(rows.map(x=>x.variantId??x.productId)).size===34&&rows.length===34&&!next)
  const named=await read('Coated rolls',50),literal=await read('%',50)
  check('product search includes all matching options but literal punctuation is not a wildcard',named.d.items.length===33&&literal.d.items.length===0)
  const mismatch=await read('different',5,all.d.nextCursor)
  check('a cursor from a different SKU query is rejected rather than skipping goods',mismatch.s===400)
  const legacy=await read('',50,pp.d.id)
  check('prior product-only cursor continues after the entire product',legacy.s===200&&legacy.d.items.every(x=>x.productId>pp.d.id))
  await db.products.update({where:{id:pp.d.id},data:{stockQuantity:40}})
  const inconsistent=await read(variants[26].sku,5)
  check('a narrow variant search does not hide a mismatch between all variants and parent quantity',inconsistent.d.items.length===1&&inconsistent.d.items[0].status==='aggregate_mismatch')
  await db.products.update({where:{id:pp.d.id},data:{stockQuantity:41.25}})
  check('viewing inventory search does not reserve or declare any stock',all.d.locationReservationsEnabled===false&&await db.warehouseSkuStocks.count({where:{productId:{in:[pp.d.id,standard.d.id]}}})===0)
 }
 console.log('Warehouse SKU paging checks',checks.length,'passed')
}catch(e){console.error(e);process.exitCode=1}finally{await db.$disconnect()}
