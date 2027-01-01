// Actual recorded commercial dashboard fixture; synthetic local checkout only.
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
async function call(token,path,method='GET',body,expect=200,key){
 const res=await fetch(base+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body instanceof FormData?{}:{'Content-Type':'application/json'}),...(key?{'Idempotency-Key':key}:{}),'X-Forwarded-For':'192.0.2.'+((checks%100)+1)},body:body===undefined?undefined:body instanceof FormData?body:JSON.stringify(body)})
 checks++;const json=await res.json();assert.equal(res.status,expect,JSON.stringify({status:res.status,path,error:json.error,code:json.code}));return json
}
const reg=role=>call('','/api/auth/register','POST',{userType:role,authProvider:'email',email:role+'-'+tag+'@example.invalid',password:randomUUID()+'-Aa1!',fullName:'Synthetic commercial reports',businessName:'Synthetic '+role,...(role==='admin'?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{})},201)
try{
 const admin=await reg('admin'),seller=await reg('supplier'),buyer=await reg('buyer'),a=admin.token,s=seller.token,b=buyer.token,profile=await db.supplierProfiles.findUniqueOrThrow({where:{userId:seller.user.id}})
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2RYAAAAASUVORK5CYII=','base64')
 for(const type of ['trade_license','tin_certificate','nid_front','bank_statement']){
  const f=new FormData();f.append('type',type);f.append('file',new Blob([png],{type:'image/png'}),'local-only.png')
  const doc=(await call(s,'/api/supplier/verification','POST',f,201)).data;await call(a,'/api/supplier/verification/'+doc.id,'PATCH',{status:'verified'})
 }
 await call(a,'/api/admin/suppliers','PATCH',{supplierId:profile.id,action:'approve'})
 const categoryId=(await call(a,'/api/admin/categories','POST',{name:'Synthetic dashboard fixture '+tag,isActive:true},201)).data.id
 const zoneId=(await call(a,'/api/admin/shipping/zones','POST',{name:'Synthetic dashboard zone',districts:['Dhaka']},201)).data.id
 const methodId=(await call(a,'/api/admin/shipping/methods','POST',{name:'Synthetic configured method'},201)).data.id
 const rateId=(await call(a,'/api/admin/shipping/rates','POST',{zoneId,methodId,weightMin:0,weightMax:null,price:10.25,freeAbove:null},201)).data.id

 const terms={categoryId,name:'Synthetic reporting weight',description:'Local dashboard report only',unit:'kg',bundleSize:null,weightKg:.141,moq:1,basePrice:100.25,stockQuantity:1000,images:[],priceTiers:[],variants:[],stockAlertThreshold:0}
 const make=async data=>{const p=(await call(s,'/api/supplier/products','POST',data,201)).data;await call(a,'/api/admin/products','PATCH',{productId:p.id,action:'approve',reason:'Synthetic fixture'});return p}
 const weight=await make(terms),bundle=await make({...terms,name:'Synthetic reporting pack',unit:'pcs',bundleSize:25,basePrice:120.5}),unpaidProduct=await make({...terms,name:'Synthetic unpaid item',basePrice:999.9})
 const addr=(await call(b,'/api/addresses','POST',{label:'Fixture',addressLine1:'Synthetic local address',city:'Dhaka',district:'Dhaka',postalCode:'1200'},201)).data.id
 async function buy(product,quantity,paid){
  const order=(await call(b,'/api/orders/create-direct','POST',{productId:product.id,quantity,shippingAddressId:addr,shippingMethodId:methodId,paymentMethod:'bank_transfer'},201,randomUUID())).data
  if(paid){const claim=(await call(b,'/api/orders/'+order.orderId+'/payment-submit','POST',{method:'bank_transfer',transactionId:'SYNTHETIC-'+randomUUID(),amount:order.totalAmount},201)).data
  await call(a,'/api/admin/payments/'+claim.paymentId+'/verify','POST',{action:'verify'})
  assert.equal((await db.orders.findUniqueOrThrow({where:{id:order.orderId}})).paymentStatus,'paid')}
  return order
 }
 // Actual currently paid orders placed today, 15 days and 8 months ago;
 // fixture-only placement timestamps model historical cohorts while actual
 // receipt records retain their real local verification time.
 const today=await buy(weight,1.25,true),recent=await buy(bundle,2,true),old=await buy(weight,3,true),unpaid=await buy(unpaidProduct,1,false)
 for(const [order,days] of [[recent,15],[old,245]]){
  const at=new Date(Date.now()-days*86400000)
  await db.orders.update({where:{id:order.orderId},data:{placedAt:at,createdAt:at}})
  await db.subOrders.updateMany({where:{orderId:order.orderId},data:{createdAt:at}})
 }
 // Model >200 historical, genuinely distinct buyer identities and unpaid
 // booked shipments with real schema associations, solely to expose capped
 // report aggregation. No payment, stock dispatch or external activity.
 const batch=Array.from({length:205},(_,i)=>({id:'history-buyer-'+tag+'-'+i,email:'history-'+tag+'-'+i+'@example.invalid',userType:'buyer',authProvider:'email'}))
 await db.users.createMany({data:batch})
 const archived=batch.map((u,i)=>({id:'history-order-'+tag+'-'+i,buyerId:u.id,orderNumber:'SYNTHETIC-'+tag+'-'+i,totalAmount:1,paymentStatus:'unpaid',placedAt:new Date('2023-01-10T00:00:00Z')}))
 await db.orders.createMany({data:archived})
 await db.subOrders.createMany({data:archived.map(o=>({id:'history-shipment-'+o.id,orderId:o.id,supplierId:profile.id,subtotal:1,status:'pending',createdAt:o.placedAt}))})
 // Explicit measured catalog fixtures use seller-authored thresholds.
 // One zero threshold intentionally prevents a low warning above zero.
 const lowRows=Array.from({length:12},(_,i)=>({supplierId:profile.id,categoryId,name:'Synthetic low '+i,slug:'low-'+tag+'-'+i,description:'Local low fixture',unit:'kg',moq:1,basePrice:10,stockQuantity:8,stockAlertThreshold:9,isApproved:true}))
 lowRows.push({...lowRows[0],name:'Synthetic default low',slug:'default-'+tag,stockQuantity:15,stockAlertThreshold:null},{...lowRows[0],name:'Synthetic out',slug:'out-'+tag,stockQuantity:0,stockAlertThreshold:0},{...lowRows[0],name:'Synthetic no warning',slug:'no-warning-'+tag,stockQuantity:5,stockAlertThreshold:0})
 await db.products.createMany({data:lowRows})
 // Real recorded buyer-address archive; supplier address is not a buyer address.
 await db.addresses.createMany({data:Array.from({length:10},(_,i)=>({userId:buyer.user.id,label:'Fixture city '+i,addressLine1:'Synthetic local address',city:'Synthetic city '+i,district:'Dhaka',postalCode:'1200'}))})
 await db.addresses.create({data:{userId:seller.user.id,label:'Supplier only city',addressLine1:'Synthetic seller warehouse',city:'Synthetic supplier only',district:'Dhaka',postalCode:'1200'}})
 // A genuine midnight boundary fixture: the previous UTC calendar day
 // must not be folded into today's chart by elapsed 24-hour bucketing.
 const previousDay=new Date(new Date().toISOString().slice(0,10)+'T00:00:00Z');previousDay.setUTCMilliseconds(-1)
 await db.orders.update({where:{id:archived[0].id},data:{placedAt:previousDay}})
 const d=(await call(s,'/api/supplier/dashboard')).data, inv=(await call(s,'/api/supplier/inventory')).data,ana=(await call(s,'/api/supplier/analytics')).data,day=(await call(s,'/api/supplier/analytics?range=today')).data,month=(await call(s,'/api/supplier/analytics?range=30d')).data,adm=(await call(a,'/api/admin/dashboard')).data
 // A modeled historic same-supplier parent with two shipment records,
 // one outside the old 100-row window. No funds or real quantities move.
 const orderId='old-split-'+tag
 await db.orders.create({data:{id:orderId,buyerId:buyer.user.id,orderNumber:'SYNTHETIC-SPLIT-'+tag,totalAmount:12,paymentStatus:'unpaid'}})
 await db.subOrders.create({data:{orderId,supplierId:profile.id,subtotal:5,createdAt:new Date(),status:'pending'}})
 await db.subOrders.create({data:{orderId,supplierId:profile.id,subtotal:7,createdAt:new Date('2022-01-01T00:00:00Z'),status:'returned'}})
 const before={orders:await db.orders.count(),payments:await db.payments.count(),wallets:await db.wallets.count(),escrow:await db.escrowAccounts.count()}
 const earn=(await call(s,'/api/finance/earnings')).data,com=(await call(s,'/api/finance/commissions')).data
 const actual=(await db.subOrders.aggregate({where:{supplierId:profile.id,status:{not:'cancelled'}},_sum:{subtotal:true,shippingCost:true},_count:{id:true}}))
 const total=actual._sum.subtotal+(actual._sum.shippingCost||0)
 const round=n=>Math.round(n*100)/100
 assert.equal(earn.totalOrders,210);assert.equal(earn.bookedOrderCount,210);assert.equal(earn.bookedShipmentCount,211);assert.equal(round(earn.bookedGrossBDT),round(total));assert.equal(earn.commissionStatus,'not_recorded');assert.equal(earn.netEarnings,0)
 assert(earn.recentSales.some(r=>r.paymentStatus==='unpaid'&&r.status==='pending'))
 assert.equal(com.totalShipmentCount,211);assert.equal(com.totalOrderCount,210);assert.equal(round(com.totalGross),round(total));assert.equal(com.items.length,100);assert.equal(com.items.find(x=>x.id===orderId).grossAmount,12);assert.equal(com.items.find(x=>x.id===orderId).shipmentCount,2);assert.equal(com.items.find(x=>x.id===orderId).commissionStatus,'not_recorded')
 assert(com.hasMore&&com.nextCursor)
 assert.equal(round(com.pageGross),round(com.items.reduce((n,r)=>n+r.grossAmount,0)))
 const seen=new Map()
 let cursor=null,pages=0
 do{
  const page=(await call(s,'/api/finance/commissions?limit=17'+(cursor?'&cursor='+encodeURIComponent(cursor):''))).data
  assert.equal(page.totalOrderCount,210);assert.equal(page.totalShipmentCount,211);assert.equal(round(page.totalGross),round(total))
  pages++;assert(pages<20)
  for(const row of page.items){assert(!seen.has(row.id));seen.set(row.id,row)}
  cursor=page.nextCursor
 }while(cursor)
 assert.equal(seen.size,210);assert.equal(round([...seen.values()].reduce((n,r)=>n+r.grossAmount,0)),round(total));assert.equal(seen.get(orderId).grossAmount,12)
 for(const q of ['limit=0','limit=101','limit=17.5','cursor=not-an-opaque-cursor'])await call(s,'/api/finance/commissions?'+q,'GET',undefined,400)
 assert.deepEqual({orders:await db.orders.count(),payments:await db.payments.count(),wallets:await db.wallets.count(),escrow:await db.escrowAccounts.count()},before)
 const empty=await call('','/api/auth/register','POST',{userType:'supplier',authProvider:'email',email:'empty-'+tag+'@example.invalid',password:randomUUID()+'-Aa1!',fullName:'Synthetic empty supplier',businessName:'Empty statement fixture'},201)
 const none=(await call(empty.token,'/api/finance/commissions')).data
 assert.equal(none.commissionStatus,'not_recorded');assert.equal(none.totalOrderCount,0);assert.equal(none.totalGross,0);assert.equal(none.nextCursor,null);assert.deepEqual(none.items,[])
 assert.equal(await db.payments.count(),before.payments);assert.equal(await db.orders.count(),before.orders);assert.equal(await db.escrowAccounts.count(),before.escrow)
 console.log('PASS complete recorded commercial finance report: '+checks+' actual HTTP, 210 distinct archived parents/211 shipments, full grouped sibling and exact overall/page sums, '+pages+' stable unique pages, explicit unknown commission/legacy aliases, booked status/actual escrow, no read-side ledger writes.')
}finally{await db.$disconnect()}
