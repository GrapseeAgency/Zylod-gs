import {db} from './db'
import {recordedOrderPurchaseBases,purchaseBasisForOrderItem} from './order-restoration-basis'
import {orderPurchaseQuantitySummary} from './order-purchase-quantity-summary'
import type {Prisma} from '@prisma/client'
import {utcDay} from './commercial-report-window'

/** Current paid, non-cancelled/non-returned booking cohort; this is not
 * recognized revenue, a receipt date, cash balance or net remittance. */
export const currentlyPaidBooking={status:{notIn:['cancelled','returned']},order:{paymentStatus:'paid'}} satisfies Prisma.subOrdersWhereInput
const lineValueScope='Recorded paid-order item values before order-level discounts/refunds, by shipment placement date. Excludes cancelled/returned shipments; not recognized revenue, cash or remittance.'
export const supplierCommercialLineScope=lineValueScope

export async function supplierPaidCommercialLines(supplierIds:string[],start:Date|null=null,end:Date|null=null){
 const rows=await db.orderItems.findMany({
  where:{subOrder:{supplierId:{in:supplierIds},...currentlyPaidBooking,...(start&&end?{createdAt:{gte:start,lt:end}}:{})}},
  select:{id:true,quantity:true,totalPrice:true,productId:true,subOrderId:true,
   product:{select:{name:true,category:{select:{name:true}},basePrice:true,stockQuantity:true,ratingAvg:true}},
   subOrder:{select:{createdAt:true,order:{select:{id:true,financialSnapshot:true}}}}},
 })
 const bases=new Map<string,ReturnType<typeof recordedOrderPurchaseBases>>()
 return rows.map(row=>{
  const order=row.subOrder.order
  if(!bases.has(order.id))bases.set(order.id,recordedOrderPurchaseBases(order.financialSnapshot))
  return {...row,purchaseBasis:purchaseBasisForOrderItem(bases.get(order.id),row.id,row.quantity)}
 })
}
export type CommercialLine=Awaited<ReturnType<typeof supplierPaidCommercialLines>>[number]
const money=(n:number)=>Math.round(n*100)/100
export function summarizeSupplierCommercialLines(lines:CommercialLine[],chartDays:string[]){
 const groups=new Map<string,CommercialLine[]>(),daily=new Map(chartDays.map(d=>[d,0]))
 let rawGMV=0,legacyUnits=0
 const shipments=new Set<string>()
 for(const line of lines){
  rawGMV+=line.totalPrice;legacyUnits+=line.quantity
  shipments.add(line.subOrderId)
  const key=utcDay(line.subOrder.createdAt)
  if(daily.has(key))daily.set(key,daily.get(key)!+line.totalPrice)
  const group=groups.get(line.productId)
  if(group)group.push(line);else groups.set(line.productId,[line])
 }
 const products=[...groups.entries()].map(([id,rows])=>{
  const gross=rows.reduce((n,r)=>n+r.totalPrice,0)
  const p=rows[0].product
  return {id,name:p.name,unitsSold:rows.reduce((n,r)=>n+r.quantity,0),revenue:money(gross),grossPaidLineValueBDT:money(gross),quantitySummary:orderPurchaseQuantitySummary(rows),lineCount:rows.length,rating:p.ratingAvg,category:p.category?.name??'General',basePrice:p.basePrice,stockQuantity:p.stockQuantity}
 }).sort((a,b)=>b.grossPaidLineValueBDT-a.grossPaidLineValueBDT||a.id.localeCompare(b.id))
 return {overview:{gmv:money(rawGMV),grossPaidLineValueBDT:money(rawGMV),totalOrders:shipments.size,unitsSold:legacyUnits,lineCount:lines.length,quantitySummary:orderPurchaseQuantitySummary(lines),aov:shipments.size?money(rawGMV/shipments.size):0,conversionRate:null,pageViews:null},
  salesPerformance:chartDays.map(date=>({date,bdt:money(daily.get(date)??0)})),products}
}
