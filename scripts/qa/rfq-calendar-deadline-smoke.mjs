// Ordinary new RFQ calendar-day validity without changing deadline/award policy; disposable loopback.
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
const admin=session(),seller=session(),secondSeller=session(),buyer=session(),guest=session()
async function register(role,ss,suffix){const email=role+'-'+suffix+'-'+tag+'@example.invalid';const r=await ss('/api/auth/register',{email,password:pw,authProvider:'email',userType:role,fullName:'Disposable '+suffix,businessName:'Disposable QA',...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})});assert.equal(r.s,201,JSON.stringify(r.j));assert.equal((await ss('/api/auth/login',{email,password:pw})).s,200)}
const getProduct=async id=>(await guest(`/api/products/${id}`)).d
try{
 for(const [r,ss,label] of [['admin',admin,'admin'],['supplier',seller,'seller'],['supplier',secondSeller,'other'],['buyer',buyer,'buyer']])await register(r,ss,label)
 const category=await admin('/api/admin/categories',{name:'RFQ SKU fixture '+tag,isActive:true});assert.equal(category.s,201)
 const address=await buyer('/api/addresses',{label:'Local warehouse',addressLine1:'Disposable QA only',city:'Dhaka',district:'Dhaka',postalCode:'1200',country:'Bangladesh'});assert.equal(address.s,201)
 async function listing(ss,label,variants,extra={}){const r=await ss('/api/supplier/products',{name:'QA '+label+' '+tag,description:'Local synthetic catalog SKU',sku:'QA-'+label+'-'+tag,categoryId:category.d.id,unit:'box',moq:5,basePrice:100,stockQuantity:variants.length?variants.reduce((n,v)=>n+v.stockQuantity,0):20,priceTiers:[],images:[],videos:[],variants,...extra});assert.equal(r.s,201,JSON.stringify(r.j));const ap=await admin('/api/admin/products',{productId:r.d.id,action:'approve',reason:'Local QA'},'PATCH');assert.equal(ap.s,200,JSON.stringify(ap.j));return getProduct(r.d.id)}







 const a=await listing(seller,'exact deadline catalog alpha',[],{unit:'box',moq:1,stockQuantity:20})
 const b=await listing(seller,'exact deadline catalog beta',[],{unit:'kg',moq:0.1,stockQuantity:20})
 const year=new Date().getUTCFullYear()+1
 let leap=year;while(leap%4!==0||(leap%100===0&&leap%400!==0))leap++
 const invalidDay=year+'-02-30',invalidInstant=year+'-02-30T10:15:00+06:00',validDay=leap+'-02-29',validInstant=year+'-03-15T10:15:00+06:00'
 const title=kind=>'Synthetic '+kind+' '+randomUUID()
 const create=(kind,extra)=>buyer('/api/rfq',{title:title(kind),description:'Ordinary original requested procurement deadline',...extra})
 const linked={productId:a.id,quantity:1,unit:'box'}
 const basket={basketLines:[{productId:a.id,quantity:1,unit:'box'},{productId:b.id,quantity:1,unit:'kg'}]}
 const sourcing={sourcingLines:[{productName:'Synthetic boxes',specifications:'Exact carton material',quantity:1,unit:'box'},{productName:'Synthetic measured goods',specifications:'Exact measured grade',quantity:1,unit:'kg'}]}
 if(process.env.QA_RFQ_CALENDAR_HISTORICAL_ONLY==='1'){
  const origin=new URL(process.env.QA_RFQ_CALENDAR_PREVIOUS_BASE??'')
  assert(origin.protocol==='http:'&&['127.0.0.1','localhost'].includes(origin.hostname)&&origin.origin!==base.origin&&!origin.username&&!origin.password&&!origin.search&&!origin.hash)
  const old=session(origin.origin);assert.equal((await old('/api/auth/login',{email:'buyer-buyer-'+tag+'@example.invalid',password:pw})).s,200)
  const historical=await old('/api/rfq',{title:title('actual earlier normalized request'),description:'Synthetic previous calendar input',...linked,deadline:invalidDay})
  assert.equal(historical.s,201,JSON.stringify(historical.j))
  const stored=await db.rfqRequests.findUniqueOrThrow({where:{id:historical.d.id}}),read=await buyer('/api/rfq/'+historical.d.id)
  check('genuine previous normalized deadline remains actual stored historical timestamp and status, not guessed or rewritten by new-input validation',read.s===200&&read.d.deadline===stored.deadline.toISOString()&&read.d.deadline===new Date(invalidDay).toISOString()&&read.d.status===stored.status&&JSON.stringify(await db.rfqRequests.findUniqueOrThrow({where:{id:historical.d.id}}))===JSON.stringify(stored))
  console.log('HISTORICAL TALLY',checks.length,'passed')
 }else{
 const invalidLinked=await create('invalid date-only linked',{...linked,deadline:invalidDay})
 const invalidInquiry=await create('invalid offset instant inquiry',{quantity:1,unit:'kg',deadline:invalidInstant})
 const invalidBasket=await create('invalid catalog basket instant',{...basket,deadline:invalidInstant})
 const invalidSourcing=await create('invalid sourcing basket instant',{...sourcing,deadline:invalidInstant})
 const invalidRows=await db.rfqRequests.findMany({orderBy:{id:'asc'}})
 const day=await create('valid leap day linked',{...linked,deadline:validDay})
 const instant=await create('valid offset instant inquiry',{quantity:1,unit:'kg',deadline:validInstant})
 const cb=await create('valid catalog basket instant',{...basket,deadline:validInstant})
 const sb=await create('valid sourcing basket instant',{...sourcing,deadline:validInstant})
 assert([day,instant,cb,sb].every(r=>r.s===201),JSON.stringify([day,instant,cb,sb].map(r=>[r.s,r.j.error])))
 const past=await create('existing elapsed deadline linked',{...linked,deadline:'2000-01-01'})
 const none=await create('existing unspecified deadline linked',linked)
 assert.equal(past.s,201);assert.equal(none.s,201)
 const pastQuote=await seller('/api/supplier/rfqs/'+past.d.id+'/quote',{pricePerUnit:100})
 const openQuote=await seller('/api/supplier/rfqs/'+none.d.id+'/quote',{pricePerUnit:100})
 if(process.env.QA_EXPECT_OLD_RFQ_CALENDAR==='1'){
  check('prior real linked legacy date-only February30 and inquiry offset instant February30 both silently normalize and persist a different requested deadline',invalidLinked.s===201&&invalidInquiry.s===201&&invalidLinked.d.deadline===new Date(invalidDay).toISOString()&&invalidInquiry.d.deadline===new Date(invalidInstant).toISOString()&&invalidRows.some(r=>r.id===invalidLinked.d.id)&&invalidRows.some(r=>r.id===invalidInquiry.d.id))
  console.log('PRIOR BASKET CALENDAR',JSON.stringify({catalog:invalidBasket.s,sourcing:invalidSourcing.s}))
  check('ordinary valid leap day, offset instant, exact basket and sourcing deadlines preserve existing timestamps',day.d.deadline===validDay+'T00:00:00.000Z'&&[instant,cb,sb].every(r=>r.d.deadline===new Date(validInstant).toISOString()))
  check('actual pre-existing cutoff remains an elapsed submission window not a new creation/award policy',pastQuote.s===409&&openQuote.s===201&&none.d.deadline===null&&await db.orders.count()===0&&await db.payments.count()===0)
  console.log('BASELINE TALLY',checks.length,'passed')
 }else{
  check('new ordinary impossible explicit date-only and offset instant refuse before any legacy/catalog/sourcing record or item is created',[invalidLinked,invalidInquiry,invalidBasket,invalidSourcing].every(r=>r.s===400)&&invalidRows.length===0)
  const ids=[day,instant,cb,sb].map(r=>r.d.id),stored=await db.rfqRequests.findMany({where:{id:{in:ids}}})
  const byId=new Map(stored.map(r=>[r.id,r]))
  check('valid leap date-only and valid offset instant retain precisely previous UTC interpretation across ordinary legacy and both explicit basket modes',day.d.deadline===validDay+'T00:00:00.000Z'&&[instant,cb,sb].every(r=>r.d.deadline===new Date(validInstant).toISOString()&&byId.get(r.d.id).deadline.toISOString()===r.d.deadline)&&byId.get(day.d.id).deadline.toISOString()===day.d.deadline&&cb.d.requestMode==='basket'&&sb.d.requestMode==='sourcing-basket')
  const pastRead=await buyer('/api/rfq/'+past.d.id),openRead=await buyer('/api/rfq/'+none.d.id)
  check('existing elapsed submission rule and unspecified open request/actual supplier quote are unchanged; no new creation/award expiry or order/payment',past.s===201&&pastQuote.s===409&&pastRead.d.submissionWindow==='deadline_passed'&&none.d.deadline===null&&openQuote.s===201&&openRead.d.submissionWindow==='open'&&await db.rfqRequests.count()===6&&await db.orders.count()===0&&await db.payments.count()===0)
  console.log('TALLY',checks.length,'passed')
 }
 }
}catch(error){console.error('RFQ CALENDAR DEADLINE STOPPED:',error);process.exitCode=1}finally{await db.$disconnect()}
