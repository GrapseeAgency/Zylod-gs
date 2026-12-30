import type { Prisma } from '@prisma/client'
import { PaymentConflict, validAmount } from '@/lib/order-payments'

export class WalletFundingConflict extends PaymentConflict {
  constructor(readonly code:'wallet_currency_unsupported'|'topup_currency_unsupported'|'wallet_balance_requires_review'|'wallet_balance_changed',message:string){super(message,409)}
}
export function assertBdtCreditDestination(currency:string|undefined){
  if(currency!==undefined&&currency!=='BDT')throw new WalletFundingConflict('wallet_currency_unsupported','Only BDT wallets support these top-ups. No currency conversion was made.')
}
export async function postBdtCredit(tx:Prisma.TransactionClient,topup:{userId:string;amount:number;currency:string}){
  if(topup.currency!=='BDT')throw new WalletFundingConflict('topup_currency_unsupported','This top-up is not recorded in BDT. Reconcile its denomination before crediting.')
  if(!validAmount(topup.amount))throw new PaymentConflict('Invalid top-up amount.',422)
  const wallet=await tx.wallets.upsert({where:{userId:topup.userId},update:{},create:{userId:topup.userId,currency:'BDT',balance:0},select:{id:true,currency:true,balance:true}})
  assertBdtCreditDestination(wallet.currency)
  const before=Math.round(wallet.balance*100),amount=Math.round(topup.amount*100),after=before+amount
  if(!Number.isSafeInteger(before)||!Number.isSafeInteger(after)||Math.abs(wallet.balance-before/100)>1e-8)throw new WalletFundingConflict('wallet_balance_requires_review','The stored BDT balance needs reconciliation.')
  const posted=await tx.wallets.updateMany({where:{id:wallet.id,userId:topup.userId,currency:'BDT',balance:wallet.balance},data:{balance:after/100}})
  if(posted.count!==1)throw new WalletFundingConflict('wallet_balance_changed','The wallet changed; refresh the recorded balance before crediting.')
  return {walletId:wallet.id,balanceBefore:wallet.balance,balanceAfter:after/100}
}
