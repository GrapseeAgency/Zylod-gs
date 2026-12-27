// Exact quick-order SKU discovery and canonical cart pricing on a disposable loopback catalog.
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
function session(){let token='';return async(path,body,method=body===undefined?'GET':'POST',origin=base.origin)=>{const r=await fetch(origin+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(95000)});const j=await r.json().catch(()=>({}));if(typeof j.token==='string')token=j.token;return {s:r.status,j,d:j.data??j}}}
const admin=session(),seller=session(),other=session(),buyer=session(),guest=session()
async function register(role,ss,suffix){const email=role+'-'+suffix+'-'+tag+'@example.invalid';const r=await ss('/api/auth/register',{email,password:pw,authProvider:'email',userType:role,fullName:'Disposable '+suffix,businessName:'Disposable QA',...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})});assert.equal(r.s,201,JSON.stringify(r.j));assert.equal((await ss('/api/auth/login',{email,password:pw})).s,200)}
const getProduct=async id=>(await guest(`/api/products/${id}`)).d
try{
 for(const [r,ss,label] of [['admin',admin,'admin'],['supplier',seller,'seller'],['supplier',other,'other'],['buyer',buyer,'buyer']])await register(r,ss,label)
 const category=await admin('/api/admin/categories',{name:'RFQ SKU fixture '+tag,isActive:true});assert.equal(category.s,201)
 async function listing(ss,label,variants,extra={}){const r=await ss('/api/supplier/products',{name:'QA '+label+' '+tag,description:'Local synthetic catalog SKU',sku:'QA-'+label+'-'+tag,categoryId:category.d.id,unit:'box',moq:5,basePrice:100,stockQuantity:variants.length?variants.reduce((n,v)=>n+v.stockQuantity,0):20,priceTiers:[],images:[],videos:[],variants,...extra});assert.equal(r.s,201,JSON.stringify(r.j));const ap=await admin('/api/admin/products',{productId:r.d.id,action:'approve',reason:'Local QA'},'PATCH');assert.equal(ap.s,200,JSON.stringify(ap.j));return getProduct(r.d.id)}
 const parent='CAT-'+tag,red='V-RED-'+tag,blue='V-BLUE-'+tag,shared='ALSO-'+tag
 const product=await listing(seller,'precise lot',[{variantName:'Finish',variantValue:'Red',sku:red,stockQuantity:4},{variantName:'Finish',variantValue:'Blue',sku:blue,stockQuantity:8,priceOverride:93}],{sku:parent,unit:'kg',moq:0.25,maxOrderQty:9,basePrice:105,priceTiers:[{minQty:1,maxQty:2,pricePerUnit:76}]})
 const r=product.variants.find(v=>v.sku===red),b=product.variants.find(v=>v.sku===blue)
 const withoutOption=await buyer('/api/cart',{productId:product.id,variantId:null,quantity:1})
 assert.equal(withoutOption.s,400);assert.match(withoutOption.j.error,/variant/i)
 check('a configurable listing cannot be added as a bare SKU',true)
 const lookup=(sku,quantity,extra={})=>guest('/api/products/by-sku?'+new URLSearchParams({sku,...(quantity===undefined?{}:{quantity:String(quantity)}),...extra}))
 const result=await lookup(red.toLowerCase(),2);assert.equal(result.s,200,JSON.stringify(result.j))
 const l=result.d.line
 check('unique variant SKU resolves its own exact listing, supplier, unit, stock, current finite tier and variant identity',result.d.state==='resolved'&&l.productId===product.id&&l.variantId===r.id&&l.variantSku===red&&l.supplierId===product.supplierId&&l.unit==='kg'&&l.availableStock===4&&l.unitPrice===76&&l.priceSource==='tier'&&l.lineTotal===152)
 const patchQ=await lookup(red,'২.০১');check('crossing finite tier upper bound restores actual base price; fractional Bengali purchasing quantity is exact',patchQ.d.line.quantity===2.01&&patchQ.d.line.unitPrice===105&&patchQ.d.line.priceSource==='base_price')
 const first=await lookup(red);check('default is the real fractional MOQ not one whole unit',first.d.line.quantity===0.25&&first.d.line.lineTotal===26.25)
 const variant=await lookup(blue,2);check('different variant selects its seller-defined override, not the volume tier',variant.d.line.variantId===b.id&&variant.d.line.unitPrice===93&&variant.d.line.priceSource==='variant_override')
 const parentResult=await lookup(parent,1);check('parent code on a configurable listing requires an explicit real variant',parentResult.d.state==='choose'&&parentResult.d.line===null&&parentResult.d.options.length===2&&parentResult.d.options.every(o=>o.productId===product.id&&o.variantId))
 const chosen=await lookup(parent,1,{productId:product.id,variantId:b.id})
 check('explicit option selection is constrained to the exact SKU result',chosen.d.line.variantId===b.id&&(await lookup(red,1,{productId:product.id,variantId:b.id})).s===404)
 const denied=await lookup(red,0.1),out=await lookup(red,5),over=await lookup(blue,10)
 check('below MOQ, above actual variant stock, above listing maximum and invalid decimal are never orderable',denied.d.line.issue==='below_current_moq'&&out.d.line.issue==='insufficient_stock'&&over.d.line.issue==='above_current_maximum'&&denied.d.line.unitPrice===null&&(await lookup(red,'1.001')).s===400)
 const one=await listing(seller,'first packing',[],{sku:shared,moq:1,bundleSize:12,unit:'pcs',basePrice:51})
 const two=await listing(other,'different packing',[],{sku:shared.toLowerCase(),moq:1,bundleSize:24,unit:'pcs',basePrice:92})
 const collision=await lookup(shared);check('same code across different suppliers never guesses the seller or pack',collision.d.state==='choose'&&collision.d.options.length===2&&new Set(collision.d.options.map(o=>o.supplierId)).size===2&&collision.d.line===null)
 const picked=await lookup(shared,2,{productId:two.id})
 check('explicitly chosen 24-piece bundle is priced per bundle, not per piece or other supplier pack',picked.d.line.unit==='bundle'&&picked.d.line.baseUnit==='pcs'&&picked.d.line.bundleSize===24&&picked.d.line.lineTotal===184&&picked.d.line.productId!==one.id)
 check('substring, brand/name resemblance and another seller identity are never SKU substitutes',(await lookup(red.slice(0,-2))).s===404&&(await lookup(product.name)).s===404&&(await lookup(shared,1,{supplierId:'absent'})).s===404)
 const counts=[await db.orders.count(),await db.payments.count(),await db.cartItems.count()]
 assert.deepEqual(counts,[0,0,0])
 const added=await buyer('/api/cart/bulk',{items:[{productId:product.id,variantId:r.id,quantity:1},{productId:product.id,variantId:b.id,quantity:1}]});assert.equal(added.s,200,JSON.stringify(added.j))
 const merged=await buyer('/api/cart/bulk',{items:[{productId:product.id,variantId:r.id,quantity:1.01}]});assert.equal(merged.s,200)
 const lines=merged.d.suppliers.flatMap(s=>s.items)
 check('real bulk cart preserves both variants; merged quantity exiting tier is independently repriced by canonical server logic',lines.length===2&&lines.find(x=>x.variantId===r.id).unitPrice===105&&lines.find(x=>x.variantId===r.id).quantity===2.01&&lines.find(x=>x.variantId===b.id).unitPrice===93&&Math.abs(merged.d.totalAmount-304.05)<0.000001)
 const deniedAdd=await buyer('/api/cart/bulk',{items:[{productId:product.id,variantId:r.id,quantity:2.01}]})
 check('cart rechecks stock after merging rather than trusting earlier SKU preview',deniedAdd.j.results[0].status==='rejected'&&lines.find(x=>x.variantId===r.id).quantity===2.01&&await db.orders.count()===0&&await db.payments.count()===0)
 const special='BATCH_%/২৪-'+tag
 const many=await listing(seller,'many finishes',Array.from({length:26},(_,i)=>({variantName:'Finish',variantValue:'Finish '+i,sku:'F-'+i+'-'+tag,stockQuantity:2})),{sku:special,moq:1})
 const firstPage=await lookup(special),lastPage=await lookup(special,1,{page:'2'})
 check('26 configurable variants paginate without selecting the last option merely because its page has one row',firstPage.d.state==='choose'&&firstPage.d.options.length===25&&firstPage.d.hasMore&&lastPage.d.state==='choose'&&lastPage.d.options.length===1&&!lastPage.d.hasMore&&new Set([...firstPage.d.options,...lastPage.d.options].map(x=>x.variantId)).size===26)
 check('actual punctuation / Unicode SKU matches literally, never as a pattern',(await lookup(special.replace('_','A'))).s===404&&(await lookup(special,1,{variantId:many.variants[0].id,productId:many.id})).d.line.productSku===special)
 const declined=await admin('/api/admin/products',{productId:two.id,action:'reject',reason:'Disposable catalog removal'},'PATCH');assert.equal(declined.s,200)
 const remaining=await lookup(shared)
 check('unapproved exact matches disappear; a stale explicit selection cannot fall back to a different supplier',(await lookup(shared,1,{productId:two.id})).s===404&&remaining.d.state==='resolved'&&remaining.d.line.productId===one.id)
 console.log('TALLY',checks.length,'passed')
}catch(error){console.error('QUICK ORDER REGRESSION STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
