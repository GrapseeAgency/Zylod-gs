// Public product-level wholesale price/stock projection on a disposable loopback marketplace.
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
 for(const [r,ss,label] of [['admin',admin,'admin'],['supplier',seller,'seller'],['buyer',buyer,'buyer']])await register(r,ss,label)
 const category=await admin('/api/admin/categories',{name:'RFQ SKU fixture '+tag,isActive:true});assert.equal(category.s,201)
 async function listing(ss,label,variants,extra={}){const r=await ss('/api/supplier/products',{name:'QA '+label+' '+tag,description:'Local synthetic catalog SKU',sku:'QA-'+label+'-'+tag,categoryId:category.d.id,unit:'box',moq:5,basePrice:100,stockQuantity:variants.length?variants.reduce((n,v)=>n+v.stockQuantity,0):20,priceTiers:[],images:[],videos:[],variants,...extra});assert.equal(r.s,201,JSON.stringify(r.j));const ap=await admin('/api/admin/products',{productId:r.d.id,action:'approve',reason:'Local QA'},'PATCH');assert.equal(ap.s,200,JSON.stringify(ap.j));return getProduct(r.d.id)}
 const cloth=await listing(seller,'bulk exact basis',[{variantName:'Finish',variantValue:'Raw',stockQuantity:9},{variantName:'Finish',variantValue:'Glossy',stockQuantity:4,priceOverride:79}],{unit:'kg',moq:0.25,maxOrderQty:10,basePrice:125,priceTiers:[{minQty:1,maxQty:2,pricePerUnit:92},{minQty:5,maxQty:7,pricePerUnit:80}]})
 const raw=cloth.variants.find(v=>v.variantValue==='Raw'),gloss=cloth.variants.find(v=>v.variantValue==='Glossy')
 const params=(id,quantity,variantId)=>'/api/products/'+id+'/bulk-pricing?'+new URLSearchParams({...(quantity===undefined?{}:{quantity:String(quantity)}),...(variantId?{variantId}:{})})
 const view=async(id,quantity,variantId)=>guest(params(id,quantity,variantId))
 const bare=await view(cloth.id)
 check('configurable parent shows actual options and aggregate stock but no purchasable price, no current tier and no invented dispatch date',bare.s===200&&bare.d.quote.issue==='variant_required'&&bare.d.quote.unitPrice===null&&bare.d.currentTier===null&&bare.d.stockInfo.shipsBy===null&&bare.d.stockInfo.basis==='product_aggregate'&&bare.d.variantOptions.length===2&&bare.d.stockInfo.quantity===13)
 const atMoq=(await view(cloth.id,undefined,raw.id)).d
 check('fractional MOQ remains exact and no covering tier means base price, never first tier',atMoq.quote.quantity===0.25&&atMoq.quote.unitPrice===125&&atMoq.quote.priceSource==='base_price'&&atMoq.currentTier===null&&atMoq.quote.lineTotal===31.25&&atMoq.stockInfo.quantity===9)
 const covered=(await view(cloth.id,'২.০০',raw.id)).d,gap=(await view(cloth.id,2.01,raw.id)).d,last=(await view(cloth.id,7.01,raw.id)).d
 check('finite tier upper bound is inclusive; gap and quantities above last finite tier return base with no active tier',covered.currentTier.maxQty===2&&covered.quote.unitPrice===92&&gap.currentTier===null&&gap.quote.unitPrice===125&&last.currentTier===null&&last.quote.unitPrice===125)
 const alternate=(await view(cloth.id,2,gloss.id)).d
 check('variant override takes precedence over parent tier, and carries actual selected SKU identity and stock',alternate.quote.unitPrice===79&&alternate.quote.priceSource==='variant_override'&&alternate.quote.variantId===gloss.id&&alternate.currentTier===null&&alternate.stockInfo.quantity===4)
 const low=(await view(cloth.id,0.1,raw.id)).d,over=(await view(cloth.id,11,raw.id)).d,short=(await view(cloth.id,4.01,gloss.id)).d
 check('quantity and variant are never guessed, overstock/MOQ/max/foreign variant are not executable terms',low.quote.issue==='below_current_moq'&&over.quote.issue==='above_current_maximum'&&short.quote.issue==='insufficient_stock'&&short.quote.unitPrice===null&&(await view(cloth.id,'2.001',raw.id)).s===400&&(await view(cloth.id,1,'absent')).s===404)
 const pack=await listing(seller,'bulk carton',[],{unit:'pcs',bundleSize:30,moq:2,basePrice:96,stockQuantity:8,priceTiers:[{minQty:3,maxQty:5,pricePerUnit:81}]})
 const pkg=(await view(pack.id,3)).d
 check('simple product retains historical response shape and each quoted unit is a whole purchasable bundle, not its contents',pkg.product.unit==='pcs'&&pkg.quote.unit==='bundle'&&pkg.quote.baseUnit==='pcs'&&pkg.quote.bundleSize===30&&pkg.quote.lineTotal===243&&pkg.currentTier.pricePerUnit===81&&pkg.stockInfo.basis==='product'&&pkg.stockInfo.shipsBy===null)
 const added=await buyer('/api/cart/bulk',{items:[{productId:pack.id,quantity:3},{productId:cloth.id,variantId:gloss.id,quantity:2}]});assert.equal(added.s,200)
 const lines=added.d.suppliers.flatMap(s=>s.items)
 check('real cart independently resolves identical variant override and bundle tier, without an order or payment',lines.find(l=>l.productId===pack.id).unitPrice===pkg.quote.unitPrice&&lines.find(l=>l.variantId===gloss.id).unitPrice===alternate.quote.unitPrice&&added.d.totalAmount===401&&await db.orders.count()===0&&await db.payments.count()===0)
 check('calculator captures the precise reviewed option and purchasing basis for cart submission',pkg.quote.reviewedItem?.selection==='listing'&&pkg.quote.reviewedItem.bundleSize===30&&alternate.quote.reviewedItem?.variantId===gloss.id)
 const guarded={productId:pack.id,quantity:3,expectedItem:pkg.quote.reviewedItem,expectedCurrency:pkg.quote.currency,expectedUnitPrice:pkg.quote.unitPrice}
 await db.products.update({where:{id:pack.id},data:{bundleSize:40}})
 const changed=await buyer('/api/cart/bulk',{items:[guarded]})
 check('a changed calculator pack refuses its old cart submission',changed.s===200&&changed.j.results?.[0]?.status==='rejected'&&changed.j.results[0].details?.code==='cart_review_changed'&&
   (await db.cartItems.findFirst({where:{productId:pack.id}}))?.quantity===3)
 await db.products.update({where:{id:pack.id},data:{bundleSize:0.5}})
 const unsupported=(await view(pack.id,3)).d
 check('unsupported prior pack is never priced as a standalone piece',unsupported.quote.issue==='invalid_purchase_basis'&&unsupported.quote.reviewedItem===null&&unsupported.quote.unitPrice===null&&unsupported.quote.lineTotal===null&&unsupported.currentTier===null)
 await db.products.update({where:{id:pack.id},data:{bundleSize:30}})
 const withdrawn=await admin('/api/admin/products',{productId:pack.id,action:'reject',reason:'Disposable removed catalog item'},'PATCH');assert.equal(withdrawn.s,200)
 check('removed listing cannot produce public procurement terms',(await view(pack.id)).s===404)
 console.log('TALLY',checks.length,'passed')
}catch(error){console.error('BULK PRICING REGRESSION STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
