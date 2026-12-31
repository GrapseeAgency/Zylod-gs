import type {Prisma} from '@prisma/client'
import {accountWithdrawalHolds} from './account-wallet-holds'
import {withdrawalProjection} from './account-withdrawal-availability'
type Tx=Prisma.TransactionClient
type Group={kind:string;currency:string|null;n:number|bigint;minor:number;bad:number|bigint;direction:string}
const currency=(s:unknown):s is string=>typeof s==='string' && /^[A-Z]{3}$/.test(s)
const units=(n:number)=>Number.isFinite(n)&&Number.isSafeInteger(Math.round(n*100))&&Math.abs(n-Math.round(n*100)/100)<=1e-8
const posted=(r:{postingCurrency:string|null;orderDebitCurrency:string|null;type:string})=>{
 const old=r.type==='payment'?r.orderDebitCurrency:null
 if(r.postingCurrency!==null && old!==null && r.postingCurrency!==old)return null
 const c=r.postingCurrency??old;return currency(c)?c:null
}
// Null means incomplete; a known subtotal and its omitted count are supplied independently.
function measure(rows:Group[],denom:string,predicate:(r:Group)=>boolean){
 let minor=0,knownCount=0,unknownCount=0;for(const r of rows.filter(predicate)){const n=Number(r.n),q=Number(r.minor)
  if(r.currency!==denom||Number(r.bad)>0||!Number.isSafeInteger(q)||!Number.isSafeInteger(minor+q)){unknownCount+=n;continue}
  knownCount+=n;minor+=q
 }return {currency:denom,knownAmount:minor/100,knownCount,unknownCount,total:unknownCount===0?minor/100:null}
}
export async function accountWalletStatement(tx:Tx,ownerId:string,role:string){
 const wallet=await tx.wallets.findUnique({where:{userId:ownerId},select:{id:true,currency:true,balance:true}}),holds=await accountWithdrawalHolds(tx,ownerId),funds=withdrawalProjection(wallet,holds)
 const supplier=await tx.supplierProfiles.findUnique({where:{userId:ownerId},select:{id:true}})
 const rows=wallet?await tx.$queryRaw<Group[]>`WITH postings AS (
 SELECT type AS kind, CASE WHEN postingCurrency IS NOT NULL AND type='payment' AND orderDebitCurrency IS NOT NULL AND postingCurrency!=orderDebitCurrency THEN NULL ELSE COALESCE(postingCurrency,CASE WHEN type='payment' THEN orderDebitCurrency END) END AS currency, amount,
 CASE WHEN amount>0 THEN 'credit' WHEN amount<0 THEN 'debit' ELSE 'zero' END AS direction,
 CASE WHEN ABS(amount-ROUND(amount*100)/100.0)<=0.00000001 AND ABS(ROUND(amount*100))<=9007199254740991 THEN 0 ELSE 1 END AS invalid
 FROM walletTransactions WHERE walletId=${wallet.id})
 SELECT kind,currency,direction,invalid AS bad,COUNT(*) AS n,TOTAL(ROUND(ABS(amount)*100)) AS minor FROM postings GROUP BY kind,currency,direction,invalid`:[]
 const credits=measure(rows,'BDT',r=>r.direction==='credit'),debits=measure(rows,'BDT',r=>r.direction==='debit')
 const kind=(k:string,sign:string)=>{const a=measure(rows,'BDT',r=>r.kind===k);return wallet&&a.total!==null&&rows.filter(r=>r.kind===k).every(r=>r.direction===sign)?(sign==='debit'?-a.total:a.total):null}
 // Separate the two perspectives. Do not sum these arms, or add escrow to a wallet.
 const escrow=async(as:'buyer'|'supplier')=>{
  const rows=await tx.$queryRaw<Group[]>`WITH scoped AS (
   SELECT status AS kind, fundingCurrency AS currency,amount,CASE WHEN amount>=0 AND ABS(amount-ROUND(amount*100)/100.0)<=0.00000001 AND ROUND(amount*100)<=9007199254740991 THEN 0 ELSE 1 END AS invalid
   FROM escrowAccounts WHERE (${as}='buyer' AND buyerId=${ownerId}) OR (${as}='supplier' AND supplierId=${supplier?.id??null}))
   SELECT kind,currency,invalid AS bad,'' AS direction,COUNT(*) AS n,TOTAL(ROUND(amount*100)) AS minor FROM scoped GROUP BY kind,currency,invalid`
  const held=measure(rows,'BDT',r=>r.kind==='held'),released=measure(rows,'BDT',r=>r.kind==='released')
  return {held,released,otherCount:rows.filter(r=>r.kind!=='held'&&r.kind!=='released').reduce((n,r)=>n+Number(r.n),0)}
 }
 const buyerEscrow=await escrow('buyer'),supplierEscrow=await escrow('supplier'),perspective=role==='supplier'?supplierEscrow:buyerEscrow
 const latest=wallet?await tx.walletTransactions.findMany({where:{walletId:wallet.id},orderBy:[{createdAt:'desc'},{id:'desc'}],take:5}):[]
 const walletCurrency=currency(funds.currency)?funds.currency:null,recordedBalance=wallet&&walletCurrency&&units(wallet.balance)?wallet.balance:null
 const recentFundingClaims=await tx.walletTopups.findMany({where:{userId:ownerId},orderBy:[{createdAt:'desc'},{id:'desc'}],take:5,select:{id:true,amount:true,currency:true,status:true,createdAt:true}})
 return {recentFundingClaims,ownerId,role,id:wallet?.id??null,walletId:wallet?.id??null,walletState:funds.state,withdrawalState:funds.state,currency:walletCurrency,recordedBalance,ledgerBalance:recordedBalance,balance:recordedBalance,availableBalance:funds.available,buyerHeld:funds.buyerHeld,supplierHeld:funds.supplierHeld,reservedForWithdrawal:funds.onHold,holdCurrency:'BDT',
 ledger:{scope:'posted_wallet_records',credits:wallet?credits:null,debits:wallet?debits:null},escrow:{buyer:buyerEscrow,supplier:supplierEscrow,separateFromWallet:true},
 escrowBalance:perspective.held.total,heldInEscrow:perspective.held.total,releasedEscrow:perspective.released.total,totalInflow:wallet?credits.total:null,totalOutflow:wallet?debits.total:null,totalDeposits:kind('deposit','credit'),totalWithdrawals:kind('withdrawal','debit'),totalPayments:kind('payment','debit'),totalRefunds:kind('refund','credit'),totalCashback:kind('cashback','credit'),summaryCurrency:'BDT',
 recentTransactions:latest.map(r=>({id:r.id,type:r.type,amount:r.amount,balanceAfter:r.balanceAfter,currency:posted(r),direction:r.amount>0?'credit':r.amount<0?'debit':'zero',description:r.description,date:r.createdAt.toISOString()}))}
}
