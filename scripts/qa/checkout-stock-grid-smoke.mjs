// Ordinary reservations on the purchase grid; only synthetic loopback orders, no payment or delivery providers.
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
function session(){let token='';return async(path,body,method=body===undefined?'GET':'POST',extra={})=>{const r=await fetch(base.origin+path,{method,headers:{...extra,...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(95000)});const j=await r.json().catch(()=>({}));if(typeof j.token==='string')token=j.token;return {s:r.status,j,d:j.data??j}}}
const admin=session(),seller=session(),buyer=session(),guest=session()
async function register(role,ss,suffix){const email=role+'-'+suffix+'-'+tag+'@example.invalid';const r=await ss('/api/auth/register',{email,password:pw,authProvider:'email',userType:role,fullName:'Disposable '+suffix,businessName:'Disposable QA',...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})});assert.equal(r.s,201,JSON.stringify(r.j));assert.equal((await ss('/api/auth/login',{email,password:pw})).s,200)}
const getProduct=async id=>(await guest(`/api/products/${id}`)).d
try{
 for(const [r,ss,label] of [['admin',admin,'admin'],['supplier',seller,'seller'],['buyer',buyer,'buyer']])await register(r,ss,label)
 const category=await admin('/api/admin/categories',{name:'RFQ SKU fixture '+tag,isActive:true});assert.equal(category.s,201)
 const address=await buyer('/api/addresses',{label:'Local warehouse',addressLine1:'Disposable QA only',city:'Dhaka',district:'Dhaka',postalCode:'1200',country:'Bangladesh'});assert.equal(address.s,201)
 async function listing(ss,label,variants,extra={}){const r=await ss('/api/supplier/products',{name:'QA '+label+' '+tag,description:'Local synthetic catalog SKU',sku:'QA-'+label+'-'+tag,categoryId:category.d.id,unit:'box',moq:5,basePrice:100,stockQuantity:variants.length?variants.reduce((n,v)=>n+v.stockQuantity,0):20,priceTiers:[],images:[],videos:[],variants,...extra});assert.equal(r.s,201,JSON.stringify(r.j));const ap=await admin('/api/admin/products',{productId:r.d.id,action:'approve',reason:'Local QA'},'PATCH');assert.equal(ap.s,200,JSON.stringify(ap.j));return getProduct(r.d.id)}

 const body={shippingAddressId:address.d.id,paymentMethod:'bank_transfer',acceptSeparateShipping:true}
 const sale=(flow,items,key)=>buyer(flow==='direct'?'/api/orders/create-direct':'/api/orders',flow==='direct'?{...body,...items[0]}:{...body,items},'POST',key?{'Idempotency-Key':key}:{})
 const item=(p,v,quantity)=>({productId:p.id,...(v?{variantId:v.id}:{}),quantity})
 const state=async p=>db.products.findUniqueOrThrow({where:{id:p.id},select:{stockQuantity:true,soldCount:true,inventoryRevision:true,variants:{select:{id:true,stockQuantity:true}}}})
 const raw=async p=>(await db.$queryRaw`SELECT printf('%!.18g',stockQuantity) AS stock,stockQuantity=0.20 AS exact FROM products WHERE id=${p.id}`)[0]
 const sample=(label,stock,variants=[])=>listing(seller,label,variants,{unit:'kg',moq:0.1,stockQuantity:stock})
 for(const [a,b,hasVariant] of [['direct','standard',true],['standard','direct',false],['direct','direct',false],['standard','standard',true]]){
  const p=await sample(a+'-'+b,0.3,hasVariant?[{variantName:'Grade',variantValue:'A',stockQuantity:0.3}]:[]),v=p.variants[0]
  const start=await state(p),before=await db.orders.count(),first=await sale(a,[item(p,v,0.1)],randomUUID())
  assert.equal(first.s,201,JSON.stringify(first.j));const stored=await raw(p)
  const key=randomUUID(),lines=[item(p,v,0.20)],last=await sale(b,lines,key)
  check(a+' → '+b+' consumes two exact weighted lots, with sellable intermediate 0.20',Number(stored.exact)===1&&last.s===201,JSON.stringify({stock:stored.stock,last:last.s,error:last.j.error}))
  const replay=await sale(b,lines,key),end=await state(p)
  check('matching retry does not double-reserve '+b+' final lot, and inventory revision/sold total match the two items',replay.s===200&&replay.d.orderId===last.d.orderId&&end.stockQuantity===0&&end.soldCount===0.3&&end.inventoryRevision===start.inventoryRevision+2&&(!v||end.variants[0].stockQuantity===0)&&await db.orders.count()===before+2)
 }
 const legacy=await sample('historical-bin',0.3,[{variantName:'Finish',variantValue:'Blue',stockQuantity:0.3}]),lv=legacy.variants[0]
 // A real prior checkout, then only its storage representation is put into the
 // equivalent pre-fix form; do not write up the balance by a saleable quantum.
 assert.equal((await sale('direct',[item(legacy,lv,0.1)],randomUUID())).s,201)
 await db.$executeRaw`UPDATE products SET stockQuantity=0.30-0.10 WHERE id=${legacy.id}`
 await db.$executeRaw`UPDATE productVariants SET stockQuantity=0.30-0.10 WHERE id=${lv.id}`
 const legacyBefore=await raw(legacy),legacyFinal=await sale('standard',[item(legacy,lv,0.2)],randomUUID()),legacyAfter=await state(legacy)
 check('a pre-existing sub-ULP SQLite residue still yields exactly the final lot without a negative parent or variant',Number(legacyBefore.exact)===0&&legacyFinal.s===201&&legacyAfter.stockQuantity===0&&legacyAfter.variants[0].stockQuantity===0&&legacyAfter.soldCount===0.3)
 const preserved=await db.orders.findUniqueOrThrow({where:{id:legacyFinal.d.orderId},include:{subOrders:{include:{items:true}},payments:true}})
 const receipt=JSON.parse(preserved.financialSnapshot),line=receipt.shipments[0].items[0]
 check('actual order item, immutable merchandise snapshot and existing unpaid transfer instructions still use the accepted terms',preserved.paymentStatus==='unpaid'&&preserved.totalAmount===20&&preserved.subOrders[0].items[0].variantId===lv.id&&line.quantity===0.2&&line.unitPrice===100&&line.totalPrice===20&&line.unit==='kg'&&preserved.payments.length===1&&preserved.payments[0].status==='pending'&&preserved.payments[0].amount===20)
 const x=await sample('rollback-first',0.3),y=await sample('rollback-second',1,[{variantName:'Grade',variantValue:'Short',stockQuantity:0.1},{variantName:'Grade',variantValue:'Other',stockQuantity:0.9}]),short=y.variants.find(v=>v.variantValue==='Short')
 const count=await db.orders.count(),firstBefore=await state(x),secondBefore=await state(y),missing=await sale('standard',[item(x,null,0.1),item(y,short,0.2)],randomUUID())
 check('one unavailable exact variant rolls back all stock/order changes without consuming sibling stock',missing.s===409&&missing.j.available===0.1&&JSON.stringify(firstBefore)===JSON.stringify(await state(x))&&JSON.stringify(secondBefore)===JSON.stringify(await state(y))&&await db.orders.count()===count)
 const race=await sample('ordinary-last-lot',0.2),raceStart=await state(race),beforeRace=await db.orders.count()
 const attempts=await Promise.all(['standard','direct'].map(flow=>sale(flow,[item(race,null,0.2)],randomUUID())))
 const endRace=await state(race)
 check('two different checkout intents cannot both purchase the same final fractional stock',attempts.map(r=>r.s).sort().join(',')==='201,409'&&endRace.stockQuantity===0&&endRace.soldCount===0.2&&endRace.inventoryRevision===raceStart.inventoryRevision+1&&await db.orders.count()===beforeRace+1,attempts.map(r=>r.s))
 const lot=await sample('fifty-exact-lots',5,Array.from({length:50},(_,i)=>({variantName:'Lot',variantValue:'L'+(i+1),stockQuantity:0.1})))
 const bulkBefore=await state(lot)
 const bulk=await sale('standard',lot.variants.map(v=>item(lot,v,0.1)),randomUUID()),bulkAfter=await state(lot)
 check('one maximum-size 50-line standard order applies each exact variant and preserves the shared parent aggregate and revision count',bulk.s===201&&bulkAfter.stockQuantity===0&&bulkAfter.soldCount===5&&bulkAfter.inventoryRevision===bulkBefore.inventoryRevision+50&&bulkAfter.variants.length===50&&bulkAfter.variants.every(v=>v.stockQuantity===0),bulk.s)
 const bad=await sample('real-third-decimal',0.3)
 await db.products.update({where:{id:bad.id},data:{stockQuantity:0.199}})
 const badBefore=await state(bad),badCount=await db.orders.count(),no=await sale('direct',[item(bad,null,0.2)],randomUUID())
 check('a genuine off-grid balance cannot authorize a rounded-up order',no.s===409&&JSON.stringify(badBefore)===JSON.stringify(await state(bad))&&await db.orders.count()===badCount)
 console.log('TALLY',checks.length,'passed')
}catch(error){console.error('ORDINARY STOCK GRID REGRESSION STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
