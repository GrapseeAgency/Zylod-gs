import {NextRequest,NextResponse} from 'next/server'
import {db} from '@/lib/db'
import {authenticateRequest} from '@/lib/auth'
import {buyerPaymentSelect,buyerPaymentRow,paymentReadParams} from '@/lib/buyer-payment-register'

export async function GET(request:NextRequest){
  const auth=await authenticateRequest(request)
  if(!auth.authenticated||!auth.user)return NextResponse.json({error:'Authentication required'},{status:401})
  const options=paymentReadParams(request.nextUrl.searchParams)
  if(!options)return NextResponse.json({error:'Invalid payment register filter or cursor'},{status:400})
  const {modern,limit,filters,past}=options
  try{
    const where={...filters,order:{buyerId:auth.user.id}}
    const [fetched,total]=await db.$transaction([
      db.payments.findMany({where:{AND:[where,past]},select:buyerPaymentSelect,orderBy:[{paidAt:{sort:'desc',nulls:'last'}},{id:'desc'}],take:limit+1}),
      db.payments.count({where}),
    ])
    const more=fetched.length>limit,rows=fetched.slice(0,limit).map(buyerPaymentRow),last=rows.at(-1)
    return NextResponse.json({success:true,data:rows,...(modern?{meta:{total,hasMore:more,nextCursor:more?last?.id:null,nextBefore:more?last?.paidAt??'undated':null,sort:'recorded_paid_at_then_undated',scope:'own_purchases'}}:{})})
  }catch{return NextResponse.json({error:'Could not read the payment register'},{status:500})}
}
