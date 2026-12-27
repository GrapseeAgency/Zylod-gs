import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { chronologicalMessageRows, supportMessageHistoryPage, supportMessagePagingRequested } from '@/lib/support-message-history'
import { checkoutTransaction, isCheckoutBusy } from '@/lib/checkout-write'
import { supportRequestHash, validSupportRequestKey } from '@/lib/support-ticket-filing-receipt'
import { existingSupportStatus, recordSupportStatus, SupportStatusConflict } from '@/lib/support-status-receipt'

/**
 * GET /api/support/tickets/[id] — get a ticket and its messages
 * PATCH /api/support/tickets/[id] — update status or close ticket
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    const auth = await authenticateRequest(request)
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    }

    // Task 75: admins can open ANY thread (the responder half); buyers only
    // their own. Not-yours stays a no-leak 404.
    const isAdmin = auth.user.userType === 'admin'
    const where=isAdmin?{id}:{id,userId:auth.user.id}
    const identity=isAdmin?{user:{select:{id:true,email:true,userType:true,buyerProfile:{select:{fullName:true}}}}} as const:{}
    const query=request.nextUrl.searchParams
    if(!supportMessagePagingRequested(query)){
      const ticket=await db.supportTickets.findFirst({where,include:{...identity,messages:{orderBy:[{createdAt:'asc'},{id:'asc'}]}}})
      if(!ticket)return NextResponse.json({error:'Ticket not found'},{status:404})
      return NextResponse.json({success:true,data:ticket})
    }
    return await db.$transaction(async tx=>{
      const ticket=await tx.supportTickets.findFirst({where,include:identity})
      if(!ticket)return NextResponse.json({error:'Ticket not found'},{status:404})
      const window=await supportMessageHistoryPage(tx,'buyer',id,query)
      if(!window)return NextResponse.json({error:'Conversation history position changed; reload the latest messages.'},{status:400})
      const rows=await tx.supportTicketMessages.findMany({where:{ticketId:id,id:{in:window.ids}}})
      return NextResponse.json({success:true,data:{...ticket,messages:chronologicalMessageRows(window.ids,rows),messageCount:window.pagination.total},pagination:window.pagination})
    })
  } catch (error) {
    if(isCheckoutBusy(error))return NextResponse.json({error:'Conversation history is temporarily busy. Reload and retry.'},{status:503,headers:{'Retry-After':'2'}})
    console.error('Ticket GET error:', error)
    return NextResponse.json({ error: 'Failed to load ticket' }, { status: 500 })
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    const auth = await authenticateRequest(request)
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    }

    const rl = checkRateLimit(request, 'support-tickets-write', 30, 60000)

    if (!rl.ok) return rateLimitResponse(rl)


    const body = await request.json()
    const { status } = body

    // Preserve the existing separate responder and buyer status policy.
    const isAdmin=auth.user.userType==='admin',actorId=auth.user.id
    const allowed=isAdmin?['open','in_progress','waiting_buyer','resolved','closed']:['open','closed']
    const key=request.headers.get('Idempotency-Key')||null
    if(key&&!validSupportRequestKey(key))return NextResponse.json({error:'Use a valid status retry key.'},{status:400})
    if(key&&(typeof status!=='string'||!status))return NextResponse.json({error:'Send an explicit status with the retry key.'},{status:400})
    const result=await checkoutTransaction(Boolean(key),async tx=>{
      const ticket=await tx.supportTickets.findFirst({where:isAdmin?{id}:{id,userId:actorId}})
      if(!ticket)return {kind:'missing' as const}
      const requested=String(status||(isAdmin?'':ticket.status))
      if(!allowed.includes(requested))return {kind:'invalid' as const}
      const hash=key?supportRequestHash({status:requested}):null
      if(key&&hash){
        const receipt=await existingSupportStatus(tx,'buyer',actorId,id,key,hash)
        if(receipt)return {kind:'success' as const,ticket,receipt,replayed:true}
      }
      // An unchanged state is not a later activity. The existing first
      // responding-admin assignment is still recorded even if status matches.
      const assignedTo=isAdmin?ticket.assignedTo??actorId:ticket.assignedTo
      const changed=requested!==ticket.status||assignedTo!==ticket.assignedTo
      const updated=changed?await tx.supportTickets.update({where:{id},data:{status:requested,...(isAdmin?{assignedTo}:{})}}):ticket
      const receipt=await recordSupportStatus(tx,'buyer',actorId,ticket,updated,changed,key,hash)
      return {kind:'success' as const,ticket:updated,receipt,replayed:false}
    })
    if(result.kind==='missing')return NextResponse.json({error:'Ticket not found'},{status:404})
    if(result.kind==='invalid')return NextResponse.json({error:`status must be one of: ${allowed.join(' | ')}`},{status:400})
    return NextResponse.json({success:true,data:result.ticket,...(result.receipt?{statusReceipt:result.receipt,replayed:result.replayed}:{})})
  } catch (error) {
    if(error instanceof SupportStatusConflict)return NextResponse.json({error:error.message,existingTicketId:error.existingTicketId},{status:409})
    if(isCheckoutBusy(error))return NextResponse.json({error:'Ticket status is temporarily busy. Review the actual ticket and retry.'},{status:503,headers:{'Retry-After':'2'}})
    console.error('Ticket PATCH error:', error)
    return NextResponse.json({ error: 'Failed to update ticket' }, { status: 500 })
  }
}
