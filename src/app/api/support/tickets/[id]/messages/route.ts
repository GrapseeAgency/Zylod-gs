import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { chronologicalMessageRows, supportMessageHistoryPage, supportMessagePagingRequested } from '@/lib/support-message-history'
import { checkoutTransaction, isCheckoutBusy } from '@/lib/checkout-write'
import { supportRequestHash, validSupportRequestKey } from '@/lib/support-ticket-filing-receipt'
import { existingSupportReply, recordSupportReply, recordSupportNotice, publishSupportNotice, SupportReplyConflict } from '@/lib/support-reply-receipt'

/**
 * GET /api/support/tickets/[id]/messages — get message thread
 * POST /api/support/tickets/[id]/messages — post a reply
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

    const where={id,userId:auth.user.id},query=request.nextUrl.searchParams
    if(!supportMessagePagingRequested(query)){
      const ticket=await db.supportTickets.findFirst({where,select:{id:true}})
      if(!ticket)return NextResponse.json({error:'Ticket not found'},{status:404})
      const messages=await db.supportTicketMessages.findMany({where:{ticketId:id},orderBy:[{createdAt:'asc'},{id:'asc'}]})
      return NextResponse.json({success:true,data:messages})
    }
    return await db.$transaction(async tx=>{
      // Preserve the separate message-list route's existing caller scope.
      const ticket=await tx.supportTickets.findFirst({where,select:{id:true}})
      if(!ticket)return NextResponse.json({error:'Ticket not found'},{status:404})
      const window=await supportMessageHistoryPage(tx,'buyer',id,query)
      if(!window)return NextResponse.json({error:'Conversation history position changed; reload the latest messages.'},{status:400})
      const rows=await tx.supportTicketMessages.findMany({where:{ticketId:id,id:{in:window.ids}}})
      return NextResponse.json({success:true,data:chronologicalMessageRows(window.ids,rows),pagination:window.pagination})
    })
  } catch (error) {
    if(isCheckoutBusy(error))return NextResponse.json({error:'Conversation history is temporarily busy. Reload and retry.'},{status:503,headers:{'Retry-After':'2'}})
    console.error('Ticket messages GET error:', error)
    return NextResponse.json({ error: 'Failed to load ticket messages' }, { status: 500 })
  }
}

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

    const rl = checkRateLimit(request, 'support-tickets-msg', 20, 60000)

    if (!rl.ok) return rateLimitResponse(rl)


    // Task 75: admins can reply on ANY thread (senderType 'admin'); buyers
    // only on their own. Not-yours stays a no-leak 404.
    const isAdmin = auth.user.userType === 'admin'
    // Preserve the existing ticket lookup before request-body validation.
    const available=await db.supportTickets.findFirst({where:isAdmin?{id}:{id,userId:auth.user.id},select:{id:true}})
    if(!available)return NextResponse.json({error:'Ticket not found'},{status:404})
    const body = await request.json()
    const { message, attachments } = body
    if (!message || String(message).trim().length < 1) {
      return NextResponse.json({ error:'Message cannot be empty' },{status:400})
    }
    const key=request.headers.get('Idempotency-Key')||null
    if(key&&!validSupportRequestKey(key))return NextResponse.json({error:'Use a valid reply retry key.'},{status:400})
    const actorId=auth.user.id
    const intent={message:String(message).trim(),attachments:attachments?JSON.stringify(attachments):null}
    const hash=key?supportRequestHash(intent):null
    const result=await checkoutTransaction(Boolean(key),async tx=>{
      const ticket=await tx.supportTickets.findFirst({where:isAdmin?{id}:{id,userId:actorId}})
      if(!ticket)return null
      if(key&&hash){
        const receipt=await existingSupportReply(tx,'buyer',actorId,id,key,hash)
        if(receipt){
          const message=await tx.supportTicketMessages.findFirst({where:{id:receipt.id,ticketId:id,senderId:actorId}})
          if(!message)throw new SupportReplyConflict('Earlier reply is unavailable. Review the actual conversation.',receipt.id)
          return {message,ticket,receipt,replayed:true,notice:null}
        }
      }
      const message=await tx.supportTicketMessages.create({data:{ticketId:id,senderId:actorId,senderType:isAdmin?'admin':'user',...intent}})
      // Preserve the existing responder and buyer reopen/status rules. The
      // message, current state, actual timestamp and existing notice commit
      // together; a replay never moves a later state back to this decision.
      const terminal=ticket.status==='resolved'||ticket.status==='closed'
      const updated=await tx.supportTickets.update({where:{id},data:{
        status:terminal?'open':isAdmin?'in_progress':ticket.status,
        updatedAt:new Date(Math.max(ticket.updatedAt.getTime(),message.createdAt.getTime())),
        ...(isAdmin?{assignedTo:ticket.assignedTo??actorId}:{})}})
      const receipt=await recordSupportReply(tx,'buyer',actorId,message,updated.status,key,hash)
      const notice=isAdmin?await recordSupportNotice(tx,{userId:ticket.userId,title:`Support replied: ${ticket.subject}`,
        body:intent.message.slice(0,300),relatedEntityId:id}):null
      return {message,ticket:updated,receipt,replayed:false,notice}
    })
    if(!result)return NextResponse.json({error:'Ticket not found'},{status:404})
    if(result.notice)publishSupportNotice(result.notice)
    return NextResponse.json({success:true,data:result.message,ticketState:{status:result.ticket.status,updatedAt:result.ticket.updatedAt},
      ...(result.receipt?{replyReceipt:result.receipt,replayed:result.replayed}:{})},{status:result.replayed?200:201})
  } catch (error) {
    if(error instanceof SupportReplyConflict)return NextResponse.json({error:error.message,existingMessageId:error.existingMessageId},{status:409})
    if(isCheckoutBusy(error))return NextResponse.json({error:'Reply is temporarily busy. Reload the actual conversation and retry.'},{status:503,headers:{'Retry-After':'2'}})
    console.error('Ticket message POST error:', error)
    return NextResponse.json({ error: 'Failed to post message' }, { status: 500 })
  }
}
