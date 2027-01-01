import {originalTransfer} from '@/lib/saved-transfer-original'
import {NextRequest,NextResponse} from 'next/server'
import {requireUserType} from '@/lib/auth'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {readPurchaseInputJson} from '@/lib/purchase-input-json'
import {exactPurchaseQuantity} from '@/lib/purchase-quantity'
import {getSavedCartPreview,moveSavedToCart,SavedCartError} from '@/lib/saved-cart-transfer'

export async function POST(request:NextRequest,{params}:{params:Promise<{itemId:string}>}){
  const auth=await requireUserType(request,['buyer'])
  if(!auth.authenticated||!auth.user)return NextResponse.json({error:auth.error||'Buyer account required'},{status:401})
  const rl=checkRateLimit(request,'saved-to-cart-review',100,60_000);if(!rl.ok)return rateLimitResponse(rl)
  const input=await readPurchaseInputJson(request).catch(()=>null),body=input?.body
  if(!body||!['preview','confirm'].includes(body.action))return NextResponse.json({error:'Choose preview or confirm.'},{status:400})
  const provided=Object.prototype.hasOwnProperty.call(body,'quantity'),quantity=provided?exactPurchaseQuantity(input?.quantity):undefined
  if(provided&&quantity==null)return NextResponse.json({error:'Enter a positive quantity with up to two decimal places.'},{status:400})
  try{
    const {itemId}=await params
    if(body.action==='preview')return NextResponse.json({success:true,data:await getSavedCartPreview(auth.user.id,itemId,quantity??undefined)})
    if(typeof body.reviewKey!=='string'||!/^[a-f0-9]{64}$/.test(body.reviewKey))return NextResponse.json({error:'Review this exact saved selection first.'},{status:400})
    return NextResponse.json({success:true,...await moveSavedToCart(auth.user.id,itemId,body.reviewKey,quantity??undefined)})
  }catch(error){
    if(error instanceof SavedCartError)return NextResponse.json({error:error.message,code:error.code},{status:error.status})
    console.error('Saved cart move failed',error);return NextResponse.json({error:'Could not confirm this saved-item operation.'},{status:500})
  }
}

export async function GET(r:NextRequest,{params}:{params:Promise<{itemId:string}>}){return originalTransfer(r,(await params).itemId,'restore')}
