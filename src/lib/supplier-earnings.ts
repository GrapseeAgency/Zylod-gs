import {Prisma} from '@prisma/client'
import {accountWithdrawalHolds} from './account-wallet-holds'
import {withdrawalProjection} from './account-withdrawal-availability'

const day=86400000,dhaka=21600000
function utcDate(text:string|null){
 if(!text||!/^\d{4}-\d\d-\d\d$/.test(text))throw Error('Invalid Dhaka date')
 const n=Date.parse(text+'T00:00:00.000Z')
 if(!Number.isFinite(n)||new Date(n).toISOString().slice(0,10)!==text)throw Error('Invalid Dhaka date')
 return n
}
export function earningsPeriod(q:URLSearchParams,now=Date.now()){
 const mode=q.get('period')??'all',today=Math.floor((now+dhaka)/day)*day
 if(mode!=='custom'&&(q.has('from')||q.has('to')))throw Error('Dates require a custom period')
 let from:number,to:number
 switch(mode){
  case 'all':return {mode,from:null,to:null,start:null,end:null}
  case '7d':case '30d':from=today-(mode==='7d'?6:29)*day;to=today;break
  case 'month':from=utcDate(new Date(today).toISOString().slice(0,7)+'-01');to=today;break
  case 'custom':from=utcDate(q.get('from'));to=utcDate(q.get('to'));if(from>to)throw Error('Invalid date range');break
  default:throw Error('Unrecognized earnings period')
 }
 return {mode,from:new Date(from).toISOString().slice(0,10),to:new Date(to).toISOString().slice(0,10),start:new Date(from-dhaka),end:new Date(to+day-dhaka)}
}
type Period=ReturnType<typeof earningsPeriod>
type TX=Prisma.TransactionClient
type Sum={minor:number;missing:bigint|number;count:bigint|number}
function measure(row:Sum|undefined){
 const count=Number(row?.count??0),missing=Number(row?.missing??0),minor=Number(row?.minor??0),safe=Number.isSafeInteger(minor)
 return {knownAmount:safe?minor/100:null,total:safe&&missing===0?minor/100:null,recordCount:count,unknownCount:missing}
}
export async function supplierEarnings(tx:TX,owner:string,supplier:string,period:Period){
 const range=period.start&&period.end?{gte:period.start,lt:period.end}:undefined
 const window=(column:Prisma.Sql)=>range?Prisma.sql`AND ${column}>=${range.gte} AND ${column}<${range.lt}`:Prisma.empty
 const wallet=await tx.wallets.findUnique({where:{userId:owner},select:{id:true,balance:true,currency:true}})
 const funds=withdrawalProjection(wallet,await accountWithdrawalHolds(tx,owner))
 // The chart is aggregated from all eligible shipments, not the ten-row preview.
 const end=period.end??new Date((Math.floor((Date.now()+dhaka)/day)+1)*day-dhaka)
 const start=new Date(Math.max(period.start?.getTime()??-Infinity,end.getTime()-7*day))
 const localDay=(ms:number)=>new Date(ms+dhaka).toISOString().slice(0,10)
 const [sales,escrow,releases,outbound,recent,daily]=await Promise.all([
  tx.$queryRaw<(Sum&{parents:bigint})[]>`WITH a AS (SELECT orderId,subtotal,COALESCE(shippingCost,0) freight FROM subOrders WHERE supplierId=${supplier} AND status!='cancelled' ${window(Prisma.sql`createdAt`)}),
   b AS(SELECT orderId,ROUND(subtotal*100)+ROUND(freight*100) p,CASE WHEN subtotal>=0 AND freight>=0 AND ABS(subtotal-ROUND(subtotal*100)/100.0)<=0.00000001 AND ABS(freight-ROUND(freight*100)/100.0)<=0.00000001 THEN 1 ELSE 0 END ok FROM a)
   SELECT TOTAL(CASE WHEN ok=1 THEN p ELSE 0 END) minor,COUNT(CASE WHEN ok=0 THEN 1 END) missing,COUNT(*) count,COUNT(DISTINCT orderId) parents FROM b`,
  tx.$queryRaw<Sum[]>`WITH a AS (SELECT amount,CASE WHEN fundingCurrency='BDT' AND amount>=0 AND ABS(amount-ROUND(amount*100)/100.0)<=0.00000001 THEN 1 ELSE 0 END ok FROM escrowAccounts WHERE supplierId=${supplier} AND status='held')
    SELECT TOTAL(CASE WHEN ok=1 THEN ROUND(amount*100) ELSE 0 END) minor,COUNT(CASE WHEN ok=0 THEN 1 END) missing,COUNT(*) count FROM a`,
  tx.$queryRaw<Sum[]>`WITH a AS(SELECT amount,CASE WHEN postingCurrency='BDT' AND amount>0 AND ABS(amount-ROUND(amount*100)/100.0)<=0.00000001 THEN 1 ELSE 0 END ok FROM walletTransactions WHERE walletId=${wallet?.id??null} AND type='payout' ${window(Prisma.sql`createdAt`)})
    SELECT TOTAL(CASE WHEN ok=1 THEN ROUND(amount*100) ELSE 0 END) minor,COUNT(CASE WHEN ok=0 THEN 1 END) missing,COUNT(*) count FROM a`,
  tx.$queryRaw<Sum[]>`WITH a AS(SELECT p.amount,CASE WHEN e.id IS NOT NULL AND e.amount=p.amount AND p.amount>0 AND e.reference=p.reference AND e.method=p.method AND LENGTH(TRIM(e.statementLocator))>0 AND LENGTH(TRIM(e.attestedById))>0 AND ABS(p.amount-ROUND(p.amount*100)/100.0)<=0.00000001 THEN 1 ELSE 0 END ok
   FROM sellerPayouts p LEFT JOIN outboundTransferRecords e ON e.rail='seller_payout' AND e.ledgerEntryId=p.id AND e.beneficiaryUserId=${owner}
   WHERE p.supplierId=${supplier} AND p.status='completed' ${window(Prisma.sql`COALESCE(e.settledAt,p.processedAt)`)})
   SELECT TOTAL(CASE WHEN ok=1 THEN ROUND(amount*100) ELSE 0 END) minor,COUNT(CASE WHEN ok=0 THEN 1 END) missing,COUNT(*) count FROM a`,
  tx.subOrders.findMany({where:{supplierId:supplier,status:{not:'cancelled'},...(range?{createdAt:range}:{})},select:{id:true,subtotal:true,shippingCost:true,createdAt:true,status:true,order:{select:{id:true,orderNumber:true,paymentStatus:true}}},take:10,orderBy:[{createdAt:'desc'},{id:'desc'}]}),
  tx.$queryRaw<(Sum&{day:string})[]>`WITH a AS (SELECT DATE(createdAt/1000.0,'unixepoch','+6 hours') AS day,subtotal,COALESCE(shippingCost,0) freight FROM subOrders WHERE supplierId=${supplier} AND status!='cancelled' AND createdAt>=${start} AND createdAt<${end}),
   b AS(SELECT day,ROUND(subtotal*100)+ROUND(freight*100) p,CASE WHEN subtotal>=0 AND freight>=0 AND ABS(subtotal-ROUND(subtotal*100)/100.0)<=0.00000001 AND ABS(freight-ROUND(freight*100)/100.0)<=0.00000001 THEN 1 ELSE 0 END ok FROM a)
   SELECT day,TOTAL(CASE WHEN ok=1 THEN p ELSE 0 END) minor,COUNT(CASE WHEN ok=0 THEN 1 END) missing,COUNT(*) count FROM b GROUP BY day`,
 ])
 const gross=measure(sales[0]),release=measure(releases[0]),held=measure(escrow[0]),paid=measure(outbound[0])
 const amounts=new Map(daily.map(r=>[r.day,r])),dailyBooked:Array<{day:string}&ReturnType<typeof measure>>=[]
 for(let ms=start.getTime();ms<end.getTime();ms+=day){const date=localDay(ms);dailyBooked.push({day:date,...measure(amounts.get(date))})}
 return {currency:'BDT',dailyBookedWindow:{from:localDay(start.getTime()),to:localDay(end.getTime()-1),timeZone:'Asia/Dhaka'},dailyBooked,period:{mode:period.mode,from:period.from,to:period.to,timeZone:'Asia/Dhaka'},bookedGrossBDT:gross.total,grossGMV:gross.total,totalOrders:Number(sales[0].parents),bookedOrderCount:Number(sales[0].parents),bookedShipmentCount:gross.recordCount,
  bookedGoodsAndFreight:gross,postedWalletReleases:release,recordedExternalPayouts:paid,
  // Legacy numeric aliases refer only to what the original ledger establishes.
  netEarnings:release.total,releasedToWallet:release.total,netProfit:null,commissionStatus:'not_recorded',platformCommission:null,commissionRate:'Not recorded',
  availablePayout:funds.available,onHoldForPayouts:funds.onHold,pendingEscrow:held.total,totalPaidOut:paid.total,current:{basis:'current_not_period_end',walletState:funds.state,walletCurrency:funds.currency,buyerHoldBDT:funds.buyerHeld,supplierHoldBDT:funds.supplierHeld,spendableBDT:funds.available,supplierEscrow:held},bankArrivalConfirmed:false,
  recentSales:recent.map(s=>({shipmentId:s.id,orderId:s.order.id,orderNumber:s.order.orderNumber,status:s.status,paymentStatus:s.order.paymentStatus,total:Math.round(s.subtotal*100+(s.shippingCost??0)*100)/100,date:s.createdAt.toISOString()}))}
}
