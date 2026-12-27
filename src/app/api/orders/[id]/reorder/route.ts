import { NextRequest,NextResponse } from 'next/server'
import { authenticateRequest } from '@/lib/auth'
import { db } from '@/lib/db'
import { checkRateLimit,rateLimitResponse } from '@/lib/rate-limit'
import { isCheckoutBusy } from '@/lib/checkout-write'
import { addReviewedReorder,previewReorder,reorderBody,ReorderError } from '@/lib/reorder-cart'
type Context={params:Promise<{id:string}>}
function failure(e:unknown){
  if(e instanceof ReorderError)return NextResponse.json({error:e.message},{status:e.status})
  if(isCheckoutBusy(e))return NextResponse.json({error:'Cart busy. Retry the same confirmed operation.'},{status:503,headers:{'Retry-After':'2'}})
  console.error('Order reorder error:',e);return NextResponse.json({error:'Internal server error'},{status:500})
}
export async function GET(request:NextRequest,{params}:Context){
  const auth=await authenticateRequest(request)
  if(!auth.authenticated||!auth.user)return NextResponse.json({error:'Authentication required'},{status:401})
  const rl=checkRateLimit(request,'reorder-preview',60,60000);if(!rl.ok)return rateLimitResponse(rl)
  const {id}=await params
  try{return NextResponse.json({success:true,data:await previewReorder(db,id,auth.user.id)})}catch(e){return failure(e)}
}
export async function POST(request:NextRequest,{params}:Context){
  const auth=await authenticateRequest(request)
  if(!auth.authenticated||!auth.user)return NextResponse.json({error:'Authentication required'},{status:401})
  const rl=checkRateLimit(request,'reorder-selection',30,60000);if(!rl.ok)return rateLimitResponse(rl)
  const parsed=reorderBody.safeParse(await request.json().catch(()=>null))
  if(!parsed.success)return NextResponse.json({error:parsed.error.issues[0]?.message??'Invalid reorder selection'},{status:400})
  const {id}=await params
  try{
    if(parsed.data.action==='preview')return NextResponse.json({success:true,data:await previewReorder(db,id,auth.user.id,parsed.data.items)})
    const result=await addReviewedReorder(id,auth.user.id,parsed.data)
    return NextResponse.json({success:true,data:result.data,replayed:result.replayed},{status:result.replayed?200:201})
  }catch(e){return failure(e)}
}
