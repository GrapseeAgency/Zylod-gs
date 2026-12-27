// Actual configured free-above threshold, not a change to order pricing policy.
// Disposable SQLite, KYC and loopback only; no external payment/dispatch.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {realpathSync} from 'node:fs'
import {dirname,isAbsolute,resolve} from 'node:path'
import {PrismaClient} from '@prisma/client'
const url=new URL(process.env.QA_BASE??'http://127.0.0.1:3147'),dbUrl=process.env.DATABASE_URL??'',privateDir=process.env.KYC_PRIVATE_DIR??''
const root=process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_TEMP?realpathSync(process.env.RUNNER_TEMP):'/tmp'
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!dbUrl.startsWith('file:/')||dbUrl!=='file:'+realpathSync(dbUrl.slice(5))||!dbUrl.slice(5).startsWith(root+'/')||!isAbsolute(privateDir)||!resolve(privateDir).startsWith(dirname(dbUrl.slice(5))+'/')||url.protocol!=='http:'||!['127.0.0.1','localhost'].includes(url.hostname)||url.pathname!=='/'||url.search||url.hash||url.username||url.password)throw Error('Disposable SQLite, private KYC and loopback only')
const base=url.origin,db=new PrismaClient(),tag=randomUUID().slice(0,8)
let checks=0
async function call(token,path,method='GET',body,expect=200,key){
 const res=await fetch(base+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body instanceof FormData?{}:{'Content-Type':'application/json'}),...(key?{'Idempotency-Key':key}:{}),'X-Forwarded-For':'192.0.2.'+((checks%100)+1)},body:body===undefined?undefined:body instanceof FormData?body:JSON.stringify(body)})
 checks++;const json=await res.json();assert.equal(res.status,expect,JSON.stringify({status:res.status,path,error:json.error,code:json.code}));return json
}
const reg=role=>call('','/api/auth/register','POST',{userType:role,authProvider:'email',email:role+'-'+tag+'@example.invalid',password:randomUUID()+'-Aa1!',fullName:'Synthetic shipping precision',businessName:'Synthetic '+role,...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})},201)
try{
 const admin=await reg('admin'),seller=await reg('supplier'),buyer=await reg('buyer'),a=admin.token,s=seller.token,b=buyer.token,profile=await db.supplierProfiles.findUniqueOrThrow({where:{userId:seller.user.id}})
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2RYAAAAASUVORK5CYII=','base64')
 for(const type of ['trade_license','tin_certificate','nid_front','bank_statement']){
  const f=new FormData();f.append('type',type);f.append('file',new Blob([png],{type:'image/png'}),'local-only.png')
  const doc=(await call(s,'/api/supplier/verification','POST',f,201)).data;await call(a,'/api/supplier/verification/'+doc.id,'PATCH',{status:'verified'})
 }
 await call(a,'/api/admin/suppliers','PATCH',{supplierId:profile.id,action:'approve'})
 const categoryId=(await call(a,'/api/admin/categories','POST',{name:'Synthetic weight fixture '+tag,isActive:true},201)).data.id
 const zoneId=(await call(a,'/api/admin/shipping/zones','POST',{name:'Synthetic weight zone',districts:['Dhaka']},201)).data.id
 const methodId=(await call(a,'/api/admin/shipping/methods','POST',{name:'Synthetic configured method'},201)).data.id
 await call(a,'/api/admin/shipping/rates','POST',{zoneId,methodId,weightMin:0,weightMax:null,price:5.25,freeAbove:.87},201)
 const make=async(name,unitPrice,moq=1,stockQuantity=20)=>{const p=(await call(s,'/api/supplier/products','POST',{name,categoryId,description:'Synthetic measured bundle',unit:'pcs',bundleSize:25,weightKg:.141,moq,basePrice:unitPrice,stockQuantity,images:[],priceTiers:[],variants:[]},201)).data;await call(a,'/api/admin/products','PATCH',{productId:p.id,action:'approve',reason:'Synthetic'});return p}
 const p=await make('Synthetic exact goods A',.29),p2=await make('Synthetic exact goods B',.29),adjacent=await make('Synthetic fractional threshold',.01,.01,500)
 const historical=await make('Synthetic historical off-grid price',.29)
 const poolProduct=await make('Synthetic historical price obligation',.29)
 const poolExact=await make('Synthetic historical exact net threshold',.34)
 const addr=(await call(b,'/api/addresses','POST',{label:'Fixture',addressLine1:'Synthetic local address',city:'Dhaka',district:'Dhaka',postalCode:'1200'},201)).data.id
 const q=subtotal=>call('','/api/shipping/quote?'+new URLSearchParams({district:'Dhaka',weightKg:'.423',subtotal:String(subtotal)}))
 for(const [amount,price] of [[.8699,5.25],[.87,0],[.8701,0]])assert.equal((await q(amount)).data[0].price,price)
 const directPayload={productId:p.id,quantity:3,shippingAddressId:addr,paymentMethod:'bank_transfer',shippingMethodId:methodId}
 const direct=async(productId,quantity,key=randomUUID())=>(await call(b,'/api/orders/create-direct','POST',{...directPayload,productId,quantity},201,key)).data
 const selected=async(lines,suppliers=[profile.id])=>{
  const cartItemIds=[]
  for(const line of lines)cartItemIds.push((await call(b,'/api/cart','POST',line,201)).data.id)
  return (await call(b,'/api/orders','POST',{items:lines,cartItemIds,shippingAddressId:addr,paymentMethod:'bank_transfer',shippingChoices:suppliers.map(supplierId=>({supplierId,methodId}))},201,randomUUID())).data
 }
 const key=randomUUID(),first=await direct(p.id,3,key)
 assert.equal(first.shippingFee,0);assert.equal(first.totalAmount,.87)
 assert.deepEqual((await call(b,'/api/orders/create-direct','POST',directPayload,200,key)).data,first)
 const exactCart=await selected([{productId:p.id,quantity:1},{productId:p2.id,quantity:2}]);assert.equal(exactCart.shippingFee,0);assert.equal(exactCart.totalAmount,.87)
 const below=await direct(adjacent.id,86.99),above=await direct(adjacent.id,87.01)
 assert.equal(below.totalAmount,6.12);assert.equal(below.shippingFee,5.25);assert.equal(above.totalAmount,.87);assert.equal(above.shippingFee,0)
 const belowCart=await selected([{productId:adjacent.id,quantity:86.99}]),aboveCart=await selected([{productId:adjacent.id,quantity:87.01}])
 assert.equal(belowCart.shippingFee,5.25);assert.equal(belowCart.totalAmount,6.12);assert.equal(aboveCart.shippingFee,0);assert.equal(aboveCart.totalAmount,.87)
 // Previous catalog price represented on this disposable DB only. Never
 // normalize an older off-grid listed price into a newly waived amount.
 await db.products.update({where:{id:historical.id},data:{basePrice:.28999}})
 const historicalOrder=await direct(historical.id,3);assert.equal(historicalOrder.shippingFee,5.25)
 assert.equal((await db.products.findUniqueOrThrow({where:{id:historical.id}})).basePrice,.28999)
 // Existing historical seller price commitments are used under the original
 // policy. Their already-recorded/reconciled minor-unit savings are applied
 // before the existing supplier free-above comparison, not ignored/repriced.
 async function oldPool(product,from,to){
  const pool=await db.groupBuyCampaigns.create({data:{productId:product.id,title:'Synthetic historical price commitment',targetQty:3,currentQty:3,discountedPrice:to,originalPrice:from,status:'completed',expiresAt:new Date(Date.now()-60000)}})
  const participant=await db.groupBuyParticipants.create({data:{campaignId:pool.id,userId:buyer.user.id,quantity:3,status:'joined'}})
  return {pool,participant}
 }
 const commitment=await oldPool(poolProduct,.29,.28)
 const netBelow=await direct(poolProduct.id,3)
 assert.equal(netBelow.shippingFee,5.25);assert.equal(netBelow.totalAmount,6.09);assert.equal((await db.groupBuyParticipants.findUniqueOrThrow({where:{id:commitment.participant.id}})).redeemedQty,3)
 const exactCommitment=await oldPool(poolExact,.34,.29)
 const netExact=await selected([{productId:poolExact.id,quantity:3}])
 assert.equal(netExact.shippingFee,0);assert.equal(netExact.totalAmount,.87);assert.equal((await db.groupBuyParticipants.findUniqueOrThrow({where:{id:exactCommitment.participant.id}})).redeemedQty,3)
 assert.deepEqual(await db.groupBuyCampaigns.findUniqueOrThrow({where:{id:commitment.pool.id}}),commitment.pool)
 assert.deepEqual(await db.groupBuyCampaigns.findUniqueOrThrow({where:{id:exactCommitment.pool.id}}),exactCommitment.pool)
 // Separate seller shipments use their own goods basis, never the whole
 // cart's subtotal for both free-above decisions.
 const sellerB=await call('','/api/auth/register','POST',{userType:'supplier',authProvider:'email',email:'supplier-b-'+tag+'@example.invalid',password:randomUUID()+'-Aa1!',fullName:'Synthetic other seller',businessName:'Synthetic other seller'},201)
 const profB=await db.supplierProfiles.findUniqueOrThrow({where:{userId:sellerB.user.id}})
 for(const type of ['trade_license','tin_certificate','nid_front','bank_statement']){
  const f=new FormData();f.append('type',type);f.append('file',new Blob([png],{type:'image/png'}),'local-only.png')
  const doc=(await call(sellerB.token,'/api/supplier/verification','POST',f,201)).data;await call(a,'/api/supplier/verification/'+doc.id,'PATCH',{status:'verified'})
 }
 await call(a,'/api/admin/suppliers','PATCH',{supplierId:profB.id,action:'approve'})
 const productB=(await call(sellerB.token,'/api/supplier/products','POST',{name:'Synthetic other vendor goods',categoryId,description:'Synthetic local threshold fixture',unit:'pcs',weightKg:.141,moq:1,basePrice:.43,stockQuantity:20,images:[],priceTiers:[],variants:[]},201)).data
 await call(a,'/api/admin/products','PATCH',{productId:productB.id,action:'approve',reason:'Synthetic'})
 const split=await selected([{productId:p.id,quantity:3},{productId:productB.id,quantity:2}],[profile.id,profB.id])
 assert.equal(split.shippingFee,5.25);assert.equal(split.totalAmount,6.98)
 const shipments=await db.subOrders.findMany({where:{orderId:split.orderId}});assert.equal(shipments.length,2)
 assert.equal(shipments.find(x=>x.supplierId===profile.id).shippingCost,0);assert.equal(shipments.find(x=>x.supplierId===profB.id).shippingCost,5.25)
 assert.equal(await db.orders.count(),10);assert.equal(await db.payments.count({where:{status:'success'}}),0)
 console.log('PASS exact configured free-above goods boundary: '+checks+' actual HTTP calls, direct/selected .87 exact, .8699 below and .8701 above, old off-grid preserved, current recorded historical pool savings unchanged, per-supplier threshold, same-key receipt and zero successful payments')
}finally{await db.$disconnect()}
