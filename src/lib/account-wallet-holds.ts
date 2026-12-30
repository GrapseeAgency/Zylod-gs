import type { Prisma } from '@prisma/client'

/** A wallet is unique per user, not per role. Only open withdrawal rows for
 * that same user or their actual supplier profile can reserve these funds.
 * Aggregate integer poisha on the server; avoid loading an unbounded history
 * or using the first page of the buyer/seller archive. */
export async function accountWithdrawalHolds(tx:Pick<Prisma.TransactionClient,'$queryRaw'>,userId:string){
 const sums=await tx.$queryRaw<{rail:'buyer'|'supplier';minor:number;invalid:bigint|number}[]>`
   WITH own(rail,amount) AS (
     SELECT 'buyer',p.amount FROM buyerPayouts p WHERE p.userId=${userId} AND p.status IN ('pending','processing')
     UNION ALL
     SELECT 'supplier',p.amount FROM sellerPayouts p JOIN supplierProfiles s ON s.id=p.supplierId
       WHERE s.userId=${userId} AND p.status IN ('pending','processing')
   )
   SELECT rail,TOTAL(ROUND(amount*100)) AS minor,
     MAX(CASE WHEN amount>0 AND ABS(amount-ROUND(amount*100)/100.0)<=0.00000001 AND ROUND(amount*100)<=9007199254740991 THEN 0 ELSE 1 END) AS invalid
   FROM own GROUP BY rail`
 function minor(rail:'buyer'|'supplier'){
  const row=sums.find(r=>r.rail===rail);if(!row)return 0
  return Number(row.invalid)===0&&Number.isSafeInteger(row.minor)&&row.minor>=0?row.minor:null
 }
 const buyer=minor('buyer'),supplier=minor('supplier')
 const total=buyer!==null&&supplier!==null&&Number.isSafeInteger(buyer+supplier)?buyer+supplier:null
 return {buyerHeld:buyer===null?null:buyer/100,supplierHeld:supplier===null?null:supplier/100,totalHeld:total===null?null:total/100}
}
