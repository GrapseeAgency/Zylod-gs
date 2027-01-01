// Read-only reporting exercises. All records are created under an isolated temporary DB.
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
const dir=mkdtempSync('/tmp/zylod-earnings-evidence-')
process.env.DATABASE_URL='file:'+join(dir,'fixture.sqlite')
execFileSync('node',['node_modules/prisma/build/index.js','db','push','--skip-generate'],{env:process.env,stdio:'pipe'})
const [{db},{createSession},{NextRequest},earn,comm,{earningsPeriod}]=await Promise.all([import('../../src/lib/db'),import('../../src/lib/auth'),import('next/server'),import('../../src/app/api/finance/earnings/route'),import('../../src/app/api/finance/commissions/route'),import('../../src/lib/supplier-earnings')])
const listening=process.argv.includes('--serve'),server=Bun.serve({hostname:'127.0.0.1',port:listening?3381:0,fetch(req){const r=new NextRequest(req);return req.method!=='GET'?new Response(null,{status:405}):r.nextUrl.pathname==='/api/finance/earnings'?earn.GET(r):r.nextUrl.pathname==='/api/finance/commissions'?comm.GET(r):new Response(null,{status:404})}})
const d=(s:string)=>new Date('2026-12-'+s+'Z')
try{
 const a:Record<string,string>={}
 for(const id of ['seller','other','buyer','missing']){await db.users.create({data:{id,userType:id==='buyer'?'buyer':'supplier',authProvider:'email'}});a[id]=await createSession(id)}
 for(const id of ['seller','other'])await db.supplierProfiles.create({data:{id:'profile-'+id,userId:id,companyName:'Fixture',nidNumber:'placeholder',nidFrontImageUrl:'',nidBackImageUrl:'',tradeLicenseNumber:'fixture',tradeLicenseImageUrl:'',tinNumber:'fixture',bankAccountName:'fixture',bankAccountNumber:'fixture',bankName:'fixture',branch:'fixture'}})
 const po=(id:string)=>db.orders.create({data:{id,buyerId:'buyer',orderNumber:'ORDER-'+id,totalAmount:13,paymentStatus:'unpaid'}})
 const ship=(id:string,supplierId:string,orderId:string,subtotal:number,freight:number,at:Date,status='pending')=>db.subOrders.create({data:{id,supplierId,orderId,subtotal,shippingCost:freight,createdAt:at,status}})
 for(const id of ['split','prior','not-ours','cancelled'])await po(id)
 const boundary=d('09T18:00:00.000'),end=d('10T18:00:00.000')
 await ship('s1','profile-seller','split',11,1.01,boundary);await ship('s2','profile-seller','split',10,0.24,new Date(+end-1));await ship('s3','profile-seller','prior',999,5,new Date(+boundary-1));await ship('s4','profile-seller','prior',2,4,end);await ship('s5','profile-other','not-ours',900,10,boundary);await ship('s6','profile-seller','cancelled',555,0,boundary,'cancelled')
 const wallet=await db.wallets.create({data:{userId:'seller',currency:'BDT',balance:130.02}})
 await db.buyerPayouts.create({data:{userId:'seller',amount:65.01,status:'pending',method:'bank_transfer'}})
 await db.sellerPayouts.create({data:{supplierId:'profile-seller',amount:55.01,status:'processing',method:'bank_transfer'}})
 await db.escrowAccounts.create({data:{buyerId:'buyer',supplierId:'profile-seller',orderId:'split',amount:7.25,fundingCurrency:'BDT',status:'released'}})
 await db.escrowAccounts.create({data:{buyerId:'buyer',supplierId:'profile-seller',orderId:'prior',amount:12.05,fundingCurrency:null,status:'held'}})
 for(const [id,amount,currency,ord] of [['good',7.25,'BDT','split'],['cross',100.57,'USD','prior'],['legacy',83.03,null,'prior']] as const)await db.walletTransactions.create({data:{id,type:'payout',walletId:wallet.id,relatedEntityId:ord,amount,postingCurrency:currency,balanceAfter:120,createdAt:boundary}})
 await db.sellerPayouts.create({data:{id:'attested',supplierId:'profile-seller',amount:2.05,status:'completed',method:'bank_transfer',reference:'PROOF-1',processedAt:boundary}})
 await db.outboundTransferRecords.create({data:{rail:'seller_payout',ledgerEntryId:'attested',beneficiaryUserId:'seller',amount:2.05,method:'bank_transfer',reference:'PROOF-1',referenceKey:'PROOF-1',statementLocator:'private-statement',attestedById:'fixture-staff',settledAt:boundary}})
 await db.sellerPayouts.create({data:{id:'legacy-pay',supplierId:'profile-seller',amount:8.08,status:'completed',method:'bank_transfer',reference:'OLD',processedAt:boundary}})
 const cmp='/api/finance/commissions',base='/api/finance/earnings',day=base+'?period=custom&from=2026-12-10&to=2026-12-10'
 async function call(path:string,who='seller'){const r=await fetch(new URL(path,server.url),{headers:who?{Authorization:'Bearer '+a[who]}:{}});return {s:r.status,j:await r.json()}}
 const snap=async()=>JSON.stringify([await db.orders.count(),await db.subOrders.count(),await db.payments.count(),await db.walletTransactions.findMany({orderBy:{id:'asc'}}),await db.wallets.findMany(),await db.sellerPayouts.findMany({orderBy:{id:'asc'}}),await db.escrowAccounts.findMany({orderBy:{id:'asc'}})])
 const original=await snap()
 const match=earningsPeriod(new URLSearchParams({period:'7d'}),+boundary);assert.equal(match.from,'2026-12-04');assert.equal(match.to,'2026-12-10')
 assert.equal((await call(base,'')).s,401);for(const path of [base,cmp])assert.equal((await call(path,'buyer')).s,403);assert.equal((await call(base,'missing')).s,403)
 for(const q of ['period=bogus','from=2026-12-10','period=custom&from=2026-02-30&to=2026-03-01','period=custom&from=2026-12-11&to=2026-12-10'])assert.equal((await call(base+'?'+q)).s,400)
 const v=await call(day);assert.equal(v.s,200,JSON.stringify(v.j));const x=v.j.data
 assert.deepEqual(x.dailyBooked,[{day:'2026-12-10',knownAmount:22.25,total:22.25,recordCount:2,unknownCount:0}])
 const series=(await call(base+'?period=custom&from=2026-12-01&to=2026-12-12')).j.data
 assert.deepEqual(series.dailyBookedWindow,{from:'2026-12-06',to:'2026-12-12',timeZone:'Asia/Dhaka'});assert.equal(series.dailyBooked.length,7)
 assert.equal(series.dailyBooked[0].total,0);assert.equal(series.dailyBooked[3].total,1004);assert.equal(series.dailyBooked[4].total,22.25);assert.equal(series.dailyBooked[5].total,6)
 assert.equal(x.bookedGrossBDT,22.25);assert.equal(x.totalOrders,1);assert.equal(x.bookedShipmentCount,2);assert.equal(x.current.spendableBDT,10);assert.equal(x.current.buyerHoldBDT,65.01);assert.equal(x.current.supplierHoldBDT,55.01)
 assert.deepEqual(x.postedWalletReleases,{knownAmount:7.25,total:null,recordCount:3,unknownCount:2});assert.equal(x.netProfit,null);assert.equal(x.commissionStatus,'not_recorded')
 assert.equal(x.recordedExternalPayouts.knownAmount,2.05);assert.equal(x.totalPaidOut,null);assert.equal(x.pendingEscrow,null)
 const own=(await call(cmp+'?orderNumber=ORDER-split')).j.data;assert.equal(own.totalOrderCount,1);assert.equal(own.totalShipmentCount,2);assert.equal(own.items[0].netPayout,7.25);assert.equal(own.items[0].walletEntryId,'good')
 const prior=(await call(cmp+'?orderId=prior')).j.data;assert.equal(prior.items[0].heldAmount,null);assert.equal(prior.items[0].netPayout,null);assert.equal(prior.items[0].walletEntryId,null);assert.equal(prior.items[0].status,'evidence_incomplete')
 assert.equal((await call(cmp+'?orderId=split','other')).j.data.items.length,0);assert.equal(await snap(),original)
 await db.wallets.update({where:{id:wallet.id},data:{currency:'USD'}});const foreign=(await call(day)).j.data;assert.equal(foreign.current.spendableBDT,null);assert.equal(foreign.current.walletState,'incompatible');assert.equal(foreign.postedWalletReleases.knownAmount,7.25)
 await ship('ambiguous','profile-seller','split',1.001,0,boundary)
 const partial=(await call(day)).j.data
 assert.deepEqual(partial.dailyBooked[0],{day:'2026-12-10',knownAmount:22.25,total:null,recordCount:3,unknownCount:1})
 await db.subOrders.delete({where:{id:'ambiguous'}})
 const parent=Array.from({length:64},(_,i)=>'scope-'+String(i).padStart(2,'0')),at=new Date('2026-11-15T18:00:00.000Z')
 await db.orders.createMany({data:parent.map(id=>({id,buyerId:'buyer',orderNumber:'STATEMENT-'+id,totalAmount:2.5,paymentStatus:'paid'}))})
 await db.subOrders.createMany({data:parent.map(id=>({id:'ship-'+id,orderId:id,supplierId:'profile-seller',status:'delivered',subtotal:2.5,shippingCost:0,createdAt:at}))})
 await ship('scope-old-sibling','profile-seller',parent[0],1.25,0,new Date(at.getTime()-1))
 await db.escrowAccounts.createMany({data:parent.slice(0,31).map((id,i)=>({orderId:id,supplierId:'profile-seller',buyerId:'buyer',amount:2.5,status:i<23?'held':'released',fundingCurrency:i===0?null:'BDT'}))})
 await db.walletTransactions.createMany({data:parent.slice(23,34).map((id,i)=>({walletId:wallet.id,type:'payout',amount:2.5,balanceAfter:2.5,relatedEntityId:id,postingCurrency:i<9?'BDT':'USD'}))})
 const url=cmp+'?period=custom&from=2026-11-16&to=2026-11-16',filter=(e:string)=>url+'&evidence='+e
 const h=(await call(filter('held_record')+'&limit=11')).j.data
 assert.equal(h.totalOrderCount,23);assert.equal(h.totalShipmentCount,24);assert.equal(h.totalGross,58.75);assert(h.nextCursor);assert.equal(h.items.length,11)
 assert.equal(h.period.dateField,'latest_owned_non_cancelled_shipment');assert.equal(h.commissionLifecycleAvailable,false);assert.equal(h.totalCommissions,null)
 assert.equal((await call(filter('released_record'))).j.data.totalOrderCount,8)
 assert.equal((await call(filter('posted_bdt'))).j.data.totalOrderCount,9)
 assert.equal((await call(filter('no_record'))).j.data.totalOrderCount,30)
 assert.equal((await call(filter('held_record'),'other')).j.data.totalOrderCount,0)
 assert.equal((await call(url+'&evidence=commission_paid')).s,400);assert.equal((await call(cmp+'?period=custom&from=2026-11-31&to=2026-12-01')).s,400)
 assert.equal((await call(filter('posted_bdt')+'&cursor='+h.nextCursor)).s,400)
 const edge=h.items.at(-1).id;await db.subOrders.deleteMany({where:{orderId:edge,supplierId:'profile-seller'}})
 const p2=(await call(filter('held_record')+'&limit=11&cursor='+h.nextCursor)).j.data,p3=(await call(filter('held_record')+'&limit=11&cursor='+p2.nextCursor)).j.data
 assert.equal(new Set([...h.items,...p2.items,...p3.items].map(x=>x.id)).size,23);assert.equal(p2.totalOrderCount,22)
 console.log('PASS real complete supplier evidence filters over 64 orders, tied Dhaka midnight, prior-day sibling remains in totals, removed cursor, mixed held/released/stamped/foreign/absent records, no invented commission lifecycle.')
 const root=join(dir,'actors.json');writeFileSync(root,JSON.stringify(a),{mode:0o600})
 console.log('PASS: Dhaka bounds, 2 shipments/1 order, BDT 22.25 booked, 7.25 proven proceeds; foreign/unstamped posts omitted; dual holds leave 10.00 or unknown for USD; operator payout != bank arrival; exact matching supplier statements and zero read-side writes.');console.log('Disposable fixture:',dir)
 if(listening)await new Promise(()=>{})
}finally{server.stop(true);await db.$disconnect()}
