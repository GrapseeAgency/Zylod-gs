// Existing compact buyer order history reads original address, no guessed legacy terms. Disposable loopback only.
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








 const p=await listing(seller,'wallet catalog',[],{unit:'box',moq:1,basePrice:10.01,stockQuantity:20})
 const buyerRecord=await db.users.findUniqueOrThrow({where:{email:'buyer-buyer-'+tag+'@example.invalid'}}),userId=buyerRecord.id

 // Normal pre-existing second role on the same synthetic user; no role switch,
 // no sharing of another user's profile, bank details or wallet.
 const own=await db.supplierProfiles.create({data:{userId,companyName:'Synthetic dual role',nidNumber:'',nidFrontImageUrl:'',nidBackImageUrl:'',tradeLicenseNumber:'',tradeLicenseImageUrl:'',tinNumber:'',bankAccountName:'',bankAccountNumber:'',bankName:'',branch:''}})
 const otherBuyer=await db.users.create({data:{email:randomUUID()+'@example.invalid',userType:'buyer',authProvider:'email'}}),otherSupplier=await db.supplierProfiles.findFirstOrThrow({where:{userId:{not:userId}}})
 const stamp=new Date('2022-03-01T00:00:00Z')
 const make=(i,prefix)=>({id:prefix+String(i).padStart(3,'0'),amount:50.01,method:'bank_transfer',destination:'Private synthetic beneficiary',status:i===0?'queued_legacy':['pending','processing','completed','failed'][i%4],reference:i%4===2?'fixture-ref-'+prefix+i:null,createdAt:stamp})
 await db.buyerPayouts.createMany({data:Array.from({length:128},(_,i)=>({...make(i,'B'),userId}))})
 await db.sellerPayouts.createMany({data:Array.from({length:112},(_,i)=>({...make(i,'S'),supplierId:own.id}))})
 await db.buyerPayouts.create({data:{...make(0,'X'),userId:otherBuyer.id}})
 await db.sellerPayouts.create({data:{...make(0,'Y'),supplierId:otherSupplier.id}})
 const legacyBuyer=await buyer('/api/buyer/withdrawals'),legacySeller=await buyer('/api/wallet/withdraw');assert.equal(legacyBuyer.d.payouts.length,100);assert.equal(legacySeller.d.payouts.length,100)
 const path='/api/wallet/withdrawal-filings',page=(rail,status='all',cursor,limit=17)=>buyer(path+'?'+new URLSearchParams({rail,status,limit:String(limit),...(cursor?{cursor}:{})})),detail=(id,rail)=>buyer(path+'/'+id+'?rail='+rail)
 assert.equal((await guest(path+'?rail=buyer')).s,401);assert.equal((await seller(path+'?rail=buyer')).s,403)
 for(const [rail,count,prefix] of [['buyer',128,'B'],['supplier',112,'S']]){
  const first=await page(rail);assert.equal(first.s,200,JSON.stringify(first.j));assert.equal(first.d.counts.all,count);assert.equal(first.d.counts.other,1);assert.equal(first.d.matching,count);assert.equal(first.d.items.length,17);assert(first.d.items.every(x=>!('destination' in x)&&x.id.startsWith(prefix)))
  const wrongFilter=await page(rail,'completed',first.d.nextCursor),wrongRail=await page(rail==='buyer'?'supplier':'buyer','all',first.d.nextCursor);assert.equal(wrongFilter.s,400);assert.equal(wrongRail.s,400)
  const ids=first.d.items.map(x=>x.id),last=ids.at(-1);if(rail==='buyer')await db.buyerPayouts.delete({where:{id:last}});else await db.sellerPayouts.delete({where:{id:last}})
  let cursor=first.d.nextCursor
  while(cursor){const next=await page(rail,'all',cursor);assert.equal(next.s,200,JSON.stringify(next.j));ids.push(...next.d.items.map(x=>x.id));cursor=next.d.nextCursor}
  assert.equal(ids.length,count);assert.equal(new Set(ids).size,count);assert.equal(ids.at(-1),prefix+'000')
  const filtered=await page(rail,'completed',null,50);assert.equal(filtered.d.matching,filtered.d.counts.completed);assert(filtered.d.items.every(x=>x.status==='completed'))
  const owned=await detail(prefix+'000',rail);assert.equal(owned.d.filing.destination,'Private synthetic beneficiary');assert.equal(owned.d.filing.status,'queued_legacy');assert.equal(owned.d.transferEvidence,null)
  assert.equal((await detail(rail==='buyer'?'X000':'Y000',rail)).s,404)
 }
 const done=await detail('B002','buyer');assert.equal(done.d.filing.status,'completed');assert.equal(done.d.transferEvidence,null)
 const rec={referenceKey:randomUUID(),rail:'buyer_payout',ledgerEntryId:'B002',beneficiaryUserId:userId,amount:50.01,method:'bank_transfer',reference:'fixture-ref-B2',statementLocator:'PRIVATE-SYNTHETIC-DO-NOT-RETURN',settledAt:stamp,attestedById:otherBuyer.id}
 await db.outboundTransferRecords.create({data:rec});const attested=await detail('B002','buyer');assert.equal(attested.d.transferEvidence.basis,'operator_attested');assert.equal(attested.d.transferEvidence.amount,50.01);assert(!JSON.stringify(attested.d).includes(rec.statementLocator));assert(!JSON.stringify(attested.d).includes(rec.attestedById))
 assert.equal(await db.walletTransactions.count(),0)
 console.log('PASS actual dual-role 128 buyer and 112 supplier request archives: old 100-row ceilings surpassed, equal dates, removed page anchors, complete role/status counts, unknown retained, exact owned private detail and separately corroborated operator record only. Reading filings created no wallet postings.')
}finally{await db.$disconnect()}
