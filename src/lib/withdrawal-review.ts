import {createHash} from 'node:crypto'
import type {Prisma} from '@prisma/client'
import {accountWithdrawalHolds} from './account-wallet-holds'
import {withdrawalProjection} from './account-withdrawal-availability'
export type WithdrawalReviewRail='buyer'|'supplier'
// Snapshot represents only the wallet and the exact totals shown. It is not
// a funds reservation or proof that a bank or phone number can receive money.
export async function withdrawalReview(tx:Prisma.TransactionClient,ownerId:string,rail:WithdrawalReviewRail){
 const wallet=await tx.wallets.findUnique({where:{userId:ownerId},select:{id:true,currency:true,balance:true}})
 const funds=withdrawalProjection(wallet,await accountWithdrawalHolds(tx,ownerId))
 const snapshot=funds.state==='recorded'&&wallet?createHash('sha256').update(JSON.stringify([1,ownerId,rail,wallet.id,wallet.currency,Math.round(wallet.balance*100),Math.round(funds.buyerHeld!*100),Math.round(funds.supplierHeld!*100)])).digest('hex'):null
 return {ownerId,rail,source:'current_withdrawal_review',snapshot,...funds,minimumBdt:50,holdCreated:false,transferInitiated:false,destinationVerified:false}
}
