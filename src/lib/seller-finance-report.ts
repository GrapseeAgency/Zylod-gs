import {Prisma} from '@prisma/client'
import {earningsPeriod,supplierEarnings} from './supplier-earnings'
import {stockOwner,StockIssue} from './owned-stock-register'
type Tx=Prisma.TransactionClient
export function financeReportPeriod(q:URLSearchParams){
 if([...q.keys()].some(k=>!['period','from','to'].includes(k)||q.getAll(k).length!==1))throw new StockIssue(400,'INVALID_REPORT_RANGE')
 const p=new URLSearchParams(q);if(!p.has('period'))p.set('period','30d')
 let period;try{period=earningsPeriod(p)}catch{throw new StockIssue(400,'INVALID_REPORT_RANGE')}
 if(period.start&&period.end&&period.end.getTime()-period.start.getTime()>366*86400000)throw new StockIssue(400,'REPORT_RANGE_TOO_LONG')
 return period
}
type Amount={total:number|null;knownAmount:number|null;unknownCount:number;recordCount:number}
const allowed=['held_seller_proceeds','supplier_external'] as const
const sum=(a:{minor:number,n:bigint,bad:bigint}):Amount=>{const safe=Number.isSafeInteger(Number(a.minor)),known=safe?Number(a.minor)/100:null;return{total:Number(a.bad)===0?known:null,knownAmount:known,unknownCount:Number(a.bad),recordCount:Number(a.n)}}
export async function sellerFinanceReport(tx:Tx,owner:string,period:ReturnType<typeof financeReportPeriod>){
 const shop=await stockOwner(tx,owner),earn=await supplierEarnings(tx,owner,shop.id,period),window=(c:Prisma.Sql)=>period.start&&period.end?Prisma.sql`AND ${c}>=${period.start} AND ${c}<${period.end}`:Prisma.empty
 // A balanced sum alone is not an allocation: every line must match the
 // same recorded claim, buyer and BDT funding pool. A direct payment by a
 // supplier has one payer; it cannot be one side of a multi-party transfer.
 const completeSplit=Prisma.sql`f.amount>0 AND f.amount=ROUND(f.amount*100)/100.0 AND f.amount<=900719925474
 AND (SELECT COUNT(*) FROM refundFundingAllocations x WHERE x.refundId=f.id)>0
 AND (SELECT TOTAL(ROUND(x.amount*100)) FROM refundFundingAllocations x WHERE x.refundId=f.id)=ROUND(f.amount*100)
 AND NOT EXISTS(SELECT 1 FROM refundFundingAllocations x WHERE x.refundId=f.id GROUP BY x.supplierId HAVING COUNT(*)>1)
 AND NOT EXISTS(SELECT 1 FROM refundFundingAllocations x WHERE x.refundId=f.id AND x.source='supplier_external' AND EXISTS(SELECT 1 FROM refundFundingAllocations y WHERE y.refundId=f.id AND y.id!=x.id))
 AND NOT EXISTS(SELECT 1 FROM refundFundingAllocations x LEFT JOIN escrowAccounts hx ON hx.id=x.escrowAccountId WHERE x.refundId=f.id AND
 (x.orderId!=f.orderId OR x.returnRequestId!=f.returnRequestId OR x.amount<=0 OR x.amount!=ROUND(x.amount*100)/100.0 OR x.amount>900719925474 OR x.source NOT IN ('held_seller_proceeds','supplier_external')
 OR hx.id IS NULL OR hx.fundingCurrency IS NOT 'BDT' OR hx.orderId!=f.orderId OR hx.buyerId!=f.buyerId OR hx.supplierId!=x.supplierId OR
 NOT EXISTS(SELECT 1 FROM returnRequestItems ii JOIN orderItems it ON it.id=ii.orderItemId JOIN subOrders ss ON ss.id=it.subOrderId WHERE ii.returnRequestId=f.returnRequestId AND ss.orderId=f.orderId AND ss.supplierId=x.supplierId AND ii.quantity>0 AND ii.quantity<=it.quantity)))`
 // Report only the shop's recorded funding share. A buyer-refund face
 // value, a bank reference and a returned shipment are not this seller's expense.
 const rows=await tx.$queryRaw<{source:string,minor:number,n:bigint,bad:bigint}[]>(Prisma.sql`WITH shares AS(
 SELECT a.source,a.amount,CASE WHEN a.source IN ('held_seller_proceeds','supplier_external') AND a.amount>0 AND a.amount=ROUND(a.amount*100)/100.0 AND a.amount<=900719925474 AND
 f.id IS NOT NULL AND f.status='processed' AND f.amount>0 AND f.amount=ROUND(f.amount*100)/100.0 AND f.orderId=a.orderId AND f.returnRequestId=a.returnRequestId AND r.id IS NOT NULL AND r.orderId=a.orderId AND r.buyerId=f.buyerId AND o.buyerId=f.buyerId AND h.id IS NOT NULL AND h.supplierId=a.supplierId AND h.orderId=a.orderId AND h.buyerId=f.buyerId
 AND EXISTS(SELECT 1 FROM returnRequestItems ri JOIN orderItems i ON i.id=ri.orderItemId JOIN subOrders s ON s.id=i.subOrderId WHERE ri.returnRequestId=r.id AND s.supplierId=a.supplierId AND s.orderId=o.id AND ri.quantity>0 AND ri.quantity<=i.quantity)
 AND ${completeSplit}
 THEN 1 ELSE 0 END ok FROM refundFundingAllocations a LEFT JOIN refunds f ON f.id=a.refundId LEFT JOIN returnRequests r ON r.id=a.returnRequestId LEFT JOIN orders o ON o.id=a.orderId LEFT JOIN escrowAccounts h ON h.id=a.escrowAccountId WHERE a.supplierId=${shop.id} ${window(Prisma.sql`a.createdAt`)}
 ) SELECT source,TOTAL(CASE WHEN ok=1 THEN ROUND(amount*100) ELSE 0 END) minor,COUNT(*) n,COUNT(CASE WHEN ok=0 THEN 1 END) bad FROM shares GROUP BY source`)
 const missing=await tx.$queryRaw<{n:bigint}[]>(Prisma.sql`SELECT count(*) n FROM refunds f JOIN returnRequests r ON r.id=f.returnRequestId AND r.orderId=f.orderId AND r.buyerId=f.buyerId JOIN orders o ON o.id=r.orderId AND o.buyerId=r.buyerId WHERE f.status='processed' ${window(Prisma.sql`f.createdAt`)}
 AND EXISTS(SELECT 1 FROM returnRequestItems ri JOIN orderItems i ON i.id=ri.orderItemId JOIN subOrders s ON s.id=i.subOrderId WHERE ri.returnRequestId=r.id AND s.orderId=r.orderId AND s.supplierId=${shop.id})
 AND NOT EXISTS(SELECT 1 FROM refundFundingAllocations a WHERE a.refundId=f.id AND a.supplierId=${shop.id})
 AND NOT (${completeSplit})`)
 // The retained payout filing has a separate fee field. Report it as a
 // filing value only on matched payout evidence, never as provider charges
 // or the marketplace's sales commission. Broken/unstamped joins stay unknown.
 const [payoutFees]=await tx.$queryRaw<{minor:number,n:bigint,bad:bigint}[]>(Prisma.sql`WITH fees AS (SELECT p.fee,CASE WHEN e.id IS NOT NULL AND p.amount>0 AND e.amount=p.amount AND e.method=p.method AND e.reference=p.reference AND e.referenceKey=UPPER(TRIM(p.reference)) AND LENGTH(TRIM(e.statementLocator))>0 AND LENGTH(TRIM(e.attestedById))>0 AND p.fee>=0 AND p.fee=ROUND(p.fee*100)/100.0 AND p.fee<=900719925474 THEN 1 ELSE 0 END ok
 FROM sellerPayouts p LEFT JOIN outboundTransferRecords e ON e.rail='seller_payout' AND e.ledgerEntryId=p.id AND e.beneficiaryUserId=${owner} WHERE p.supplierId=${shop.id} AND p.status='completed' ${window(Prisma.sql`COALESCE(e.settledAt,p.processedAt)`)})
 SELECT TOTAL(CASE WHEN ok=1 THEN ROUND(fee*100) ELSE 0 END) minor, COUNT(*) n,COUNT(CASE WHEN ok=0 THEN 1 END) bad FROM fees`)
 const unknownLegacy=Number(missing[0].n),invalidSource=rows.filter(v=>!(allowed as readonly string[]).includes(v.source)).reduce((n,v)=>n+Number(v.n),0)
 const sides=Object.fromEntries(allowed.map(source=>[source,sum(rows.find(r=>r.source===source)??{minor:0,n:BigInt(0),bad:BigInt(0)})])) as Record<typeof allowed[number],Amount>
 const total=sum(rows.reduce((v,r)=>({minor:v.minor+Number(r.minor),bad:v.bad+r.bad,n:v.n+r.n}),{minor:0,n:BigInt(0),bad:BigInt(0)}));total.unknownCount+=unknownLegacy;total.recordCount+=unknownLegacy;if(total.unknownCount)total.total=null
 return{ownerId:owner,supplierProfileId:shop.id,period:earn.period,currency:'BDT',bookedGoodsAndFreight:earn.bookedGoodsAndFreight,postedSellerWalletReleases:earn.postedWalletReleases,recordedExternalPayouts:earn.recordedExternalPayouts,recordedPayoutFilingFees:sum(payoutFees),payoutFeeScope:'stored_payout_filing_field_not_bank_charge_or_sales_commission',sellerRefundFunding:{aggregate:total,fromHeldProceeds:sides.held_seller_proceeds,recordedSellerExternalFunding:sides.supplier_external,legacyShareUnknown:unknownLegacy,unclassifiedAllocationRecords:invalidSource},commissionFees:{availability:'not_recorded',amount:null},recognizedTax:{availability:'not_recorded',amount:null},netProfit:{availability:'not_reconciled',amount:null},vatInvoiceIssuanceAvailable:false,statementScope:'participating_supplier',bankArrivalConfirmed:false,dateBases:{bookings:'shipment_placed_at',wallet:'wallet_posted_at',payout:'operator_settlement_at_or_processed_at',refundAllocation:'allocation_recorded_at',unallocatedRefund:'refund_filed_at'}}
}
type Report=Awaited<ReturnType<typeof sellerFinanceReport>>
function field(x:string|number|null){if(x===null)return '';const s=String(x);return '"'+(/^[=+@\-\t\r]/.test(s)?"'":'')+s.replaceAll('"','""')+'"'}
export function sellerFinanceCsv(r:Report){
 const rows:(string|number|null)[][]=[['source','period','dhaka_from','dhaka_through','currency','known_amount','reconciled_total','record_count','unknown_count','date_basis','availability']]
 const measured=(id:string,m:Amount,date:string)=>rows.push([id,r.period.mode,r.period.from,r.period.to,'BDT',m.knownAmount,m.total,m.recordCount,m.unknownCount,date,m.total===null?'partial_or_unknown':'recorded'])
 measured('booked_goods_and_recorded_freight',r.bookedGoodsAndFreight,r.dateBases.bookings);measured('posted_seller_wallet_releases',r.postedSellerWalletReleases,r.dateBases.wallet);measured('operator_attested_external_payouts',r.recordedExternalPayouts,r.dateBases.payout);measured('recorded_payout_filing_fees',r.recordedPayoutFilingFees,r.dateBases.payout);measured('supplier_refund_funding',r.sellerRefundFunding.aggregate,'allocation_or_unallocated_refund_filing');measured('refund_share_from_held_proceeds',r.sellerRefundFunding.fromHeldProceeds,r.dateBases.refundAllocation);measured('recorded_external_seller_refund_share',r.sellerRefundFunding.recordedSellerExternalFunding,r.dateBases.refundAllocation)
 for(const [n,v] of [['commission_fees',r.commissionFees.availability],['recognized_tax',r.recognizedTax.availability],['net_profit',r.netProfit.availability]])rows.push([n,r.period.mode,r.period.from,r.period.to,'BDT',null,null,null,null,null,v])
 return '\uFEFF'+rows.map(row=>row.map(field).join(',')).join('\r\n')+'\r\n'
}
