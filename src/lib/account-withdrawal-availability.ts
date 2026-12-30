import type {Prisma} from '@prisma/client'
import {accountWithdrawalHolds} from '@/lib/account-wallet-holds'
import {PayoutConflict} from '@/lib/payouts'

type Account = {currency:string;balance:number}
type Holds = Awaited<ReturnType<typeof accountWithdrawalHolds>>
export class WithdrawalFundsConflict extends PayoutConflict {
 constructor(readonly code:string,message:string,status=409){super(message,status)}
}
export function withdrawalProjection(wallet:Account|null,holds:Holds){
 const minor=wallet?Math.round(wallet.balance*100):null
 const valid=minor!==null&&Number.isSafeInteger(minor)&&minor>=0&&Math.abs(wallet!.balance-minor/100)<=1e-8
 const state=!wallet?'not_opened':wallet.currency!=='BDT'?'incompatible':!valid||holds.totalHeld===null?'unavailable':'recorded'
 const available=state==='recorded'?Math.max(0,minor!-Math.round(holds.totalHeld!*100))/100:null
 return {state,currency:wallet?.currency??null,recordedBalance:wallet?.balance??null,balance:state==='recorded'?minor!/100:null,onHold:holds.totalHeld,available,buyerHeld:holds.buyerHeld,supplierHeld:holds.supplierHeld}
}
export async function reviewedWithdrawalFunds(tx:Prisma.TransactionClient,userId:string,wallet:Account){
 const view=withdrawalProjection(wallet,await accountWithdrawalHolds(tx,userId))
 if(view.state==='incompatible')throw new WithdrawalFundsConflict('wallet_currency_unsupported','This BDT withdrawal cannot be posted against the recorded wallet currency. No currency conversion was made.')
 if(view.available===null||view.onHold===null)throw new WithdrawalFundsConflict('wallet_balance_requires_review','The wallet balance or withdrawal holds need reconciliation.')
 return {available:view.available,onHold:view.onHold}
}
export async function postBdtWithdrawal(tx:Prisma.TransactionClient,wallet:Account&{userId:string;id:string},amount:number){
 const {onHold}=await reviewedWithdrawalFunds(tx,wallet.userId,wallet)
 const gross=Math.round(wallet.balance*100),allHeld=Math.round(onHold*100),due=Math.round(amount*100)
 if(!Number.isSafeInteger(due)||due<=0||Math.abs(amount-due/100)>1e-8||allHeld<due||allHeld>gross)throw new WithdrawalFundsConflict('withdrawal_holds_require_review','Reconcile the recorded holds before posting this external withdrawal. No transfer is initiated here.')
 const balanceAfter=(gross-due)/100
 const posted=await tx.wallets.updateMany({where:{id:wallet.id,userId:wallet.userId,currency:'BDT',balance:wallet.balance},data:{balance:balanceAfter}})
 if(posted.count!==1)throw new WithdrawalFundsConflict('wallet_balance_changed','The wallet changed. Check the recorded balance before posting.')
 return balanceAfter
}
