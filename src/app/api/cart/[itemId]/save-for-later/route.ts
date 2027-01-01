import {originalTransfer} from '@/lib/saved-transfer-original'
import {NextRequest,NextResponse} from 'next/server'
import {requireUserType} from '@/lib/auth'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {SavedCartError} from '@/lib/saved-cart-transfer'
import {previewCartToSaved,confirmCartToSaved} from '@/lib/cart-to-saved-transfer'

export async function POST(request:NextRequest,{params}:{params:Promise<{itemId:string}>}){
  const auth=await requireUserType(request,['buyer'])
  if(!auth.authenticated||!auth.user)return NextResponse.json({error:auth.error||'Buyer account required'},{status:401})
  const rl=checkRateLimit(request,'cart-to-saved-review',100,60_000);if(!rl.ok)return rateLimitResponse(rl)
  const body=await request.json().catch(()=>null)
  if(!body||!['preview','confirm'].includes(body.action))return NextResponse.json({error:'Choose preview or confirm.'},{status:400})
  try{
    const {itemId}=await params
    if(body.action==='preview')return NextResponse.json({success:true,data:await previewCartToSaved(auth.user.id,itemId)})
    if(typeof body.reviewKey!=='string'||!/^[a-f0-9]{64}$/.test(body.reviewKey))return NextResponse.json({error:'Review this cart line first.'},{status:400})
    return NextResponse.json({success:true,...await confirmCartToSaved(auth.user.id,itemId,body.reviewKey)})
  }catch(e){
    if(e instanceof SavedCartError)return NextResponse.json({error:e.message,code:e.code},{status:e.status})
    console.error('Could not save cart line',e);return NextResponse.json({error:'Could not confirm the cart-to-saved operation.'},{status:500})
  }
}

export async function GET(r:NextRequest,{params}:{params:Promise<{itemId:string}>}){return originalTransfer(r,(await params).itemId,'save')}
