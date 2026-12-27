// Actual configured shipping quote consent; no real payment or dispatch.
// Disposable SQLite, private KYC and exact loopback only.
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
async function call(token,path,method='GET',body,expect=200,key,raw=false){
 const res=await fetch(base+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body instanceof FormData?{}:{'Content-Type':'application/json'}),...(key?{'Idempotency-Key':key}:{}),'X-Forwarded-For':'192.0.2.'+((checks%100)+1)},body:body===undefined?undefined:body instanceof FormData?body:raw?body:JSON.stringify(body)})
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
 const rateId=(await call(a,'/api/admin/shipping/rates','POST',{zoneId,methodId,weightMin:0,weightMax:null,price:10.25,freeAbove:null},201)).data.id
 const make=async(name,unitPrice,moq=1,stockQuantity=30,priceTiers=[])=>{const p=(await call(s,'/api/supplier/products','POST',{name,categoryId,description:'Synthetic measured bundle',unit:'pcs',bundleSize:25,weightKg:.141,moq,basePrice:unitPrice,stockQuantity,images:[],priceTiers,variants:[]},201)).data;await call(a,'/api/admin/products','PATCH',{productId:p.id,action:'approve',reason:'Synthetic'});return p}
 const p=await make('Synthetic quote consent direct',100),p2=await make('Synthetic quote consent selected',200)
 const poolProduct=await make('Synthetic recorded conditional price',100)
 const addr=(await call(b,'/api/addresses','POST',{label:'Fixture',addressLine1:'Synthetic local address',city:'Dhaka',district:'Dhaka',postalCode:'1200'},201)).data.id
 const q=(weight,subtotal)=>call('','/api/shipping/quote?'+new URLSearchParams({district:'Dhaka',weightKg:String(weight),subtotal:String(subtotal)}))
 const edit=body=>call(a,'/api/admin/shipping/rates/'+rateId,'PATCH',body)
 const counts=async()=>({orders:await db.orders.count(),payments:await db.payments.count(),audits:await db.auditLogs.count({where:{action:'shipping_selected'}}),poolAudits:await db.auditLogs.count({where:{action:'historical_group_price_applied'}}),stock:await db.products.findMany({orderBy:{id:'asc'},select:{id:true,stockQuantity:true,inventoryRevision:true}})})
 const changed=(j,supplierId,expected,current)=>{assert.equal(j.code,'SHIPPING_QUOTE_CHANGED');assert.equal(j.supplierId,supplierId);assert.equal(j.methodId,methodId);assert.equal(j.expectedPrice,expected);if(current===null)assert.equal(j.currentQuote,null);else {assert.equal(j.currentQuote.price,current);assert.equal(j.currentQuote.methodId,methodId)}}
 const directPayload={productId:p.id,quantity:1,shippingAddressId:addr,paymentMethod:'bank_transfer',shippingMethodId:methodId}
 const direct=(payload,status,key=randomUUID(),raw=false)=>call(b,'/api/orders/create-direct','POST',payload,status,key,raw)
 const selected=(payload,status,key=randomUUID(),raw=false)=>call(b,'/api/orders','POST',payload,status,key,raw)
 async function cartPayload(lines,choices){
  const cartItemIds=[]
  for(const line of lines)cartItemIds.push((await call(b,'/api/cart','POST',line,201)).data.id)
  return {items:lines,cartItemIds,shippingAddressId:addr,paymentMethod:'bank_transfer',shippingChoices:choices}
 }
 const before=(await q(.141,100)).data[0];assert.equal(before.price,10.25)
 const lines=[{productId:p.id,quantity:1},{productId:p2.id,quantity:1}]
 const staleCart=await cartPayload(lines,[{supplierId:profile.id,methodId,expectedPrice:before.price}])
 await edit({price:21.25});assert.equal((await q(.141,100)).data[0].price,21.25)
 const initial=await counts(),staleDirect={...directPayload,expectedShippingPrice:before.price}
 const directConflict=await direct(staleDirect,409),selectedConflict=await selected(staleCart,409)
 changed(directConflict,profile.id,10.25,21.25);changed(selectedConflict,profile.id,10.25,21.25)
 assert.deepEqual(await counts(),initial);assert.equal(await db.cartItems.count({where:{id:{in:staleCart.cartItemIds}}}),2)
 for(const invalid of [-1,21.251,'21.25',null])await direct({...directPayload,expectedShippingPrice:invalid},400)
 const malformed=JSON.stringify({...directPayload,expectedShippingPrice:21.25}).replace('"expectedShippingPrice":21.25','"expectedShippingPrice":21.25000000000000001')
 await direct(malformed,400,randomUUID(),true)
 const malformedChoice=JSON.stringify({...staleCart,shippingChoices:[{supplierId:profile.id,methodId,expectedPrice:21.25}]}).replace('"expectedPrice":21.25','"expectedPrice":21.25000000000000001')
 await selected(malformedChoice,400,randomUUID(),true)
 const {shippingMethodId,...unselected}=directPayload;await direct({...unselected,expectedShippingPrice:0,acceptSeparateShipping:true},400)
 assert.deepEqual(await counts(),initial)
 const directKey=randomUUID(),newDirect={...directPayload,expectedShippingPrice:directConflict.currentQuote.price}
 const acceptedDirect=(await direct(newDirect,201,directKey)).data
 assert.equal(acceptedDirect.shippingFee,21.25);assert.equal(acceptedDirect.totalAmount,121.25)
 const selectedKey=randomUUID(),newSelected={...staleCart,shippingChoices:[{supplierId:profile.id,methodId,expectedPrice:selectedConflict.currentQuote.price}]}
 const acceptedSelected=(await selected(newSelected,201,selectedKey)).data
 assert.equal(acceptedSelected.shippingFee,21.25);assert.equal(acceptedSelected.totalAmount,321.25)
 assert.equal(await db.cartItems.count({where:{id:{in:staleCart.cartItemIds}}}),0)
 await edit({price:31.25})
 assert.deepEqual((await direct(newDirect,200,directKey)).data,acceptedDirect)
 assert.deepEqual((await selected(newSelected,200,selectedKey)).data,acceptedSelected)
 await direct({...newDirect,expectedShippingPrice:31.25},409,directKey)
 await selected({...newSelected,shippingChoices:[{supplierId:profile.id,methodId,expectedPrice:31.25}]},409,selectedKey)
 // Omitted fields intentionally keep the established legacy contract.
 const legacy=(await direct(directPayload,201)).data;assert.equal(legacy.shippingFee,31.25)
 await edit({freeAbove:0})
 const beforeZero=await counts()
 changed(await direct({...directPayload,expectedShippingPrice:31.25},409),profile.id,31.25,0)
 assert.deepEqual(await counts(),beforeZero)
 assert.equal((await direct({...directPayload,expectedShippingPrice:0},201)).data.shippingFee,0)
 const zeroCart=await cartPayload([{productId:p.id,quantity:1}],[{supplierId:profile.id,methodId,expectedPrice:0}])
 assert.equal((await selected(zeroCart,201)).data.shippingFee,0)
 await edit({freeAbove:null,weightMin:10})
 const beforeUnavailable=await counts()
 changed(await direct({...directPayload,expectedShippingPrice:31.25},409),profile.id,31.25,null)
 assert.deepEqual(await counts(),beforeUnavailable)
 await edit({weightMin:0,freeAbove:100})
 // Previous completed price commitment: public ordinary estimate is free at
 // 100 BDT; authoritative existing net amount after its recorded discount
 // is 90 BDT. A conflict must roll back its attempted consumption and give
 // the authenticated buyer the current actual quote to explicitly reaccept.
 const historical=await db.groupBuyCampaigns.create({data:{productId:poolProduct.id,title:'Synthetic prior price commitment',targetQty:1,currentQty:1,originalPrice:100,discountedPrice:90,status:'completed',expiresAt:new Date(Date.now()-60000)}})
 const participant=await db.groupBuyParticipants.create({data:{campaignId:historical.id,userId:buyer.user.id,quantity:1,status:'joined'}})
 assert.equal((await q(.141,100)).data[0].price,0)
 const beforePool=await counts(),poolPayload={...directPayload,productId:poolProduct.id,expectedShippingPrice:0}
 const poolConflict=await direct(poolPayload,409)
 changed(poolConflict,profile.id,0,31.25)
 assert.equal((await db.groupBuyParticipants.findUniqueOrThrow({where:{id:participant.id}})).redeemedQty,0)
 assert.deepEqual(await counts(),beforePool)
 const poolConfirmed=(await direct({...poolPayload,expectedShippingPrice:poolConflict.currentQuote.price},201)).data
 assert.equal(poolConfirmed.shippingFee,31.25);assert.equal(poolConfirmed.totalAmount,121.25)
 assert.equal((await db.groupBuyParticipants.findUniqueOrThrow({where:{id:participant.id}})).redeemedQty,1)
 assert.deepEqual(await db.groupBuyCampaigns.findUniqueOrThrow({where:{id:historical.id}}),historical)
 await edit({freeAbove:null})
 // Ordinary strict newly created 1000 MOQ and current exact tier/merge
 // contract also remain unchanged by reviewed shipping-fee support.
 const jute=await make('Synthetic bulk fiber listing',50,1000,3000,[{minQty:1000,maxQty:1999,pricePerUnit:40},{minQty:2000,pricePerUnit:35}])
 const firstLine=(await call(b,'/api/cart','POST',{productId:jute.id,quantity:1000},201)).data
 const cartRead=async()=>{const data=(await call(b,'/api/cart')).data;return data.suppliers.flatMap(x=>x.items).find(x=>x.id===firstLine.id)}
 const exactLine=await cartRead();assert.equal(exactLine.quantity,1000);assert.equal(exactLine.unitPrice,40);assert.equal(exactLine.totalPrice,40000)
 const merged=(await call(b,'/api/cart','POST',{productId:jute.id,quantity:1000})).data
 const mergedLine=await cartRead();assert.equal(merged.id,firstLine.id);assert.equal(mergedLine.quantity,2000);assert.equal(mergedLine.unitPrice,35);assert.equal(mergedLine.totalPrice,70000)
 // Two supplier choices: reject any stale expected fee as a whole, even
 // after another supplier's matching choice has been processed.
 const sellerB=await call('','/api/auth/register','POST',{userType:'supplier',authProvider:'email',email:'supplier-b-'+tag+'@example.invalid',password:randomUUID()+'-Aa1!',fullName:'Synthetic other supplier',businessName:'Synthetic other supplier'},201)
 const profB=await db.supplierProfiles.findUniqueOrThrow({where:{userId:sellerB.user.id}})
 for(const type of ['trade_license','tin_certificate','nid_front','bank_statement']){
  const f=new FormData();f.append('type',type);f.append('file',new Blob([png],{type:'image/png'}),'local-only.png')
  const doc=(await call(sellerB.token,'/api/supplier/verification','POST',f,201)).data;await call(a,'/api/supplier/verification/'+doc.id,'PATCH',{status:'verified'})
 }
 await call(a,'/api/admin/suppliers','PATCH',{supplierId:profB.id,action:'approve'})
 const productB=(await call(sellerB.token,'/api/supplier/products','POST',{name:'Synthetic other supplier goods',description:'Synthetic measured unit',categoryId,unit:'pcs',weightKg:.141,moq:1,basePrice:50,stockQuantity:30,images:[],priceTiers:[],variants:[]},201)).data
 await call(a,'/api/admin/products','PATCH',{productId:productB.id,action:'approve',reason:'Synthetic'})
 const split=await cartPayload([{productId:p.id,quantity:1},{productId:productB.id,quantity:1}],[{supplierId:profile.id,methodId,expectedPrice:31.25},{supplierId:profB.id,methodId,expectedPrice:21.25}])
 const beforeSplit=await counts()
 const splitConflict=await selected(split,409);changed(splitConflict,profB.id,21.25,31.25)
 assert.deepEqual(await counts(),beforeSplit);assert.equal(await db.cartItems.count({where:{id:{in:split.cartItemIds}}}),2)
 const splitAccepted=(await selected({...split,shippingChoices:split.shippingChoices.map(x=>({...x,expectedPrice:31.25}))},201)).data
 assert.equal(splitAccepted.shippingFee,62.5);assert.equal(splitAccepted.totalAmount,212.5)
 assert.equal(await db.subOrders.count({where:{orderId:splitAccepted.orderId,shippingCost:31.25}}),2)
 assert.equal(await db.orders.count(),7);assert.equal(await db.payments.count({where:{status:'success'}}),0)
 console.log('PASS authoritative reviewed shipping charge: '+checks+' actual HTTP calls; stale direct/selected/second supplier and old entitlement mismatches roll back, exact raw digits, explicit zero/current method unavailable, revised fee selection, duplicate receipt/no new charge, legacy omitted and untouched bulk MOQ/tier/cart merge. No successful payment')
}finally{await db.$disconnect()}
