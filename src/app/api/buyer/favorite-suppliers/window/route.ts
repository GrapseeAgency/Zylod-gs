import {NextRequest,NextResponse} from 'next/server'
import {requireUserType} from '@/lib/auth'
import {checkRateLimit,rateLimitResponse} from '@/lib/rate-limit'
import {followPosition,followedSupplierWindow,type FollowSort} from '@/lib/followed-supplier-window'

export async function GET(r:NextRequest){
  const auth=await requireUserType(r,['buyer']);if(!auth.authenticated||!auth.user)return NextResponse.json({error:'Buyer sign-in required.'},{status:401})
  const gate=checkRateLimit(r,'buyer-follow-window',120,60000);if(!gate.ok)return rateLimitResponse(gate)
  const p=r.nextUrl.searchParams,q=(p.get('q')||'').trim(),sort=(p.get('sort')||'recent') as FollowSort
  if(q.length>160||!['recent','rating','listings'].includes(sort))return NextResponse.json({error:'Invalid supplier filter.'},{status:400})
  const after=followPosition(p.get('after'),auth.user.id,q,sort)
  if(after===false)return NextResponse.json({error:'Invalid saved-supplier position.'},{status:400})
  try{return NextResponse.json({success:true,data:await followedSupplierWindow(auth.user.id,q,sort,after)},{headers:{'Cache-Control':'private, no-store'}})}
  catch{return NextResponse.json({error:'Could not read saved suppliers.'},{status:503})}
}
