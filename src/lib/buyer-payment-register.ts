import type {Prisma} from '@prisma/client'

/** Buyer's own order-payment records. Seller receipts/proceeds use the
 * independently scoped seller ledger. An order marked paid is NOT evidence
 * that an individual pending or failed reference was paid. */
export const buyerPaymentSelect={
  id:true,orderId:true,amount:true,method:true,status:true,transactionId:true,paidAt:true,
  order:{select:{orderNumber:true,totalAmount:true,paymentStatus:true}},
} satisfies Prisma.paymentsSelect
type Payment=Prisma.paymentsGetPayload<{select:typeof buyerPaymentSelect}>
export function buyerPaymentRow(p:Payment){
  return {id:p.id,orderId:p.orderId,orderNumber:p.order.orderNumber,amount:p.amount,method:p.method,
    status:p.status,transactionId:p.transactionId||null,paidAt:p.paidAt?.toISOString()??null,
    orderTotal:p.order.totalAmount,orderStatus:p.order.paymentStatus,
    // Order charges in this application settle in BDT; a display-currency
    // conversion must not change a past payment or the original order charge.
    currency:'BDT',receiptState:p.status==='success'?'recorded_success':'not_a_successful_receipt',
  }
}
function dhakaDate(value:string|null){
  if(!value||!/^\d{4}-\d{2}-\d{2}$/.test(value))return null
  const t=Date.parse(value+'T00:00:00.000Z')
  return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===value?t-6*3600000:null
}
export function paymentReadParams(q:URLSearchParams){
  const modern=q.get('paging')==='cursor',raw=q.get('limit')??(modern?'20':'50')
  if(!/^([1-9]\d?|100)$/.test(raw))return null
  const limit=Number(raw),status=q.get('status')?.trim(),method=q.get('method')?.trim()
  const from=q.get('from'),to=q.get('to'),first=dhakaDate(from),last=dhakaDate(to)
  if((status?.length??0)>50||(method?.length??0)>80||(from!==null&&first===null)||(to!==null&&last===null)||(first!==null&&last!==null&&first>last))return null
  const cursor=q.get('cursor'),before=q.get('before')
  if((cursor!==null || before!==null)&&(!modern||!cursor||cursor.length>190||!before))return null
  const t=before && before!=='undated'?new Date(before):null
  if(t && (!Number.isFinite(t.getTime())||t.toISOString()!==before))return null
  const filters:Prisma.paymentsWhereInput={
    ...(status&&status!=='all'?{status}:{}),...(method&&method!=='all'?{method}:{}),
    ...(first!==null||last!==null?{paidAt:{...(first===null?{}:{gte:new Date(first)}),...(last===null?{}:{lt:new Date(last+86400000)})}}:{})
  }
  const past:Prisma.paymentsWhereInput=cursor?(t?{OR:[{paidAt:{lt:t}},{paidAt:t,id:{lt:cursor}},{paidAt:null}]}:{paidAt:null,id:{lt:cursor}}):{}
  return {modern,limit,filters,past}
}
