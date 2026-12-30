import { Prisma } from '@prisma/client'
import { db } from './db'

const months = new Intl.DateTimeFormat('en-US', {month:'short',timeZone:'UTC'})
const dhakaYearMonth = new Intl.DateTimeFormat('en-CA',{year:'numeric',month:'2-digit',timeZone:'Asia/Dhaka'})
function calendar(now:Date) {
  const parts=dhakaYearMonth.formatToParts(now)
  const year=Number(parts.find(x=>x.type==='year')!.value),month=Number(parts.find(x=>x.type==='month')!.value)-1
  return Array.from({length:6},(_,i)=>{
    const d=new Date(Date.UTC(year,month-5+i,1))
    return {monthKey:d.toISOString().slice(0,7),month:months.format(d),receivedBDT:0,refundedBDT:0,amount:0}
  })
}

type AmountRow={period:string;kind:string;cents:bigint;count:bigint}
type BookingRow={orders:bigint;booked:bigint;active:bigint;coupon:bigint;couponOrders:bigint;couponCovered:bigint;statusOnly:bigint}
/** Read-only dashboard: event-time money records, not order/payment status or voucher face values.
 * Never interpret receipts, refund funding legs or settlement evidence as extra payments. */
export async function buyerDashboardFinances(buyerId:string,now=new Date()) {
  const spendingData=calendar(now)
  const first=spendingData[0].monthKey,last=spendingData[5].monthKey
  const [events,[booking]]=await db.$transaction([
    db.$queryRaw<AmountRow[]>(Prisma.sql`
      WITH mine AS (SELECT id FROM orders WHERE buyerId=${buyerId}),
      events(orderId,kind,at,amount) AS (
        SELECT o.id,CASE p.status WHEN 'success' THEN 'received' ELSE 'pending' END,p.paidAt,p.amount
          FROM payments p JOIN mine o ON o.id=p.orderId WHERE p.status IN ('success','pending')
        UNION ALL SELECT o.id,'refund',r.createdAt,r.amount FROM refunds r JOIN mine o ON o.id=r.orderId WHERE r.status='processed'
        UNION ALL SELECT o.id,'refund',r.settledAt,r.amount FROM outboundTransferRecords r JOIN mine o ON o.id=r.ledgerEntryId
          WHERE r.rail='cancellation_refund'
      ), dated AS (SELECT *,strftime('%Y-%m',at/1000.0,'unixepoch','+6 hours') AS m FROM events),
      buckets AS (
        SELECT orderId,kind,CASE WHEN m IS NULL THEN 'undated' WHEN m<${first} THEN 'before'
        WHEN m>${last} THEN 'after' ELSE m END period,sum(amount) value,count(*) n FROM dated GROUP BY orderId,kind,period
      ), rolling AS (
        SELECT *,sum(value) OVER (PARTITION BY orderId,kind ORDER BY CASE period WHEN 'before' THEN 0 WHEN 'after' THEN 2 WHEN 'undated' THEN 3 ELSE 1 END,period) running FROM buckets
      ), rounded AS (
        SELECT *,CAST(round(running*100) AS INTEGER) cumulative FROM rolling
      ), apportioned AS (
        SELECT *,cumulative - lag(cumulative,1,0) OVER (PARTITION BY orderId,kind ORDER BY CASE period WHEN 'before' THEN 0 WHEN 'after' THEN 2 WHEN 'undated' THEN 3 ELSE 1 END,period) cents FROM rounded
      )
      SELECT kind,period,sum(cents) cents,sum(n) count FROM apportioned GROUP BY kind,period`),
    db.$queryRaw<BookingRow[]>(Prisma.sql`
      WITH mine AS (SELECT id,totalAmount,paymentStatus,CASE WHEN json_valid(checkoutReceipt) THEN checkoutReceipt ELSE '{}' END receipt
        FROM orders WHERE buyerId=${buyerId}),
      extracted AS (SELECT *,json_extract(receipt,'$.data.couponApplied.discount') goods,
        json_extract(receipt,'$.data.shippingDiscount.amount') freight,
        json_type(receipt,'$.data.couponApplied') goodsType,json_type(receipt,'$.data.shippingDiscount') freightType
        FROM mine),
      tagged AS (SELECT *,CASE WHEN json_extract(receipt,'$.success')=1 AND json_extract(receipt,'$.data.orderId')=id
        AND (goodsType='null' OR (goodsType='object' AND typeof(goods) IN ('integer','real') AND goods>=0))
        AND (freightType='null' OR (freightType='object' AND typeof(freight) IN ('integer','real') AND freight>=0))
        THEN 1 ELSE 0 END covered FROM extracted)
      SELECT count(*) orders,CAST(round(coalesce(sum(totalAmount),0)*100) AS INTEGER) booked,
        coalesce(sum(EXISTS(SELECT 1 FROM subOrders so WHERE so.orderId=tagged.id AND so.status IN ('pending','confirmed','packed','shipped'))),0) active,
        CAST(coalesce(sum(CASE WHEN covered=1 THEN round((coalesce(goods,0)+coalesce(freight,0))*100) ELSE 0 END),0) AS INTEGER) coupon,
        coalesce(sum(CASE WHEN covered=1 AND (coalesce(goods,0)+coalesce(freight,0))>0 THEN 1 ELSE 0 END),0) couponOrders,
        coalesce(sum(covered),0) couponCovered,
        coalesce(sum(CASE WHEN paymentStatus IN ('paid','refunded') AND NOT EXISTS(SELECT 1 FROM payments p WHERE p.orderId=tagged.id AND p.status='success') THEN 1 ELSE 0 END),0) statusOnly FROM tagged`)
  ])
  const sum=(kind:string,period?:string)=>events.filter(x=>x.kind===kind&&(!period||x.period===period)).reduce((a,x)=>a+Number(x.cents),0)
  const count=(kind:string,period:string)=>Number(events.find(x=>x.kind===kind&&x.period===period)?.count??0)
  const received=sum('received'),refunded=sum('refund')
  let periodReceived=0,periodRefunded=0
  for(const m of spendingData){
    const r=sum('received',m.monthKey),f=sum('refund',m.monthKey)
    m.receivedBDT=r/100;m.refundedBDT=f/100;m.amount=(r-f)/100;periodReceived+=r;periodRefunded+=f
  }
  return {
    stats:{totalOrders:Number(booking.orders),totalSpentBDT:(received-refunded)/100,activeOrders:Number(booking.active),
      totalSavingsBDT:Number(booking.coupon)/100},
    couponSavings:Number(booking.couponOrders),spendingData,
    money:{currency:'BDT',timeZone:'Asia/Dhaka',bookedOrderValueBDT:Number(booking.booked)/100,
      statusWithoutReceiptOrders:Number(booking.statusOnly),receivedBDT:received/100,refundedBDT:refunded/100,pendingPaymentBDT:sum('pending')/100,
      periodReceivedBDT:periodReceived/100,periodRefundedBDT:periodRefunded/100,periodNetBDT:(periodReceived-periodRefunded)/100,
      undatedReceipts:count('received','undated'),undatedReceivedBDT:sum('received','undated')/100,
      couponCoveredOrders:Number(booking.couponCovered),couponUncoveredOrders:Number(booking.orders)-Number(booking.couponCovered)}
  }
}
