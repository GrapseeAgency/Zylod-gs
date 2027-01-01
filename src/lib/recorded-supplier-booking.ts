import {Prisma} from '@prisma/client'
import {ordinaryTotalRule} from './ordinary-settlement'
/** Values are booked supplier statement amounts, NOT money paid or an escrow
 * allocation. A four-place wholesale basis may be rounded for a statement
 * only if the exact original shipment carries the same published subtotal
 * and rule. No guesses from current catalog, payment status or price. */
export const bookedRows=(supplier:string,predicate:Prisma.Sql)=>Prisma.sql`
 WITH input AS (
  SELECT s.id,s.orderId,s.supplierId,s.createdAt,s.subtotal,s.shippingCost,s.status,o.orderNumber,o.paymentStatus,
   CASE WHEN json_valid(o.financialSnapshot) THEN o.financialSnapshot ELSE '{}' END snap
  FROM subOrders s JOIN orders o ON o.id=s.orderId WHERE s.supplierId=${supplier} AND s.status!='cancelled' ${predicate}
 ), measured AS (
  SELECT i.*,CASE WHEN i.subtotal>=0 AND i.subtotal<=900719925474 AND ROUND(i.subtotal*100)/100.0=i.subtotal
    THEN CAST(ROUND(i.subtotal*100) AS INTEGER)
   WHEN i.subtotal>=0 AND i.subtotal<=900719925474 AND ROUND(i.subtotal*10000)/10000.0=i.subtotal
    AND json_extract(i.snap,'$.version')=2 AND json_extract(i.snap,'$.purchaseTotalRule')=${ordinaryTotalRule}
    AND json_type(i.snap,'$.shipments')='array'
    AND (SELECT COUNT(*)=1 AND SUM(CASE WHEN json_extract(j.value,'$.supplierId')=i.supplierId
     AND json_type(j.value,'$.subtotal') IN ('integer','real')
     AND json_extract(j.value,'$.subtotal')=CAST((CAST(ROUND(i.subtotal*10000) AS INTEGER)+50)/100 AS INTEGER)/100.0
     AND (json_type(j.value,'$.shipping')='null' AND i.shippingCost IS NULL OR
        json_type(j.value,'$.shipping') IN ('integer','real') AND json_extract(j.value,'$.shipping')=i.shippingCost)
     THEN 1 ELSE 0 END)=1 FROM json_each(i.snap,'$.shipments') j
     WHERE json_extract(CASE WHEN j.type='object' THEN j.value ELSE '{}' END,'$.id')=i.id)
    THEN CAST((CAST(ROUND(i.subtotal*10000) AS INTEGER)+50)/100 AS INTEGER)
   END goodsMinor,
   CASE WHEN i.shippingCost IS NULL THEN 0 WHEN i.shippingCost>=0 AND i.shippingCost<=900719925474
     AND i.shippingCost=ROUND(i.shippingCost*100)/100.0 THEN CAST(ROUND(i.shippingCost*100) AS INTEGER) END freightMinor
  FROM input i
 ), book AS (SELECT *,goodsMinor+freightMinor AS amountMinor FROM measured)`
