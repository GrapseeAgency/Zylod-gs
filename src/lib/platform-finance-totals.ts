import { db } from '@/lib/db'
const money=(n:number)=>Math.round(n*100)/100

/** Actual order consideration, not marketplace revenue, cash available,
 * settlement funds, or profit. Wallet tender counts as order consideration,
 * and a supplier-direct external refund reduces what the buyer retained.
 * Platform fees/revenue are not recorded by an approved fee ledger. */
export async function platformFinanceTotals(){
  const [receipts,returns,cancellations,legacy,undated]=await Promise.all([
    db.payments.aggregate({where:{status:'success'},_sum:{amount:true}}),
    db.refunds.aggregate({where:{status:'processed'},_sum:{amount:true}}),
    db.outboundTransferRecords.aggregate({where:{rail:'cancellation_refund'},_sum:{amount:true}}),
    db.payments.aggregate({where:{status:'refunded'},_sum:{amount:true},_count:{_all:true}}),
    db.payments.count({where:{status:'success',paidAt:null}}),
  ])
  const gross=money(receipts._sum.amount??0)
  const returnsAmount=money(returns._sum.amount??0),cancellationAmount=money(cancellations._sum.amount??0)
  const recordedRefunds=money(returnsAmount+cancellationAmount)
  return {
    verifiedGrossOrderReceiptsBDT:gross,
    recordedReturnRefundsBDT:returnsAmount,
    recordedCancellationRefundsBDT:cancellationAmount,
    recordedRefundsBDT:recordedRefunds,
    netRecordedOrderConsiderationBDT:money(gross-recordedRefunds),
    platformRevenueBDT:null,
    platformRevenueStatus:'not_recorded' as const,
    legacyRefundedPaymentRows:legacy._count._all,
    legacyRefundedPaymentAmountBDT:money(legacy._sum.amount??0),
    undatedVerifiedReceiptCount:undated,
    reconciliationNeeded:legacy._count._all>0||undated>0||recordedRefunds>gross,
  }
}
