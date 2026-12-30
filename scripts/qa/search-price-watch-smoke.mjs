// Actual saved search threshold HTTP routes; disposable catalog only.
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
try{
 await register('admin',admin,'admin');await register('supplier',seller,'seller');const email=await register('buyer',buyer,'buyer')
 const user=await db.users.findUniqueOrThrow({where:{email}}),search='/api/search/price-alerts'
 const q='brand-'+tag,category=await admin('/api/admin/categories',{name:'Search watch '+tag,isActive:true});assert.equal(category.s,201)
 const data={name:'Synthetic listing '+tag,description:'Synthetic catalog for price watch',brand:q,unit:'pcs',bundleSize:24,moq:2,basePrice:95.25,stockQuantity:5,sku:'B-'+tag,categoryId:category.d.id,variants:[],priceTiers:[],images:[],videos:[]}
 const product=await seller('/api/supplier/products',data);assert.equal(product.s,201,JSON.stringify(product.j))
 const save=(query,targetPrice)=>buyer(search,{query,targetPrice})
 const list=async id=>{const r=await buyer(search);assert.equal(r.s,200,JSON.stringify(r.j));return r.d.find(a=>a.id===id)}
 const alert=await save(q,'১০০.২৫');assert.equal(alert.s,200,JSON.stringify(alert.j));const id=alert.d.id
 const no=await list(id)
 check('unapproved listing is not counted, no invented best price or met target',no.matchCount===0&&no.currentBestPrice===null&&no.bestListing===null&&no.targetReached===null&&no.targetPrice===100.25)
 assert.equal((await admin('/api/admin/products',{productId:product.d.id,action:'approve',reason:'Disposable'},'PATCH')).s,200)
 const yes=await list(id)
 check('brand-only match contributes to both count and real price with case basis',yes.matchCount===1&&yes.currentBestPrice===95.25&&yes.targetReached===true&&yes.bestListing.id===product.d.id&&yes.bestListing.unit==='bundle'&&yes.bestListing.baseUnit==='pcs'&&yes.bestListing.bundleSize===24&&yes.bestListing.moq===2)
 // Nominal price across non-interchangeable goods is not a comparable wholesale quote.
 const make=async (unit,bundleSize,basePrice,label)=>{
   const temp=await seller('/api/supplier/products',{...data,name:'second '+label+' '+tag,sku:label+'-'+tag,unit,bundleSize,basePrice})
   assert.equal(temp.s,201,JSON.stringify(temp.j))
   assert.equal((await admin('/api/admin/products',{productId:temp.d.id,action:'approve',reason:'Disposable watch test'},'PATCH')).s,200)
   return temp.d.id
 }
 const plain=await make('pcs',null,12,'plain'),plainTwo=await make('pcs',1,10,'one'),bundle=await make('pcs',24,67,'samepack'),weight=await make('kg',null,20,'weight')
 const multi=await list(id)
 check('nominal lowest listing identified without claiming a shared price basis',multi.comparisonScope==='nominal_listing_price'&&multi.basisCoverage==='mixed_or_unknown'&&multi.matchCount===5&&multi.currentBestPrice===10&&multi.bestListing.id===plainTwo&&multi.unknownBasisMatchCount===0)
 const groups=multi.basisGroups
 check('like-for-like groups preserve pack quantities and cheapest actual listing in each',groups.length===3&&groups[0].basis.unit==='pcs'&&groups[0].basis.bundleSize===null&&groups[0].matchCount===2&&groups[0].lowestListingPriceBDT===10&&groups[1].basis.unit==='kg'&&groups[1].bestListing.id===weight&&groups[2].basis.bundleSize===24&&groups[2].matchCount===2&&groups[2].bestListing.id===bundle)
 await db.products.update({where:{id:weight},data:{bundleSize:0.25}})
 const invalidBasis=await list(id);check('legacy unsupported unit remains a nominal catalog match, not a made-up comparable group',invalidBasis.matchCount===5&&invalidBasis.unknownBasisMatchCount===1&&invalidBasis.basisGroups.length===2)
 const same=(await db.searchFilters.findUniqueOrThrow({where:{id}})).filterConfig
 check('grouped evidence is read-only and never rewrites target or purchase preference',JSON.parse(same).targetPrice===100.25&&!('basis' in JSON.parse(same)))
 // Existing next assertions exercise the original single-listing/empty fixture.
 await db.products.updateMany({where:{id:{in:[plain,plainTwo,bundle,weight]}},data:{isApproved:false}})
 const invalid=await buyer(search,'{"query":"invalid-test","targetPrice":1.23000000000000001}')
 check('numeric JSON beyond hundredths never makes a rounded target',invalid.s===400&&await db.searchFilters.count({where:{name:'[ALERT] invalid-test'}})===0)
 const patch=(b)=>buyer(search+'/'+id,b,'PATCH')
 check('bad edit retains exact target', (await patch({targetPrice:-1})).s===400&&(await patch('{"targetPrice":95.25000000000000001}')).s===400&&(await list(id)).targetPrice===100.25)
 check('explicit active false and Bengali price change are stored', (await patch({isActive:false,targetPrice:'৯০.৫০'})).s===200&&(await list(id)).targetPrice===90.5&&(await list(id)).targetReached===false&&(await list(id)).isActive===false)
 check('string false not treated as opt-in', (await patch({isActive:'false'})).s===400&&(await list(id)).isActive===false)
 const edits=await Promise.all([patch({targetPrice:91.25}),patch({isActive:true})]);const updated=await list(id);check('simultaneous independent toggle and target edits are both durable',edits.every(r=>r.s===200)&&updated.targetPrice===91.25&&updated.isActive===true)
 await db.products.update({where:{id:product.d.id},data:{currency:'USD'}})
 const fx=await list(id);check('foreign base price is not compared as BDT',fx.matchCount===0&&fx.currentBestPrice===null&&fx.targetReached===null)
 const old=await db.searchFilters.create({data:{userId:user.id,name:'[ALERT] legacy '+tag,filterConfig:'{"isActive":true}',isDefault:false}})
 const legacy=await list(old.id)
 check('legacy missing target and empty result are both explicitly unknown',legacy.targetPrice===null&&legacy.currentBestPrice===null&&legacy.targetReached===null)
 const other=await db.searchFilters.create({data:{userId:user.id,name:'regular saved search '+tag,filterConfig:'{}',isDefault:false}})
 check('ordinary non-alert saved search not overwritten or deleted', (await buyer(search+'/'+other.id,{isActive:false},'PATCH')).s===404&&(await buyer(search+'/'+other.id,undefined,'DELETE')).s===404&&(await db.searchFilters.findUnique({where:{id:other.id}})).filterConfig==='{}')
 check('real deletion removes watch not original listing',(await buyer(search+'/'+id,undefined,'DELETE')).s===200&&!await list(id)&&!!await db.products.findUnique({where:{id:product.d.id}}))
 console.log('Search price watch tally',checks.length,'passed')
}catch(e){console.error(e);process.exitCode=1}finally{await db.$disconnect()}
