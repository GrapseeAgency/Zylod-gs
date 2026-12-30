import { Prisma } from '@prisma/client'
import { db } from './db'
import { purchaseBasisForOrderItem, recordedOrderPurchaseBases } from './order-restoration-basis'

const money = (raw: number) => Math.round(raw * 100) / 100

/** Booked line value is before seller/order discounts, fees and refunds.
 * A parent order's payment status is a cohort filter, not an allocation of
 * its payments to a seller or a rule for recognizing accounting revenue. */
export async function supplierBookedLineLedger(supplierId: string, page: number, limit: number) {
  const where = { subOrder: { supplierId, status: { notIn: ['cancelled', 'returned'] } } }
  // Prisma SQLite stores DateTime as Unix milliseconds. Also accept ISO-8601
  // entries written by existing SQLite imports; both represent UTC instants.
  const day = Prisma.sql`CASE WHEN typeof(s.createdAt) IN ('integer','real')
    THEN strftime('%Y-%m-%d',s.createdAt / 1000.0,'unixepoch')
    ELSE strftime('%Y-%m-%d',s.createdAt) END`
  const [buckets, items] = await db.$transaction([
    db.$queryRaw<Array<{ date: string; gross: number; paidValue: number; n: bigint }>>(Prisma.sql`
      SELECT ${day} AS date, SUM(i.totalPrice) AS gross,
        SUM(CASE WHEN o.paymentStatus='paid' THEN i.totalPrice ELSE 0.0 END) AS paidValue, COUNT(*) AS n
      FROM orderItems i JOIN subOrders s ON s.id=i.subOrderId JOIN orders o ON o.id=s.orderId
      WHERE s.supplierId=${supplierId} AND s.status NOT IN ('cancelled','returned')
      GROUP BY ${day} ORDER BY date ASC`),
    db.orderItems.findMany({
      where, orderBy: [{subOrder:{createdAt:'desc'}},{id:'asc'}],take:limit,skip:(page-1)*limit,
      select:{id:true,quantity:true,unitPrice:true,totalPrice:true,product:{select:{name:true}},
        subOrder:{select:{createdAt:true,status:true,order:{select:{id:true,orderNumber:true,paymentStatus:true,financialSnapshot:true}}}}},
    }),
  ])
  const totalLines=buckets.reduce((n,d)=>n+Number(d.n),0)
  const grossLineValueBDT=money(buckets.reduce((n,d)=>n+Number(d.gross),0))
  const paidOrderLineValueBDT=money(buckets.reduce((n,d)=>n+Number(d.paidValue),0))
  const bases=new Map<string, ReturnType<typeof recordedOrderPurchaseBases>>()
  const ledger=items.map(i=>{
    const o=i.subOrder.order
    if(!bases.has(o.id)) bases.set(o.id,recordedOrderPurchaseBases(o.financialSnapshot))
    return {id:i.id,orderNumber:o.orderNumber,paymentStatus:o.paymentStatus,fulfillmentStatus:i.subOrder.status,
      date:i.subOrder.createdAt.toISOString(),productName:i.product.name,productNameSource:'current_catalog',
      quantity:i.quantity,purchaseBasis:purchaseBasisForOrderItem(bases.get(o.id),i.id,i.quantity),
      unitPrice:i.unitPrice,gross:i.totalPrice,commission:null,net:null}
  })
  return {
    summary:{grossLineValueBDT,paidOrderLineValueBDT,totalLines,
      // Legacy numeric aliases: old Android clients require both non-null.
      gross:grossLineValueBDT,recognized:paidOrderLineValueBDT,
      recognizedRevenueBDT:null,verifiedReceiptsBDT:null,processedRefundsBDT:null,sellerEntitlementBDT:null,
      commissionFees:null,deliveryDeductions:null,netRevenue:null,availableForPayout:null},
    amountScope:'Recorded eligible shipment line values before discounts, fees and refunds. Paid-order line values use parent order status only; neither total measures receipts, refunds, accounting revenue or supplier entitlement.',
    dayBasis:'UTC shipment creation date',
    dailySeries:buckets.map(d=>({date:d.date,gross:money(Number(d.gross))})),ledger,
    pagination:{page,limit,total:totalLines,totalPages:Math.ceil(totalLines/limit),hasMore:page*limit<totalLines},
  }
}
