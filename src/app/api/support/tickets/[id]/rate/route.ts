import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { checkoutTransaction, isCheckoutBusy } from '@/lib/checkout-write'
import { readPurchaseInputJson } from '@/lib/purchase-input-json'
import { exactPurchaseQuantity } from '@/lib/purchase-quantity'

/**
 * POST /api/support/tickets/[id]/rate
 * Rate resolution quality on a resolved ticket
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    const auth = await authenticateRequest(request)
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    }

    const rl = checkRateLimit(request, 'support-tickets-rate', 10, 60000)

    if (!rl.ok) return rateLimitResponse(rl)


    const submitted=await readPurchaseInputJson(request)
    const {rating,ratingComment}=submitted.body
    // Validate the actual whole-star input, not a Number silently rounded
    // by JSON parsing or a fractional Float later truncated into Prisma Int.
    if(typeof rating!=='number'||!Number.isInteger(rating)||rating<1||rating>5||
        exactPurchaseQuantity(submitted.supportRating??rating)!==rating)
      return NextResponse.json({error:'Choose a whole star rating from 1 to 5.'},{status:400})
    const actorId=auth.user.id
    const result=await checkoutTransaction(false,async tx=>{
      const existing=await tx.supportTickets.findFirst({where:{id,userId:actorId}})
      if(!existing)return {kind:'missing' as const}
      // Exactly the existing resolution-rating UI eligibility. Historical
      // ratings remain recorded; a later eligible rating edit is still valid.
      if(existing.status!=='resolved'&&existing.status!=='closed')return {kind:'not_resolved' as const,status:existing.status}
      const updated=await tx.supportTickets.update({where:{id},data:{
        rating,ratingComment:ratingComment?String(ratingComment).trim():null}})
      return {kind:'success' as const,ticket:updated}
    })
    if(result.kind==='missing')return NextResponse.json({error:'Ticket not found'},{status:404})
    if(result.kind==='not_resolved')return NextResponse.json({error:'Rate the resolution after your support ticket is resolved or closed.',status:result.status},{status:409})
    return NextResponse.json({success:true,data:result.ticket})
  } catch (error) {
    if(isCheckoutBusy(error))return NextResponse.json({error:'Rating is temporarily busy. Reload the actual ticket and try again.'},{status:503,headers:{'Retry-After':'2'}})
    console.error('Rate ticket error:', error)
    return NextResponse.json({ error: 'Failed to submit rating' }, { status: 500 })
  }
}
