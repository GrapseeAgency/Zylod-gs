import { Prisma } from '@prisma/client'
import { db } from '@/lib/db'

/** A purchase is one eligible parent order, even when that order has multiple
 * shipments for this supplier. Shipment subtotals are booked merchandise after
 * recorded seller campaign discounts, not collected cash or supplier earnings. */
export async function supplierCustomerBookings(supplierId:string,page:number,limit:number) {
  const cohort=Prisma.sql`WITH per_order AS (
    SELECT o.buyerId AS buyerId,o.id AS orderId,o.placedAt AS placedAt,
      SUM(s.subtotal) AS booked,MIN(CASE WHEN s.status='delivered' THEN 1 ELSE 0 END) AS delivered
    FROM subOrders s JOIN orders o ON o.id=s.orderId
    WHERE s.supplierId=${supplierId} AND s.status NOT IN ('cancelled','returned')
    GROUP BY o.buyerId,o.id,o.placedAt
  ), by_buyer AS (
    SELECT buyerId,COUNT(*) AS ordersCount,SUM(booked) AS booked,SUM(delivered) AS deliveredCount,
      MIN(placedAt) AS firstAt,MAX(placedAt) AS lastAt FROM per_order GROUP BY buyerId
  )`
  const [totals,rows]=await db.$transaction([
    db.$queryRaw<Array<{totalCustomers:bigint;repeatCustomers:bigint;orderCount:bigint;booked:number}>>(Prisma.sql`
      ${cohort} SELECT COUNT(*) AS totalCustomers,COALESCE(SUM(CASE WHEN ordersCount>1 THEN 1 ELSE 0 END),0) AS repeatCustomers,
      COALESCE(SUM(ordersCount),0) AS orderCount,COALESCE(SUM(booked),0.0) AS booked FROM by_buyer`),
    db.$queryRaw<Array<{buyerId:string;email:string|null;fullName:string|null;businessName:string|null;
      ordersCount:bigint;booked:number;deliveredCount:bigint;firstAt:Date|bigint|string;lastAt:Date|bigint|string}>>(Prisma.sql`
      ${cohort} SELECT b.*,u.email,p.fullName,p.businessName FROM by_buyer b JOIN users u ON u.id=b.buyerId
      LEFT JOIN buyerProfiles p ON p.userId=b.buyerId ORDER BY b.booked DESC,b.buyerId ASC LIMIT ${limit} OFFSET ${(page-1)*limit}`),
  ])
  const timestamp=(v:Date|bigint|string)=>new Date(typeof v==='bigint'?Number(v):v).toISOString()
  const money=(v:number)=>Math.round(Number(v)*100)/100
  const t=totals[0],totalCustomers=Number(t.totalCustomers),totalOrders=Number(t.orderCount)
  return {
    summary:{totalCustomers,repeatCustomers:Number(t.repeatCustomers),totalOrders,
      avgOrdersPerCustomer:totalCustomers?Math.round(totalOrders/totalCustomers*100)/100:null,
      bookedMerchandiseBDT:money(t.booked),lifetimeValue:money(t.booked)},
    customers:rows.map(r=>({buyerId:r.buyerId,displayName:r.businessName||r.fullName||r.email||'Buyer',
      email:r.email??'',ordersCount:Number(r.ordersCount),totalSpent:money(r.booked),bookedMerchandiseBDT:money(r.booked),
      deliveredCount:Number(r.deliveredCount),openCount:Number(r.ordersCount)-Number(r.deliveredCount),
      repeat:Number(r.ordersCount)>1,firstOrderAt:timestamp(r.firstAt),lastOrderAt:timestamp(r.lastAt)})),
    pagination:{page,limit,total:totalCustomers,totalPages:Math.ceil(totalCustomers/limit),hasMore:page*limit<totalCustomers},
    amountScope:'Eligible supplier shipment merchandise after recorded seller discounts, including unpaid orders; not a payment, refund, seller entitlement or payout.',
  }
}
