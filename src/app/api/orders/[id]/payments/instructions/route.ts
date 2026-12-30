import {NextRequest,NextResponse} from 'next/server'
import {requireUserType} from '@/lib/auth'
import {db} from '@/lib/db'
import {outstanding, PaymentConflict} from '@/lib/order-payments'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'

const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{'Cache-Control':'private, no-store'}})
export const dynamic='force-dynamic'

/** Explicit, read-only discovery of one configured platform receiving account.
 * Looking at instructions is not a payment attempt, receipt, or transfer. */
export async function GET(request:NextRequest,{params}:{params:Promise<{id:string}>}){
  const auth=await requireUserType(request,['buyer'])
  if(!auth.authenticated||!auth.user)return reply({error:auth.error||'Authentication required'},401)
  const limit=checkRateLimit(request,'order-payment-instructions',30,60_000)
  if(!limit.ok)return rateLimitResponse(limit)
  try{
    const {id}=await params,buyerId=auth.user.id
    const order=await db.$transaction(async tx=>{
      const own=await tx.orders.findFirst({where:{id,buyerId},select:{id:true,orderNumber:true,paymentStatus:true}})
      if(!own)return null
      if(!['unpaid','partial'].includes(own.paymentStatus))throw new PaymentConflict('This order does not currently accept transfer evidence.')
      const balance=await outstanding(tx,own.id)
      if(!balance.remaining)throw new PaymentConflict('No verified balance remains on this order.')
      return own
    })
    if(!order)return reply({error:'Order not found'},404)
    const q=request.nextUrl.searchParams,method=q.get('method'),brand=q.get('brand')
    if(q.getAll('method').length!==1||q.getAll('brand').length>1||
       (method==='bank_transfer'?brand!==null:method!=='mobile_banking'||(brand!=='bKash'&&brand!=='Nagad')))
      return reply({error:'Choose bank_transfer with no brand, or mobile_banking and one supported brand.',code:'select_receiving_method'},400)
    const bankName=method==='bank_transfer'?process.env.PAYMENT_BANK_NAME?.trim()||null:null
    const receivingAccount=method==='bank_transfer'?process.env.PAYMENT_BANK_ACCOUNT?.trim():
      brand==='bKash'?process.env.PAYMENT_BKASH_MERCHANT?.trim():process.env.PAYMENT_NAGAD_MERCHANT?.trim()
    if(!receivingAccount||(method==='bank_transfer'&&!bankName))return reply({error:'The selected receiving account is not configured.',code:'receiving_account_unavailable'},503)
    return reply({success:true,data:{orderId:order.id,orderNumber:order.orderNumber,method,brand,bankName,receivingAccount,reference:order.orderNumber}})
  }catch(e){
    if(e instanceof PaymentConflict)return reply({error:e.message},e.status)
    return reply({error:'Unable to read payment instructions.'},500)
  }
}
