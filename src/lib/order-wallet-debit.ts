import type { Prisma } from '@prisma/client'
import { accountWithdrawalHolds } from '@/lib/account-wallet-holds'

export class WalletInsufficientError extends Error {
  constructor(readonly balance:number){super('Insufficient wallet balance for this order')}
}
export class WalletReviewError extends Error {
  constructor(readonly code:'wallet_currency_unsupported'|'wallet_balance_requires_review'|'wallet_balance_changed',message:string){super(message)}
}

export function requireBdtWallet(currency:string){
  if(currency!=='BDT')throw new WalletReviewError('wallet_currency_unsupported','This checkout accepts a BDT wallet only. Choose another payment method. No currency conversion was made.')
}
// Existing Float columns may carry insignificant binary representation noise.
// A material fraction of a poisha or unsafe ledger amount is never converted.
function minor(value:number){
  const units=Math.round(value*100)
  if(!Number.isFinite(value)||!Number.isSafeInteger(units)||Math.abs(value-units/100)>1e-8)throw new WalletReviewError('wallet_balance_requires_review','The recorded BDT balance or order amount needs review before wallet payment.')
  return units
}
export async function debitOrderWallet(tx:Prisma.TransactionClient,userId:string,orderTotal:number){
  const wallet=await tx.wallets.findUnique({where:{userId},select:{id:true,balance:true,currency:true}})
  if(!wallet)throw new WalletInsufficientError(0)
  requireBdtWallet(wallet.currency)
  const {totalHeld}=await accountWithdrawalHolds(tx,userId)
  if(totalHeld===null)throw new WalletReviewError('wallet_balance_requires_review','The recorded withdrawal holds need review before wallet payment.')
  const balance=minor(wallet.balance),held=minor(totalHeld),due=minor(orderTotal)
  if(held<0||due<=0)throw new WalletReviewError('wallet_balance_requires_review','The recorded BDT hold or order amount needs review before wallet payment.')
  const available=Math.max(0,balance-held)
  if(available<due)throw new WalletInsufficientError(available/100)
  const balanceAfter=(balance-due)/100
  const posted=await tx.wallets.updateMany({where:{id:wallet.id,userId,currency:'BDT',balance:wallet.balance},data:{balance:balanceAfter}})
  if(posted.count!==1)throw new WalletReviewError('wallet_balance_changed','The wallet changed. Refresh and review your payment choice.')
  return {walletId:wallet.id,balanceAfter,currency:wallet.currency}
}
