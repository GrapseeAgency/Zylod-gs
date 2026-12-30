import {NextRequest,NextResponse} from 'next/server'
import {db} from '@/lib/db'
import {authenticateRequest} from '@/lib/auth'
import {buyerPaymentSelect,buyerPaymentRow} from '@/lib/buyer-payment-register'
export async function GET(request:NextRequest,{params}:{params:Promise<{id:string}>}){
  const auth=await authenticateRequest(request)
  if(!auth.authenticated||!auth.user)return NextResponse.json({error:'Authentication required'},{status:401})
  const {id}=await params
  try{
    const row=await db.payments.findFirst({where:{id,order:{buyerId:auth.user.id}},select:buyerPaymentSelect})
    if(!row)return NextResponse.json({error:'Payment record not found'},{status:404})
    return NextResponse.json({success:true,data:buyerPaymentRow(row)})
  }catch{return NextResponse.json({error:'Could not read this payment record'},{status:500})}
}
