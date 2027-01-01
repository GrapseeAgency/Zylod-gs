import {Prisma} from '@prisma/client'
import {earningsPeriod} from './supplier-earnings'
import {bookedRows} from './recorded-supplier-booking'
import {stockOwner,StockIssue} from './owned-stock-register'
type Tx=Prisma.TransactionClient
const day=86400000,dhaka=21600000
export function salesPeriod(q:URLSearchParams,now=Date.now()){
 if([...q.keys()].some(k=>!['period','from','to'].includes(k)||q.getAll(k).length!==1))throw new StockIssue(400,'INVALID_REPORT_RANGE')
 const p=new URLSearchParams(q);if(!p.has('period'))p.set('period','30d')
 let period;try{period=earningsPeriod(p,now)}catch{throw new StockIssue(400,'INVALID_REPORT_RANGE')}
 if(period.start&&period.end&&period.end.getTime()-period.start.getTime()>366*day)throw new StockIssue(400,'REPORT_RANGE_TOO_LONG')
 return period
}
export async function salesInsights(tx:Tx,owner:string,period:ReturnType<typeof salesPeriod>,now=Date.now()){
 const shop=await stockOwner(tx,owner),range=period.start&&period.end?Prisma.sql`AND s.createdAt>=${period.start} AND s.createdAt<${period.end}`:Prisma.empty
 const eligible=Prisma.sql`SELECT s.id,s.orderId,s.status,s.createdAt,o.buyerId,o.paymentStatus,
   CASE WHEN s.status='confirmed' OR EXISTS(SELECT 1 FROM orderTracking e WHERE e.subOrderId=s.id AND e.status='confirmed') THEN 1 ELSE 0 END confirmed
   FROM subOrders s JOIN orders o ON o.id=s.orderId WHERE s.supplierId=${shop.id} ${range}`
 const [counts]=await tx.$queryRaw<{n:bigint,parents:bigint,live:bigint,confirm:bigint,progressed:bigint,cancelled:bigint,returned:bigint}[]>(Prisma.sql`WITH cohort AS (${eligible}) SELECT COUNT(*) n,COUNT(DISTINCT orderId) parents,
  COUNT(DISTINCT CASE WHEN status!='cancelled' THEN orderId END) live,
  COUNT(DISTINCT CASE WHEN confirmed=1 THEN orderId END) confirm,
  COUNT(DISTINCT CASE WHEN status IN ('confirmed','packed','shipped','delivered') THEN orderId END) progressed,
  COUNT(CASE WHEN status='cancelled' THEN 1 END) cancelled,COUNT(CASE WHEN status='returned' THEN 1 END) returned FROM cohort`)
 const [customers]=await tx.$queryRaw<{n:bigint,repeated:bigint,earlier:bigint|null}[]>(Prisma.sql`WITH cohort AS (${eligible}), buyers AS (SELECT buyerId,COUNT(DISTINCT orderId) parents FROM cohort WHERE status!='cancelled' GROUP BY buyerId)
 SELECT COUNT(*) n,COUNT(CASE WHEN parents>=2 THEN 1 END) repeated,
 ${period.start?Prisma.sql`COUNT(CASE WHEN EXISTS(SELECT 1 FROM subOrders previous JOIN orders po ON po.id=previous.orderId WHERE previous.supplierId=${shop.id} AND previous.status!='cancelled' AND previous.createdAt<${period.start} AND po.buyerId=buyers.buyerId) THEN 1 END)`:Prisma.sql`NULL`} earlier FROM buyers`)
 const [amount]=await tx.$queryRaw<{minor:number,missing:bigint,records:bigint}[]>(Prisma.sql`${bookedRows(shop.id,range)} SELECT TOTAL(amountMinor) minor, COUNT(*)-COUNT(amountMinor) missing,COUNT(*) records FROM book`)
 const end=period.end?.getTime()??(Math.floor((now+dhaka)/day)+1)*day-dhaka,start=period.start?.getTime()??end-30*day
 const trend=await tx.$queryRaw<{d:string,n:bigint,s:bigint}[]>(Prisma.sql`WITH cohort AS (${eligible}) SELECT DATE(createdAt/1000.0,'unixepoch','+6 hours') d,COUNT(DISTINCT orderId) n,COUNT(*) s FROM cohort WHERE createdAt>=${new Date(start)} AND createdAt<${new Date(end)} GROUP BY d`)
 const byDay=new Map(trend.map(v=>[v.d,v])),daily:Array<{day:string;placedOrders:number;placedShipments:number}>=[]
 for(let ms=start;ms<end;ms+=day){const date=new Date(ms+dhaka).toISOString().slice(0,10),r=byDay.get(date);daily.push({day:date,placedOrders:Number(r?.n??0),placedShipments:Number(r?.s??0)})}
 const n=Number(amount.minor),known=Number.isSafeInteger(n)?n/100:null,missing=Number(amount.missing)
 return {ownerId:owner,supplierProfileId:shop.id,period:{mode:period.mode,from:period.from,to:period.to,timeZone:'Asia/Dhaka',dateBasis:'seller_shipment_placement'},
  orderCohort:{placedOrders:Number(counts.parents),placedShipments:Number(counts.n),nonCancelledOrders:Number(counts.live),cancelledShipments:Number(counts.cancelled),returnedShipments:Number(counts.returned)},
  funnel:{views:{value:null,availability:'not_measured'},carts:{value:null,availability:'not_measured'},confirmedOrders:{value:Number(counts.confirm),availability:'recorded',definition:'distinct_parent_with_owned_current_confirmed_shipment_or_explicit_confirmation_event'},currentlyConfirmedOrInFulfillment:Number(counts.progressed),conversionRate:null},
  traffic:{availability:'not_measured',sources:null,visitors:null},
  customers:{uniqueCustomers:Number(customers.n),multipleOrdersWithinPeriod:Number(customers.repeated),purchasedBeforeRange:customers.earlier===null?null:Number(customers.earlier),definition:'distinct_buyers_of_non_cancelled_participating_orders',personalDetailsReturned:false},
  bookedGoodsAndFreight:{currency:'BDT',knownAmount:known,total:missing===0?known:null,unknownCount:missing,shipmentCount:Number(amount.records),definition:'non_cancelled_booked_goods_plus_recorded_freight_not_collected_cash_or_net_profit'},
  daily,chartFrom:daily.at(0)?.day??null,chartTo:daily.at(-1)?.day??null}
}
