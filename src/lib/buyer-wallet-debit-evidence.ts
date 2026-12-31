import type {Prisma} from '@prisma/client'

type Tx=Pick<Prisma.TransactionClient,'walletTransactions'>
type Payment=Pick<Prisma.paymentsGetPayload<object>,'id'|'orderId'|'method'|'status'|'amount'|'paidAt'|'gatewayResponse'>
type Proof={source:'wallet_ledger';walletTransactionId:string;orderId:string;paymentId:string;amount:number;currency:'BDT';recordedAt:string}
function positivePoisha(n:number){
  if(!Number.isFinite(n)||n<=0)return false
  const integer=Math.round(n*100)
  return Number.isSafeInteger(integer)&&integer>0&&integer/100===n
}

/** Evidence of the original debit, not present balance, net paid after refunds, bank settlement or delivery.
 * Call only for the signed-in buyer that owns this order. Both new stamps are nullable on historical rows. */
export async function readBuyerWalletDebitEvidence(tx:Tx,orderId:string,buyerId:string,records:Payment[]):Promise<Map<string,Proof>>{
  const result=new Map<string,Proof>()
  const payments=records.filter(p=>p.orderId===orderId&&p.method==='wallet')
  // Ordinary cart/Buy Now file exactly one wallet payment and checkout debit per order. A second record
  // is a reconciliation issue, never an invitation to pick the closest amount, date or readable suffix.
  if(payments.length!==1)return result
  const p=payments[0]
  if(!p.paidAt||!['success','refunded'].includes(p.status)||!positivePoisha(p.amount)||!p.gatewayResponse)return result
  let saved:unknown
  try{saved=JSON.parse(p.gatewayResponse)}catch{return result}
  if(typeof saved!=='object'||saved===null||!('paidFrom' in saved)||saved.paidFrom!=='wallet_balance'
    ||!('currencyAtDebit' in saved)||saved.currencyAtDebit!=='BDT'
    ||!('walletTransactionId' in saved)||typeof saved.walletTransactionId!=='string'||!saved.walletTransactionId)return result
  const debits=await tx.walletTransactions.findMany({where:{relatedEntityId:orderId,type:'payment'},take:2,
    select:{id:true,wallet:{select:{userId:true}},orderDebitCurrency:true,amount:true,createdAt:true}})
  if(debits.length!==1)return result
  const d=debits[0]
  if(d.id!==saved.walletTransactionId||d.wallet.userId!==buyerId||d.orderDebitCurrency!=='BDT'||d.amount!==-p.amount)return result
  result.set(p.id,{source:'wallet_ledger',walletTransactionId:d.id,orderId,paymentId:p.id,amount:p.amount,currency:'BDT',recordedAt:d.createdAt.toISOString()})
  return result
}
