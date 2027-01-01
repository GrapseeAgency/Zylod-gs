import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const seed=execFileSync('bun',['scripts/qa/supplier-earnings-evidence-smoke.ts'],{encoding:'utf8'}),dir=seed.match(/^Disposable fixture: (\/tmp\/zylod-earnings-evidence-[\w-]+)$/m)?.[1];if(!dir)throw Error('Disposable earnings fixture required')
process.env.DATABASE_URL='file:'+dir+'/fixture.sqlite'
const [{db},{NextRequest},{financeReportHttp}]=await Promise.all([import('../../src/lib/db'),import('next/server'),import('../../src/lib/seller-finance-report-http')]),actors=JSON.parse(readFileSync(dir+'/actors.json','utf8')),keep=process.argv.includes('--serve')
const srv=Bun.serve({hostname:'127.0.0.1',port:keep?3483:0,fetch(req){const r=new NextRequest(req);return financeReportHttp(r,r.nextUrl.pathname.endsWith('/export'))}})
try{
 const sid='profile-seller',neighbor='profile-other',at=new Date('2026-12-10T05:12:12Z'),api='/api/supplier/finance/report',when='?period=custom&from=2026-12-10&to=2026-12-10'
 await db.supplierProfiles.updateMany({where:{id:{in:[sid,neighbor]}},data:{verificationStatus:'approved'}})
 await db.sellerPayouts.update({where:{id:'attested'},data:{fee:0.15}})
 const cat=await db.categories.create({data:{name:'Synthetic fibers',slug:'report-materials-139'}})
 for(const [id,shop] of [['own-goods-139',sid],['their-goods-139',neighbor]])await db.products.create({data:{id,supplierId:shop,categoryId:cat.id,name:id,slug:id,sku:id,description:'Disposable fixture only',basePrice:9,unit:'pcs',moq:1,stockQuantity:9}})
 await db.subOrders.create({data:{id:'their-sub-139',supplierId:neighbor,orderId:'split',subtotal:6,createdAt:at}})
 await db.orderItems.createMany({data:[{id:'own-i-139',productId:'own-goods-139',subOrderId:'s1',quantity:1,unitPrice:11,totalPrice:11},{id:'their-i-139',productId:'their-goods-139',subOrderId:'their-sub-139',quantity:1,unitPrice:6,totalPrice:6}]})
 const escrow=await db.escrowAccounts.findFirstOrThrow({where:{supplierId:sid,orderId:'split'}})
 const otherHold=await db.escrowAccounts.create({data:{orderId:'split',buyerId:'buyer',supplierId:neighbor,amount:6,fundingCurrency:'BDT'}})
 for(const [id,value] of [['shared-139',5.5],['legacy-139',1.25],['only-neighbor-139',2]] as const){
  const ret='return-'+id;await db.returnRequests.create({data:{id:ret,returnNumber:'RT-'+id,orderId:'split',buyerId:'buyer',status:'refunded'}})
  await db.returnRequestItems.createMany({data:['own-i-139','their-i-139'].map(orderItemId=>({returnRequestId:ret,orderItemId,reason:'quality',quantity:1,comments:'PRIVATE BUYER NARRATIVE NEVER IN EXPORT'}))})
  await db.refunds.create({data:{id,returnRequestId:ret,buyerId:'buyer',orderId:'split',amount:value,method:'bank_transfer',reference:'Private-transfer-'+id,status:'processed',processedById:'operator',createdAt:at}})
  if(id==='shared-139'){await db.refundFundingAllocations.createMany({data:[{refundId:id,returnRequestId:ret,orderId:'split',supplierId:sid,source:'held_seller_proceeds',escrowAccountId:escrow.id,amount:1.75,createdAt:at},{refundId:id,returnRequestId:ret,orderId:'split',supplierId:neighbor,source:'held_seller_proceeds',escrowAccountId:otherHold.id,amount:3.75,createdAt:at}]})}
  if(id==='only-neighbor-139')await db.refundFundingAllocations.create({data:{refundId:id,returnRequestId:ret,orderId:'split',supplierId:neighbor,source:'held_seller_proceeds',escrowAccountId:otherHold.id,amount:2,createdAt:at}})
 }
 const call=async(path:string,who='seller')=>{const r=await fetch(new URL(path,srv.url),{headers:who?{Authorization:'Bearer '+actors[who]}:{}});return {s:r.status,type:r.headers.get('content-type'),cache:r.headers.get('cache-control'),name:r.headers.get('content-disposition'),t:await r.text()}}
 const snap=async()=>JSON.stringify(await Promise.all([db.walletTransactions.findMany({orderBy:{id:'asc'}}),db.refunds.findMany({orderBy:{id:'asc'}}),db.escrowAccounts.findMany({orderBy:{id:'asc'}}),db.sellerPayouts.findMany({orderBy:{id:'asc'}}),db.payments.count(),db.orders.count()]))
 const before=await snap();assert.equal((await call(api+when,'')).s,401);assert.equal((await call(api+'/export'+when,'buyer')).s,403);assert.equal((await call(api+when,'missing')).s,403)
 const r=await call(api+when);assert.equal(r.s,200,r.t);const d=JSON.parse(r.t).data;assert.equal(d.ownerId,'seller');assert.equal(d.supplierProfileId,sid);assert.equal(d.period.timeZone,'Asia/Dhaka');assert.equal(d.bookedGoodsAndFreight.total,22.25);assert.equal(d.postedSellerWalletReleases.knownAmount,7.25);assert.equal(d.postedSellerWalletReleases.total,null);assert.equal(d.recordedExternalPayouts.knownAmount,2.05);assert.equal(d.recordedPayoutFilingFees.knownAmount,0.15)
 assert.deepEqual(d.sellerRefundFunding.aggregate,{total:null,knownAmount:1.75,unknownCount:1,recordCount:2});assert.equal(d.sellerRefundFunding.recordedSellerExternalFunding.total,0);assert.equal(d.sellerRefundFunding.fromHeldProceeds.total,1.75);assert.equal(d.sellerRefundFunding.legacyShareUnknown,1);assert.equal(d.commissionFees.amount,null);assert.equal(d.recognizedTax.amount,null);assert.equal(d.netProfit.amount,null);assert.equal(d.vatInvoiceIssuanceAvailable,false);assert.equal(d.bankArrivalConfirmed,false)
 const other=JSON.parse((await call(api+when,'other')).t).data;assert.equal(other.sellerRefundFunding.fromHeldProceeds.total,5.75);assert.equal(other.sellerRefundFunding.aggregate.knownAmount,5.75)
 const exp=await call(api+'/export'+when);assert.equal(exp.s,200);assert(exp.type?.startsWith('text/csv'));assert.equal(exp.cache,'private, no-store');assert(exp.name?.includes('2026-12-10_to_2026-12-10.csv'));assert(exp.t.includes('"recorded_payout_filing_fees"'));assert(exp.t.includes('"1.75",,"2","1"'));assert(!exp.t.includes('PRIVATE'));assert(!exp.t.includes('Private-transfer-'));assert(!exp.t.includes('5.75'));assert(exp.t.includes('"not_reconciled"'))
 // Restored, cross-shop, unsupported and unstamped sources never become BDT.
 const shared=await db.refundFundingAllocations.findFirstOrThrow({where:{refundId:'shared-139',supplierId:sid}})
 await db.refundFundingAllocations.update({where:{id:shared.id},data:{source:'supplier_external'}})
 let bad=JSON.parse((await call(api+when)).t).data;assert.equal(bad.sellerRefundFunding.aggregate.knownAmount,0);assert.equal(bad.sellerRefundFunding.aggregate.total,null)
 await db.refundFundingAllocations.update({where:{id:shared.id},data:{source:'held_seller_proceeds'}})
 await db.escrowAccounts.update({where:{id:otherHold.id},data:{fundingCurrency:null}})
 bad=JSON.parse((await call(api+when)).t).data;assert.equal(bad.sellerRefundFunding.aggregate.knownAmount,0);assert.equal(bad.sellerRefundFunding.legacyShareUnknown,2)
 await db.escrowAccounts.update({where:{id:otherHold.id},data:{fundingCurrency:'BDT'}})
 await db.supplierProfiles.update({where:{id:sid},data:{verificationStatus:'pending'}});assert.equal((await call(api+'/export'+when)).s,403);await db.supplierProfiles.update({where:{id:sid},data:{verificationStatus:'approved'}})
 assert.equal((await call(api+'?period=custom&from=2020-01-01&to=2022-01-01')).s,400);assert.equal(await snap(),before)
 writeFileSync(dir+'/finance-139.json',JSON.stringify({when,d}),{mode:0o600});console.log('PASS separate synthetic seller report and CSV: ৳22.25 booked, ৳7.25 known posted plus unknown historical postings, ৳2.05 payout, ৳0.15 filing fee, ৳1.75 own refund share plus one unknown older split; other shop ৳5.75; no private details, inferred tax/profit, or financial mutation.');console.log('Disposable fixture:',dir);if(keep)await new Promise(()=>{})
}finally{srv.stop(true);await db.$disconnect()}
