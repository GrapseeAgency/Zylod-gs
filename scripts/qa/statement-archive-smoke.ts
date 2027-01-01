// Run with Bun from the repository root. Creates its own disposable SQLite DB;
// reads the application's real Next handlers over loopback. No provider or live orders.
import assert from 'node:assert/strict'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
const emulator=process.argv.includes('--emulator')
let ready=false
const scratch=mkdtempSync(join(tmpdir(),'zylod-statement-archive-'))
process.env.DATABASE_URL='file:'+join(scratch,'records.sqlite')
execFileSync('node',['node_modules/prisma/build/index.js','db','push','--skip-generate'],{stdio:'pipe',env:{...process.env,DATABASE_URL:'file:'+join(scratch,'records.sqlite')}})
const [{db},{createSession},{NextRequest},archive,detail,{snapshotOrderFinancials},language,receipt]=await Promise.all([
  import('../../src/lib/db'),import('../../src/lib/auth'),import('next/server'),import('../../src/app/api/invoices/route'),import('../../src/app/api/orders/[id]/invoice/route'),import('../../src/lib/order-financials'),import('../../src/app/api/profile/language/route'),import('../../src/app/api/orders/[id]/receipt/route')])
let failOneRead=false
let failOneDetail=false
const server=Bun.serve({hostname:'127.0.0.1',port:emulator?3187:0,async fetch(req){
  const path=new URL(req.url).pathname,request=new NextRequest(req)
  if(emulator && path==='/health/statement-fixture')return new Response(ready?'ready':'seeding',{status:ready?200:503})
  if(emulator && path==='/api/auth/login' && req.method==='POST')return (await import('../../src/app/api/auth/login/route')).POST(request)
  if(emulator && path==='/api/profile/me')return (await import('../../src/app/api/profile/me/route')).GET(request)
  if(path==='/api/profile/language')return req.method==='PATCH'?language.PATCH(request):language.GET(request)
  // Local fixture fault switch only; this is not an application route.
  if(emulator && path==='/qa/statement-fixture/refuse-next-detail' && req.method==='POST'){
    failOneDetail=true;return new Response(null,{status:204})
  }
  if(emulator && failOneDetail && /^\/api\/orders\/[^/]+\/invoice$/.test(path)){
    failOneDetail=false;return Response.json({error:'Disposable selected record read interrupted'},{status:503})
  }
  if(emulator && path==='/qa/statement-fixture/refuse-next-archive' && req.method==='POST'){
    failOneRead=true;return new Response(null,{status:204})
  }
  if(path==='/api/invoices' && failOneRead){
    failOneRead=false
    return Response.json({error:'Disposable archive read interrupted'},{status:503})
  }
  if(path==='/api/invoices')return archive.GET(request)
  const match=path.match(/^\/api\/orders\/([^/]+)\/(invoice|receipt)$/)
  return match?(match[2]==='receipt'?receipt:detail).GET(request,{params:Promise.resolve({id:match[1]})}):new Response(null,{status:404})
}})
try{
  const supplier=async(id:string)=>{
    const user=await db.users.create({data:{id,userType:'supplier',authProvider:'email'}})
    const profile=await db.supplierProfiles.create({data:{userId:user.id,companyName:'Fixture '+id,nidNumber:'n/a',nidFrontImageUrl:'n/a',nidBackImageUrl:'n/a',tradeLicenseNumber:'n/a',tradeLicenseImageUrl:'n/a',tinNumber:'n/a',bankAccountName:'n/a',bankAccountNumber:'n/a',bankName:'n/a',branch:'n/a'}})
    return {user,profile}
  }
  const [s,t]=await Promise.all([supplier('supplier-a'),supplier('supplier-b')])
  const buyer=await db.users.create({data:{id:'buyer',userType:'buyer',authProvider:'email',buyerProfile:{create:{fullName:'Synthetic buyer'}}}})
  const cat=await db.categories.create({data:{name:'Synthetic',slug:'synthetic'}})
  const product=(sId:string,n:string,basePrice:number)=>db.products.create({data:{supplierId:sId,categoryId:cat.id,name:n,slug:n,sku:n,description:'Disposable fixture',basePrice,stockQuantity:1000}})
  const [a,b]=await Promise.all([product(s.profile.id,'goods-A',12.25),product(t.profile.id,'goods-B',25)])
  await db.products.update({where:{id:a.id},data:{unit:'pcs',bundleSize:12}})
  await db.products.update({where:{id:b.id},data:{unit:'kg',basePrice:20}})
  const option=await db.productVariants.create({data:{productId:a.id,variantName:'Shade',variantValue:'Indigo',sku:'A-INDIGO',stockQuantity:100}})
  const date=new Date('2025-05-01T12:01:00.000Z')
  const day=86_400_000, offset=6*3_600_000, cutoff=(Math.floor((Date.now()+offset)/day)-29)*day-offset
  const label=(i:number)=>'QA-'+String(i).padStart(3,'0')
  for(let i=1;i<=46;i++) {
    const order=await db.orders.create({data:{id:label(i),orderNumber:label(i),buyerId:i===46?s.user.id:buyer.id,totalAmount:i===3?42.25:37.25,shippingFee:i===3?5:0,paymentStatus:i===1?'paid':i===2?'pending':i===3?'partial':'unpaid',createdAt:i>=44?new Date(cutoff+Math.max(0,i-45)):date,placedAt:i>=44?new Date(cutoff+i-45):date,subOrders:{create:[
      {supplierId:s.profile.id,subtotal:12.25,items:{create:{productId:a.id,variantId:option.id,quantity:1,unitPrice:12.25,totalPrice:12.25}}},
      {supplierId:t.profile.id,subtotal:25,shippingCost:i===3?5:i===1?0:null,items:{create:{productId:b.id,quantity:1.25,unitPrice:20,totalPrice:25}}}
    ]}}})
    await db.$transaction(tx=>snapshotOrderFinancials(tx,order.id))
  }
  // This wholesaler procures another supplier’s 1.25 kg as a buyer; its
  // existing 46 seller shipments and one self-purchase cannot stand in for it.
  const ownPurchase=await db.orders.create({data:{id:'QA-BUY-OTHER',orderNumber:'BUY-OTHER',buyerId:s.user.id,
    totalAmount:25,paymentStatus:'unpaid',createdAt:date,placedAt:date,subOrders:{create:{
      supplierId:t.profile.id,subtotal:25,items:{create:{productId:b.id,quantity:1.25,unitPrice:20,totalPrice:25}}
    }}}})
  await db.$transaction(tx=>snapshotOrderFinancials(tx,ownPurchase.id))
  // Rename and repack the actual synthetic catalog after snapshots exist.
  await db.products.update({where:{id:a.id},data:{name:'Current renamed goods',sku:'CAT-TODAY',bundleSize:24}})
  await db.productVariants.update({where:{id:option.id},data:{variantValue:'Current blue',sku:'OPT-TODAY'}})
  await db.orders.update({where:{id:label(3)},data:{financialSnapshot:null}})
  const legacy=JSON.parse((await db.orders.findUniqueOrThrow({where:{id:label(4)}})).financialSnapshot!)
  legacy.version=1
  for(const ship of legacy.shipments)for(const item of ship.items){delete item.baseUnit;delete item.bundleSize;delete item.variantSku;delete item.productSku}
  await db.orders.update({where:{id:label(4)},data:{financialSnapshot:JSON.stringify(legacy)}})
  await db.escrowAccounts.create({data:{orderId:label(1),buyerId:buyer.id,supplierId:t.profile.id,amount:25,status:'released'}})
  // Recorded synthetic installment and unsuccessful attempts are not interchangeable.
  await db.payments.createMany({data:[{orderId:label(3),method:'bank_transfer',amount:10,status:'success'},{orderId:label(3),method:'bank_transfer',amount:4,status:'pending'},{orderId:label(3),method:'bank_transfer',amount:2,status:'failed'}]})
  const paymentsBefore=await db.payments.findMany({orderBy:{id:'asc'}})
  const [sellerToken,buyerToken]=await Promise.all([createSession(s.user.id),createSession(buyer.id)])
  const read=async(path:string,token=sellerToken)=>{const r=await fetch(new URL(path,server.url),{headers:{Authorization:'Bearer '+token}});return {status:r.status,...await r.json()}}
  const src='/api/invoices?scope=supplier'
  const recent=await read(src+'&period=last30')
  assert.deepEqual(recent.data.map(x=>x.id),[label(46),label(45)])
  assert.equal((await read(src+'&period=last30&status=partial')).data.length,0)
  assert.equal((await read(src+'&period=unknown')).status,400)
  console.log('PASS: 30 Dhaka calendar days include exact midnight, exclude its preceding millisecond, combine with payment filter.')
  const purchases=await read('/api/invoices?scope=management&limit=20')
  assert.deepEqual(purchases.data.map((x:any)=>x.id),[label(46),'QA-BUY-OTHER'])
  assert(purchases.data.every((x:any)=>x.documentType==='order_statement'))
  assert.equal(purchases.data[1].grandTotal,25);assert.equal(purchases.data[1].items.length,1)
  assert.equal((await read(src+'&limit=40')).data.some((x:any)=>x.id==='QA-BUY-OTHER'),false)
  const admin=await db.users.create({data:{id:'statement-admin',userType:'admin',authProvider:'email'}})
  const operator=await read('/api/invoices?scope=management&limit=40',await createSession(admin.id))
  assert.equal(operator.data.length,40);assert(operator.data.every((x:any)=>x.documentType==='order_statement'))
  console.log('PASS: same wholesale account has only its two purchases in the management book, separate supplier shipments, and the authorized operator keeps its previous function.')
  const adminToken=await createSession(admin.id), own='/api/invoices?scope=purchases&view=summary&sort=order_date'
  assert.equal((await read(own,adminToken)).meta.totalMatching,0)
  assert.equal((await read('/api/invoices?scope=operator',adminToken)).meta.totalMatching,47)
  assert.equal((await read('/api/invoices?scope=operator',buyerToken)).status,403)
  assert.equal((await read(own,sellerToken)).meta.totalMatching,2)
  assert.equal((await read(own+'&orderNumber=QA-045',sellerToken)).data.length,0)
  assert.equal((await read('/api/orders/QA-045/invoice?scope=purchases',sellerToken)).status,404)
  assert.equal((await read('/api/orders/QA-045/receipt?scope=purchases',adminToken)).status,404)
  assert.equal((await read('/api/orders/QA-045/receipt?scope=operator',adminToken)).status,200)
  assert.equal((await read('/api/orders/QA-046/receipt?scope=purchases',sellerToken)).data.grandTotal,37.25)
  const selected=await read(own+'&orderNumber=BUY-OTHER&period=custom&from=2025-05-01&to=2025-05-01',sellerToken)
  assert.equal(selected.data[0].id,'QA-BUY-OTHER');assert.equal(selected.meta.totalMatching,1);assert.equal(selected.meta.book,'purchases');assert.equal(selected.meta.timeZone,'Asia/Dhaka');assert.equal(selected.meta.filteredDateField,'placedAt')
  for(const extra of ['&period=custom&from=2025-02-29&to=2025-03-01','&period=custom&from=2025-05-03&to=2025-05-02','&from=2025-05-01','&period=custom&to=2025-05-01'])assert.equal((await read(own+extra,sellerToken)).status,400)
  const dhaka=new Date(cutoff+offset).toISOString().slice(0,10)
  const bound=await read('/api/invoices?scope=supplier&view=summary&sort=order_date&period=custom&from='+dhaka+'&to='+dhaka,sellerToken)
  assert.equal(bound.meta.totalMatching,2);assert.deepEqual(bound.data.map((x:any)=>x.id),[label(46),label(45)])
  console.log('PASS page 118 owner-purchase book even for an admin and dual-role supplier; explicit operator book preserved. Dhaka midnight/date range, exact order number, unambiguous selected receipt and counted source.')
  const legacyList=await read('/api/invoices',buyerToken)
  assert.equal(legacyList.data.length,40)
  const page1=await read(src+'&limit=20')
  assert.equal(page1.data.length,20);assert.equal(page1.data[0].id,label(46));assert.equal(page1.meta.nextCursor,label(27))
  const after=(p:any)=>'&cursor='+encodeURIComponent(p.meta.nextCursor)+'&before='+encodeURIComponent(p.meta.nextBefore)
  // Remove the boundary record in the scratch DB only, then continue by value.
  await db.orders.delete({where:{id:label(27)}})
  const page2=await read(src+'&limit=20'+after(page1)),page3=await read(src+'&limit=20'+after(page2))
  assert.deepEqual([...page1.data,...page2.data,...page3.data].map(x=>x.id),Array.from({length:46},(_,i)=>label(46-i)))
  assert.equal(page3.meta.hasMore,false);assert.equal(page1.meta.totalMatching,46);assert.equal(page2.meta.totalMatching,45)
  const old=page3.data.at(-1)
  assert.equal(old.id,label(1));assert.equal(old.paymentStatus,'paid');assert.equal(old.releasedSupplierProceeds,0);assert.equal(old.grandTotal,12.25);assert.equal(old.taxDocumentIssued,false);assert.equal(old.mushakNumber,null)
  const sellerDetail=await read('/api/orders/QA-046/invoice?scope=supplier'),normalDetail=await read('/api/orders/QA-046/invoice')
  assert.equal(sellerDetail.data.grandTotal,12.25);assert.deepEqual(sellerDetail.data.items.map(x=>x.productName),['goods-A']);assert.equal(normalDetail.data.grandTotal,37.25)
  const supplierReceipt=await read('/api/orders/QA-046/receipt?scope=supplier')
  assert.deepEqual(supplierReceipt.data,sellerDetail.data)
  const selfBuyerReceipt=await read('/api/orders/QA-046/receipt')
  assert.deepEqual(selfBuyerReceipt.data,normalDetail.data)
  console.log('PASS: receipt opened from supplier archive retains just the supplier shipment even when that supplier also bought the order.')
  const buyerInvoice=await read('/api/orders/QA-001/invoice',buyerToken),buyerReceipt=await read('/api/orders/QA-001/receipt',buyerToken)
  assert.deepEqual(buyerInvoice.data.items,buyerReceipt.data.items)
  const packed=buyerReceipt.data.items.find(x=>x.originalItem?.variantSku==='A-INDIGO'),weighed=buyerReceipt.data.items.find(x=>x.originalBasis?.baseUnit==='kg')
  assert.deepEqual(buyerInvoice.data.freightEvidence,{includedAmount:0,quotedShipments:1,separateShipments:1})
  assert.deepEqual(old.freightEvidence,{includedAmount:0,quotedShipments:0,separateShipments:1})
  assert.equal(buyerInvoice.data.verifiedReceived,0);assert.equal(buyerInvoice.data.paymentStatus,'paid')
  assert.equal(packed.originalItem.productSku,'goods-A');assert.equal(packed.originalItem.variantLabel,'Shade: Indigo');assert.equal(packed.originalBasis.bundleSize,12);assert.equal(packed.quantity,1);assert.equal(packed.unitPrice,12.25)
  assert.equal(weighed.quantity,1.25);assert.equal(weighed.unitPrice,20);assert.equal(weighed.total,25)
  const unmapped=await read('/api/orders/QA-003/invoice',buyerToken),oldPack=await read('/api/orders/QA-004/receipt',buyerToken)
  assert.deepEqual(unmapped.data.freightEvidence,{includedAmount:5,quotedShipments:1,separateShipments:1})
  assert.equal(unmapped.data.total,42.25);assert.equal(unmapped.data.verifiedReceived,10);assert.equal(unmapped.data.verifiedRefunded,0);assert.equal(unmapped.data.balanceDue,32.25)
  console.log('PASS: recorded ৳5 freight plus separate shipment; ৳42.25 charge, ৳10 successful receipt, ৳32.25 balance; pending/failed amounts excluded.')
  assert(unmapped.data.items.every(x=>x.originalItem===null&&x.originalBasis===null))
  assert(oldPack.data.items.every(x=>x.originalItem?.evidence==='order_time'&&x.originalBasis===null))
  assert.equal(oldPack.data.items.find(x=>x.originalItem?.variantLabel)?.originalItem.recordedSku,'A-INDIGO')
  console.log('PASS: receipt and invoice retain the original option, 12-piece pack and 1.25 kg; v1 and snapshotless rows never acquire the renamed 24-piece pack.')
  const unpaid=await read(src+'&status=awaiting_payment&limit=40'),rest=await read(src+'&status=awaiting_payment&limit=40'+after(unpaid))
  const statuses=[...unpaid.data,...rest.data].map(x=>x.paymentStatus)
  assert.equal(statuses.length,43);assert.equal(statuses.filter(x=>x==='pending').length,1);assert.equal(statuses.filter(x=>x==='unpaid').length,42)
  assert.equal((await read(src+'&status=partial')).data[0].id,label(3))
  assert.equal((await read(src+'&before=bad&cursor=foo')).status,400)
  assert.equal((await read(src,buyerToken)).status,403)
  const fingerprint=()=>db.orders.findUniqueOrThrow({where:{id:label(1)},select:{financialSnapshot:true,checkoutReceipt:true,totalAmount:true}})
  const before=await fingerprint();await read('/api/orders/QA-001/invoice?scope=supplier');await read(src+'&status=paid');assert.deepEqual(await fingerprint(),before);assert.deepEqual(await db.payments.findMany({orderBy:{id:'asc'}}),paymentsBefore)
  console.log('PASS: 46 tied-date statements; removed anchor; both unpaid statuses; whole-order paid with zero seller released; owned detail; immutable records; legacy 40 row shape.')
  // A separate buyer and 128 distinct order-time variant lines demonstrate
  // that archive transfer size does not scale with the complete print body.
  const wholesaleBuyer=await db.users.create({data:{id:'summary-buyer',userType:'buyer',authProvider:'email'}})
  const lots=Array.from({length:128},(_,i)=>({id:'qa-lot-'+i,productId:b.id,variantName:'Lot',variantValue:String(i+1),sku:'LOT-'+(i+1),stockQuantity:10}))
  await db.productVariants.createMany({data:lots})
  const multi=await db.orders.create({data:{id:'QA-128-OPTIONS',orderNumber:'BUY-128-OPTIONS',buyerId:wholesaleBuyer.id,totalAmount:3200,paymentStatus:'unpaid',subOrders:{create:{
    supplierId:t.profile.id,subtotal:3200,items:{create:lots.map(x=>({productId:b.id,variantId:x.id,quantity:1.25,unitPrice:20,totalPrice:25}))}
  }}}})
  await db.$transaction(tx=>snapshotOrderFinancials(tx,multi.id))
  const wt=await createSession(wholesaleBuyer.id)
  const fullBook=await read('/api/invoices?scope=management',wt),shortBook=await read('/api/invoices?scope=management&view=summary',wt)
  const compact=shortBook.data[0],full=fullBook.data[0],printed=await read('/api/orders/QA-128-OPTIONS/receipt',wt)
  assert.equal(printed.data.issuedPdfStatus,"no_issued_file_on_record");assert.equal(printed.data.issuedPdf,null)
  for(const k of Object.keys(compact))assert.deepEqual(compact[k],full[k],k)
  assert.equal(compact.itemsCount,128);assert.equal(compact.grandTotal,3200)
  for(const field of ['items','shippingAddress','company','billTo','shipTo','buyer','seller','verifiedReceived'])assert(!(field in compact),field)
  assert.equal(printed.data.items.length,128);assert.equal(new Set(printed.data.items.map((x:any)=>x.originalItem?.variantSku)).size,128)
  const bytes=async(path:string)=>{
    const r=await fetch(new URL(path,server.url),{headers:{Authorization:'Bearer '+wt,'Accept-Encoding':'identity'}})
    assert.equal(r.status,200)
    return (await r.arrayBuffer()).byteLength
  }
  const fullBytes=await bytes('/api/invoices?scope=management'),compactBytes=await bytes('/api/invoices?scope=management&view=summary')
  assert(compactBytes<1500 && compactBytes<fullBytes/20)
  const scopedSummary=await read(src+'&view=summary&limit=40')
  assert(scopedSummary.data.every((x:any)=>x.documentType==='supplier_order_statement' && !('items' in x)))
  console.log('PASS archive payload '+fullBytes+' → '+compactBytes+' bytes for 128 real lot SKUs, exact 160 kg / ৳3,200; opening still returns all original options; legacy payload untouched.')
  // Restoration/import time is not order time or an invoice issue date.
  const clockBuyer=await db.users.create({data:{id:'chronology-buyer',userType:'buyer',authProvider:'email'}})
  const now=Date.now()
  for(const [id,placed,inserted] of [['OLD',-2*day,3000],['FUTURE',2*day,2000],['TIE-A',-day,-500],['TIE-Z',-day,-1000],['TODAY',-3600000,-2*day]] as const){
    await db.orders.create({data:{id:'chron-'+id,orderNumber:'HIST-'+id,buyerId:clockBuyer.id,totalAmount:25,
      placedAt:new Date(now+placed),createdAt:new Date(now+inserted),subOrders:{create:{supplierId:t.profile.id,subtotal:25,items:{create:{productId:b.id,quantity:1.25,unitPrice:20,totalPrice:25}}}}}})
  }
  const ct=await createSession(clockBuyer.id)
  const chronological='/api/invoices?scope=management&view=summary&sort=order_date&period=last30'
  const first=await read(chronological+'&limit=2',ct), cids=(page:any)=>page.data.map((x:any)=>x.id)
  assert.deepEqual(cids(first),['chron-TODAY','chron-TIE-Z'])
  assert.equal(first.meta.nextBefore,new Date(now-day).toISOString())
  await db.orders.delete({where:{id:'chron-TIE-Z'}})
  const last=await read(chronological+'&limit=2'+after(first),ct)
  assert.deepEqual(cids(last),['chron-TIE-A','chron-OLD']);assert.equal(last.meta.hasMore,false)
  assert.equal((await read('/api/invoices?scope=management&limit=1',ct)).data[0].id,'chron-OLD')
  assert.equal((await read('/api/invoices?sort=not_a_supported_date',ct)).status,400)
  console.log('PASS recorded order-date chronology across a later import, removed tied anchor and a future order; previous creation-time cursor contract unchanged.')
  if(emulator){
    const hash=await (await import('bcryptjs')).default.hash('DisposableStatementOnly-9!',10)
    await db.users.update({where:{id:buyer.id},data:{email:'statement-buyer@example.invalid',passwordHash:hash,isEmailVerified:true}})
    await db.users.update({where:{id:s.user.id},data:{email:'statement-supplier@example.invalid',passwordHash:hash,isEmailVerified:true}})
    ready=true
    console.log('Disposable loopback statement fixture ready. No external connections or provider credentials.')
    await new Promise<void>(done=>{const timer=setTimeout(done,20*60_000);process.once('SIGTERM',()=>{clearTimeout(timer);done()})})
  }
  if (process.argv.includes('--browser')) {
    // Optional local browser rehearsal is intentionally not a production endpoint.
    const fn=await import('./statement-archive-browser')
    await fn.run({db,origin:server.url.origin,sellerToken,buyerToken})
  }
} finally {server.stop();await db.$disconnect()}
