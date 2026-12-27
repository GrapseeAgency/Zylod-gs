// Actual local checkout proof of exact purchased-unit shipping weight.
// Disposable SQLite, private KYC, and loopback only. No external dispatch/payments.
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
 await call(a,'/api/admin/shipping/rates','POST',{zoneId,methodId,weightMin:0,weightMax:.423,price:10.25},201)
 await call(a,'/api/admin/shipping/rates','POST',{zoneId,methodId,weightMin:.423,weightMax:null,price:21.25},201)
 const make=async(name,weightKg,moq=1,stockQuantity=20)=>{const p=(await call(s,'/api/supplier/products','POST',{name,categoryId,description:'Synthetic measured bundle',unit:'pcs',bundleSize:25,weightKg,moq,basePrice:100,stockQuantity,images:[],priceTiers:[],variants:[]},201)).data;await call(a,'/api/admin/products','PATCH',{productId:p.id,action:'approve',reason:'Synthetic'});return p}
 const p=await make('Synthetic weighted bundle A',.141),p2=await make('Synthetic weighted bundle B',.141)
 const legacy=await make('Synthetic historical weight',.141),missing=await make('Synthetic missing weight',null)
 const small=await make('Synthetic measured fractional unit',.001,.01),heavy=await make('Synthetic large shipment',10_000)
 const fractional=await make('Synthetic fractional purchased bundle',1.7,.01)
 // In a previously reproduced pre-guard catalog, a positive sub-gram entry
 // normalized to zero. Represent that existing historical state only in this
 // disposable DB; fresh catalog writes no longer allow it.
 await db.products.update({where:{id:legacy.id},data:{weightKg:0}})
 const addr=(await call(b,'/api/addresses','POST',{label:'Fixture',addressLine1:'Synthetic local address',city:'Dhaka',district:'Dhaka',postalCode:'1200'},201)).data.id
 const q=weight=>call('','/api/shipping/quote?'+new URLSearchParams({district:'Dhaka',weightKg:String(weight),subtotal:'300'}))
 assert.equal((await q(.42299)).data[0].price,10.25)
 assert.equal((await q(.423)).data[0].price,21.25)
 const directPayload={productId:p.id,quantity:3,shippingAddressId:addr,paymentMethod:'bank_transfer',shippingMethodId:methodId},key=randomUUID()
 const first=(await call(b,'/api/orders/create-direct','POST',directPayload,201,key)).data
 assert.equal(first.totalAmount,321.25);assert.equal(first.shippingFee,21.25)
 assert.deepEqual((await call(b,'/api/orders/create-direct','POST',directPayload,200,key)).data,first)
 const lines=[{productId:p.id,quantity:1},{productId:p2.id,quantity:2}],cartItemIds=[]
 for(const line of lines)cartItemIds.push((await call(b,'/api/cart','POST',line,201)).data.id)
 const group={items:lines,cartItemIds,shippingAddressId:addr,paymentMethod:'bank_transfer',shippingChoices:[{supplierId:profile.id,methodId}]}
 const selected=(await call(b,'/api/orders','POST',group,201,randomUUID())).data
 assert.equal(selected.totalAmount,321.25);assert.equal(selected.shippingFee,21.25)
 const subgram=(await call(b,'/api/orders/create-direct','POST',{...directPayload,productId:small.id,quantity:.01},201,randomUUID())).data
 assert.equal(subgram.shippingFee,10.25);assert.equal(subgram.totalAmount,11.25)
 const frac=(await call(b,'/api/orders/create-direct','POST',{...directPayload,productId:fractional.id,quantity:1.01},201,randomUUID())).data
 assert.equal(frac.shippingFee,21.25);assert.equal(frac.totalAmount,122.25)
 const expectWeights=[[first.orderId,.423,21.25],[selected.orderId,.423,21.25],[subgram.orderId,.00001,10.25],[frac.orderId,1.717,21.25]]
 for(const [orderId,weight,fee] of expectWeights){
  const sub=await db.subOrders.findFirstOrThrow({where:{orderId}});assert.equal(sub.shippingCost,fee)
  const event=await db.auditLogs.findFirstOrThrow({where:{entityId:sub.id,action:'shipping_selected'}});const recorded=JSON.parse(event.metadata)
  assert.equal(recorded.weightKg,weight);assert.equal(recorded.price,fee)
 }
 const oldStock=async id=>(await db.products.findUniqueOrThrow({where:{id}})).stockQuantity
 const count=await db.orders.count()
 const zeroStock=await oldStock(legacy.id)
 await call(b,'/api/orders/create-direct','POST',{...directPayload,productId:legacy.id,quantity:1},400,randomUUID())
 const invalidLine={productId:legacy.id,quantity:1},cart=(await call(b,'/api/cart','POST',invalidLine,201)).data
 const invalidCart={...group,items:[invalidLine],cartItemIds:[cart.id]}
 await call(b,'/api/orders','POST',invalidCart,400,randomUUID())
 assert.equal(await oldStock(legacy.id),zeroStock);assert(await db.cartItems.findUnique({where:{id:cart.id}}))
 // An old off-grid stored measurement is also unavailable for a new quote.
 await db.products.update({where:{id:legacy.id},data:{weightKg:.1411}})
 await call(b,'/api/orders/create-direct','POST',{...directPayload,productId:legacy.id,quantity:1},400,randomUUID())
 await call(b,'/api/orders/create-direct','POST',{...directPayload,productId:missing.id,quantity:1},400,randomUUID())
 // Order weight exceeds the existing quote rail's published supported ceiling.
 await call(b,'/api/orders/create-direct','POST',{...directPayload,productId:heavy.id,quantity:11},400,randomUUID())
 assert.equal(await db.orders.count(),count);assert.equal(await oldStock(legacy.id),zeroStock)
 const {shippingChoices,...separate}=invalidCart
 await call(b,'/api/orders','POST',separate,400,randomUUID())
 const unquoted=(await call(b,'/api/orders','POST',{...separate,acceptSeparateShipping:true},201,randomUUID())).data
 assert.equal(unquoted.totalAmount,100);assert.equal(unquoted.shippingFee,0)
 const unquotedSub=await db.subOrders.findFirstOrThrow({where:{orderId:unquoted.orderId}});assert.equal(unquotedSub.shippingCost,null);assert.equal(unquotedSub.shippingMethodId,null)
 assert.equal(await db.auditLogs.count({where:{entityId:unquotedSub.id,action:'shipping_selected'}}),0)
 assert.equal(await oldStock(legacy.id),zeroStock-1);assert.equal(await db.orders.count(),count+1)
 assert.equal(await db.payments.count({where:{status:'success'}}),0)
 console.log('PASS exact shipment weight: '+checks+' actual HTTP calls, adjacent measured pack rate on Buy Now and selected cart, sub-gram and exact 5dp multiplication, historical unusable/missing or quote-ceiling shipment refused without stock change, explicit separate agreement recorded unquoted, prior receipt once. No successful payment or dispatch.')
}finally{await db.$disconnect()}
