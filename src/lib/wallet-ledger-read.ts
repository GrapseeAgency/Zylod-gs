import {postingDenomination} from './wallet-posting-denomination'
import {db} from '@/lib/db'
import type {walletTransactions} from '@prisma/client'

export const ledgerDirection = (n:number) => n>0?'credit':n<0?'debit':'zero'
/** No description parsing. A posted wallet record alone cannot identify a
 * payout destination, attest external transfer, or establish a zero fee. */
export function ledgerRow(t:walletTransactions) {
  return {
    id:t.id,type:t.type,amount:t.amount,balanceAfter:t.balanceAfter,...postingDenomination(t),
    description:t.description,relatedEntityId:t.relatedEntityId,createdAt:t.createdAt.toISOString(),
    status:'recorded' as const,direction:ledgerDirection(t.amount),
  }
}
export function maskedDestination(raw:string|null):string|null {
  if(!raw?.trim())return null
  const candidate=raw.replace(/[\s-]/g,'').replace(/[০-৯]/g,x=>String(x.charCodeAt(0)-'০'.charCodeAt(0)))
  return /^\d{6,34}$/.test(candidate)?'•••• '+candidate.slice(-4):'••••'
}
const noEvidence={basis:'wallet_record_only',paymentMethod:null as string|null,fee:null as number|null,
  maskedBeneficiary:null as string|null,settledAt:null as string|null}
/** Read only an explicitly linked source with the same owner, amount, rail
 * and record. References, operator statements and raw destinations are not
 * copied into the public wallet view. Historic unlinked payouts stay unlinked. */
export async function walletLedgerEvidence(t:walletTransactions,userId:string){
  const {currency}=postingDenomination(t)
  if(!t.relatedEntityId || !currency)return noEvidence
  if(t.type==='deposit' && t.amount>0){
    // Manual verification writes the topup ID; the existing provider credit
    // writer stores its verified gateway transaction reference instead.
    // A gateway reference is unique only within a provider. Ambiguous
    // historical matches cannot identify a method.
    const matches=await db.walletTopups.findMany({where:{userId,status:'credited',amount:t.amount,currency,
      OR:[{id:t.relatedEntityId},{gatewayTrxId:t.relatedEntityId,creditedAt:{not:null}}]},select:{provider:true},take:2})
    return matches.length===1?{...noEvidence,basis:'credited_topup',paymentMethod:matches[0].provider}:noEvidence
  }
  if(t.type!=='withdrawal' || t.amount>=0 || currency!=='BDT')return noEvidence
  const transfers=await db.outboundTransferRecords.findMany({
    where:{ledgerEntryId:t.relatedEntityId,beneficiaryUserId:userId,amount:-t.amount,rail:{in:['seller_payout','buyer_payout']}},
    select:{rail:true,method:true,reference:true,settledAt:true},take:2,
  })
  if(transfers.length!==1)return noEvidence
  const e=transfers[0]
  const match={id:t.relatedEntityId,amount:-t.amount,status:'completed',method:e.method,reference:e.reference}
  const fields={destination:true,fee:true,processedAt:true}
  const payout=e.rail==='buyer_payout'?await db.buyerPayouts.findFirst({where:{...match,userId},select:fields})
    :await db.sellerPayouts.findFirst({where:{...match,supplier:{userId}},select:fields})
  if(!payout?.processedAt)return noEvidence
  return {basis:'operator_attested_payout',paymentMethod:e.method,fee:payout.fee,
    maskedBeneficiary:maskedDestination(payout.destination),settledAt:e.settledAt.toISOString()}
}
