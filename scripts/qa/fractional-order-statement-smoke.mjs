// Real ordinary checkout and statement reads against an isolated unpaid synthetic order. No settlement or provider calls.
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
 const address=await buyer('/api/addresses',{label:'Local warehouse',addressLine1:'Disposable QA only',city:'Dhaka',district:'Dhaka',postalCode:'1200',country:'Bangladesh'});assert.equal(address.s,201)
 async function listing(ss,label,variants,extra={}){const r=await ss('/api/supplier/products',{name:'QA '+label+' '+tag,description:'Local synthetic catalog SKU',sku:'QA-'+label+'-'+tag,categoryId:category.d.id,unit:'box',moq:5,basePrice:100,stockQuantity:variants.length?variants.reduce((n,v)=>n+v.stockQuantity,0):20,priceTiers:[],images:[],videos:[],variants,...extra});assert.equal(r.s,201,JSON.stringify(r.j));const ap=await admin('/api/admin/products',{productId:r.d.id,action:'approve',reason:'Local QA'},'PATCH');assert.equal(ap.s,200,JSON.stringify(ap.j));return getProduct(r.d.id)}


 const opts={unit:'kg',moq:0.25,basePrice:10.02}
 const one=await listing(seller,'first fractional',[],opts),two=await listing(seller,'second fractional',[],opts)
 const request=async(q,listingIds=[one.id,two.id],extra={})=>{const key=randomUUID(),payload={shippingAddressId:address.d.id,acceptSeparateShipping:true,paymentMethod:'bank_transfer',items:listingIds.map(productId=>({productId,quantity:q})),...extra};const result=await buyer('/api/orders',payload,'POST',{'Idempotency-Key':key});assert.equal(result.s,201,JSON.stringify(result.j));return {id:result.d.orderId,key,payload,receipt:result.j}}
 const at=async(ss,id)=>{const r=await ss('/api/orders/'+id+'/receipt');assert.equal(r.s,200,JSON.stringify(r.j));return r.d}
 const lower=await request(1.20),higher=await request(0.25),low=await at(buyer,lower.id),high=await at(buyer,higher.id)
 if(process.env.QA_STATEMENT_ROUNDING_BASELINE==='1'){
  check('two individually displayed 12.02 lines vs 24.05 recorded charge incorrectly create a one-poisha other charge',low.subtotal===24.04&&low.total===24.05&&low.otherCharge===0.01&&low.discount===0)
  check('two individually displayed 2.51 lines vs 5.01 actual order incorrectly create a one-poisha discount without a coupon or campaign',high.subtotal===5.02&&high.total===5.01&&high.otherCharge===0&&high.discount===0.01)
 }else{
  const reconciles=s=>Math.round((s.subtotal+(s.lineRoundingAdjustment??0)+s.shipping-s.discount+s.otherCharge)*100)===Math.round(s.total*100)
  check('positive one-poisha between printed lines and order total is rounding only, not a fee',low.lineRoundingAdjustment===0.01&&low.subtotal===24.04&&low.total===24.05&&low.otherCharge===0&&low.discount===0&&reconciles(low),{subtotal:low.subtotal,total:low.total,rounding:low.lineRoundingAdjustment,discount:low.discount,other:low.otherCharge})
  check('negative one-poisha is rounding only, not an invented promotional discount',high.lineRoundingAdjustment===-0.01&&high.subtotal===5.02&&high.total===5.01&&high.otherCharge===0&&high.discount===0&&reconciles(high))
  const doc=await buyer('/api/invoices/'+lower.id),history=await buyer('/api/orders/'+lower.id+'/invoices'),ss=await at(seller,lower.id)
  check('receipt, invoice, invoice history detail and seller shipment statement agree',doc.s===200&&history.s===200&&[doc.d,history.d.currentInvoice,ss].every(s=>s.lineRoundingAdjustment===0.01&&s.subtotal===24.04&&s.total===24.05&&s.otherCharge===0&&s.discount===0&&reconciles(s)))
  const campaign=await seller('/api/supplier/promotions',{name:'Synthetic one-taka discount',type:'fixed',value:1,productIds:[one.id,two.id],usageLimit:1,isActive:true,validFrom:new Date(Date.now()-60000).toISOString(),validUntil:new Date(Date.now()+86400000).toISOString()});assert.equal(campaign.s,201,JSON.stringify(campaign.j))
  const promoted=await request(1.20),cs=await at(buyer,promoted.id),sellerCampaign=await at(seller,promoted.id)
  check('real one-taka seller-funded campaign remains distinct from 0.01 line rounding for the buyer and funding supplier',promoted.receipt.data.promotionApplied.discount===1&&cs.lineRoundingAdjustment===0.01&&cs.discount===1&&cs.total===23.05&&reconciles(cs)&&sellerCampaign.lineRoundingAdjustment===0.01&&sellerCampaign.discount===1&&sellerCampaign.total===23.05)
  const historical=await db.orders.findUniqueOrThrow({where:{id:lower.id},select:{financialSnapshot:true,checkoutReceipt:true,totalAmount:true}})
  const historicalLines=await db.orderItems.findMany({where:{subOrder:{orderId:lower.id}},orderBy:{id:'asc'}}),replay=await buyer('/api/orders',lower.payload,'POST',{'Idempotency-Key':lower.key})
  await at(buyer,lower.id)
  const after=await db.orders.findUniqueOrThrow({where:{id:lower.id},select:{financialSnapshot:true,checkoutReceipt:true,totalAmount:true}})
  check('statement reads and retry leave the actual historical checkout acknowledgement, financial snapshot, charge and original raw item rows untouched',replay.s===200&&replay.d.orderId===lower.id&&replay.d.totalAmount===24.05&&JSON.stringify(after)===JSON.stringify(historical)&&JSON.stringify(historicalLines)===JSON.stringify(await db.orderItems.findMany({where:{subOrder:{orderId:lower.id}},orderBy:{id:'asc'}})))
  const exact=await request(1,[one.id,two.id]),exactStatement=await at(buyer,exact.id);check('whole lines with no display discrepancy produce exact zero adjustment',exactStatement.lineRoundingAdjustment===0&&exactStatement.total===20.04&&reconciles(exactStatement))
  await db.orders.update({where:{id:exact.id},data:{financialSnapshot:null}})
  const legacy=await at(buyer,exact.id);check('an order without its original snapshot is not credited with verified original line arithmetic',legacy.lineRoundingAdjustment===null&&legacy.snapshotStatus==='legacy_current_record'&&legacy.total===20.04)
  const doubtful=await request(1.20);const record=await db.orders.findUniqueOrThrow({where:{id:doubtful.id}}),snap=JSON.parse(record.financialSnapshot)
  snap.shipments[0].items[0].total+=0.08;await db.orders.update({where:{id:doubtful.id},data:{financialSnapshot:JSON.stringify(snap)}})
  check('inconsistent stored fixture evidence does not invent a rounding attribution',(await at(buyer,doubtful.id)).lineRoundingAdjustment===null)
 }
 console.log(checks.length+' wholesale statement arithmetic cases passed.')
}catch(e){console.error(e);process.exitCode=1}finally{await db.$disconnect()}
