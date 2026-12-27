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
 const round=n=>Math.round(n*100)/100
 const eligible=await db.subOrders.findMany({where:{supplierId:profile.id,status:{notIn:['cancelled','returned']},order:{paymentStatus:'paid'}},include:{items:true}})
 const gross=rows=>rows.reduce((n,r)=>n+r.items.reduce((m,i)=>m+i.totalPrice,0),0)
 const booked=rows=>rows.reduce((n,r)=>n+r.subtotal+(r.shippingCost??0),0)
 assert.equal(eligible.length,3)
 const todayDate=new Date().toISOString().slice(0,10),todayRows=eligible.filter(o=>o.createdAt.toISOString().slice(0,10)===todayDate)
 const since=new Date(todayDate+'T00:00:00Z');since.setUTCDate(since.getUTCDate()-29)
 const monthRows=eligible.filter(o=>o.createdAt>=since)
 assert.equal(todayRows.length,1);assert.equal(monthRows.length,2)
 assert.equal(ana.period.range,'all');assert.equal(day.period.range,'today');assert.equal(day.period.timezone,'UTC')
 assert.equal(ana.overview.grossPaidLineValueBDT,round(gross(eligible)));assert.equal(day.overview.grossPaidLineValueBDT,round(gross(todayRows)));assert.equal(month.overview.grossPaidLineValueBDT,round(gross(monthRows)))
 assert.equal(ana.overview.totalOrders,3);assert.equal(day.overview.totalOrders,1);assert.equal(month.overview.totalOrders,2)
 assert.equal(ana.overview.lineCount,3)
 const bases=ana.overview.quantitySummary.groups
 assert(bases.some(g=>g.baseUnit==='kg'&&g.bundleSize===null&&g.quantity==='4.25'))
 assert(bases.some(g=>g.baseUnit==='pcs'&&g.bundleSize===25&&g.quantity==='2'))
 assert.equal(ana.overview.quantitySummary.unaggregatedLineCount,0)
 assert.equal(ana.overview.conversionRate,null);assert.equal(ana.overview.pageViews,null)
 assert(!ana.topProducts.some(p=>p.id===unpaidProduct.id))
 assert(!d.productPerformance.some(p=>p.id===unpaidProduct.id))
 assert.equal(d.stats.grossPaidBookedBDT,booked(eligible))
 assert.equal(d.stats.sixMonthPaidBookedBDT,booked(eligible.filter(o=>o.createdAt>=new Date(Date.UTC(new Date().getUTCFullYear(),new Date().getUTCMonth()-5,1)))))
 assert.equal(round(d.monthlyRevenue.reduce((n,p)=>n+p.revenue,0)),round(d.stats.sixMonthPaidBookedBDT))
 assert.equal(d.stats.lowStockCount,13);assert.equal(d.stats.lowStockCount,inv.summary.lowStockCount);assert.equal(d.stats.outOfStockCount,1);assert.equal(d.stats.inventoryAlertCount,14)
 assert.equal(d.inventoryAlerts.length,10);assert.equal(d.inventoryAlerts[0].severity,'critical');assert.equal(d.inventoryAlerts[0].threshold,0);assert(d.inventoryAlerts.slice(1).every(p=>p.threshold===9))
 assert.equal(d.stats.totalBuyers,206);assert.equal(d.customerInsights.singleOrderBuyers,205);assert.equal(d.customerInsights.repeatBuyers,1)
 assert.equal(d.customerInsights.distinctBookedOrders,209);assert.equal(d.customerInsights.addressedOrderCount,4);assert.equal(d.customerInsights.topRegions[0].percentage,100)
 const customDate=new Date(Date.now()-15*86400000).toISOString().slice(0,10)
 const custom=(await call(s,'/api/supplier/analytics?range=custom&start='+customDate+'&end='+customDate)).data
 assert.equal(custom.period.startDate,customDate);assert.equal(custom.salesPerformance.length,1);assert.equal(custom.overview.totalOrders,1);assert.equal(custom.overview.grossPaidLineValueBDT,round(gross(eligible.filter(o=>o.createdAt.toISOString().slice(0,10)===customDate))))
 const week=(await call(s,'/api/supplier/analytics?range=7d')).data;assert.equal(week.salesPerformance.length,7);assert.equal(week.overview.totalOrders,1)
 for(const q of ['range=invalid','range=custom&start=2026-02-30&end=2026-03-02','range=custom&start=2026-03-02&end=2026-03-01','range=custom&start=2023-01-01&end=2026-01-01','range=today&start=2026-01-01'])await call(s,'/api/supplier/analytics?'+q,'GET',undefined,400)
 assert.equal(adm.buyerAddressCount,11);assert.equal(adm.reportTimezone,'UTC');assert.equal(adm.topRegions.length,8);assert(adm.topRegions.every(r=>r.region!=='Synthetic supplier only'&&r.addressCount===1&&r.percentage===9))
 const priorDay=previousDay.toISOString().slice(0,10),dateCount=await db.orders.count({where:{placedAt:{gte:new Date(priorDay+'T00:00:00Z'),lt:new Date(todayDate+'T00:00:00Z')}}})
 assert.equal(adm.orderVolumeChart.find(r=>r.date===priorDay).value,dateCount)
 assert.equal(adm.orderVolumeChart.find(r=>r.date===todayDate).value,2)
 assert.equal(adm.platformOverview.totalRevenueBDT,null)
 const actualVerified=(await db.payments.aggregate({where:{status:'success'},_sum:{amount:true}}))._sum.amount
 assert.equal(round(adm.platformOverview.verifiedGrossOrderReceiptsBDT),round(actualVerified))
 const perf=(await call(s,'/api/supplier/performance')).data
 assert.equal(perf.orders.ordersReceived,209);assert.equal(perf.orders.pendingShipment,209);assert.equal(perf.orders.ordersFulfilled,0);assert.equal(perf.funnel.impressions,null)
 const analytics=(await call(a,'/api/admin/analytics')).data
 assert.equal(analytics.counts.totalOrders,209);assert.equal(analytics.counts.ordersByFulfillmentStatus.pending,209);assert.equal(analytics.counts.totalRevenue,null)
 assert.equal(await db.payments.count({where:{status:'success'}}),3)
 console.log('PASS recorded commercial dashboards: '+checks+' actual HTTP, real current paid/unpaid reports and actual prior placement cohorts, exact purchase-basis groups, canonical low/out inventory count with uncapped totals, 205 archived buyer orders, UTC date range and calendar boundaries, actual buyer-address denominator, preserved verified receipts; synthetic only.')
}finally{await db.$disconnect()}
