import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { resolveSupplierProfile, SUPPLIER_PROFILE_REQUIRED } from '@/lib/supplier-scope'
import { chronologicalMessageRows, supportMessageHistoryPage, supportMessagePagingRequested } from '@/lib/support-message-history'
import { existingSupportStatus, recordSupportStatus, SupportStatusConflict } from '@/lib/support-status-receipt'
import { checkoutTransaction, isCheckoutBusy } from '@/lib/checkout-write'
import { supportRequestHash, validSupportRequestKey } from '@/lib/support-ticket-filing-receipt'
import { existingSupportReply, recordSupportReply, recordSupportNotice, publishSupportNotice, SupportReplyConflict } from '@/lib/support-reply-receipt'

/** Task 76: admin status transitions on seller threads. */
const patchSchema = z.object({
  status: z.enum(['open', 'in_progress', 'resolved', 'closed']),
})

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireUserType(request, ['admin'])
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: auth.error || 'Admin authentication required' }, { status: 401 })
    }

    const rl = checkRateLimit(request, 'supplier-support-patch', 30, 60000)

    if (!rl.ok) return rateLimitResponse(rl)


    const parsed = patchSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid status' }, { status: 400 })
    }

    const { id } = await params
    const actorId=auth.user.id,requested=parsed.data.status,key=request.headers.get('Idempotency-Key')||null
    if(key&&!validSupportRequestKey(key))return NextResponse.json({error:'Use a valid status retry key.'},{status:400})
    const hash=key?supportRequestHash({status:requested}):null
    const result=await checkoutTransaction(Boolean(key),async tx=>{
      const ticket=await tx.sellerSupportTickets.findUnique({where:{id},include:{supplier:{select:{userId:true}}}})
      if(!ticket)return null
      const {supplier,...current}=ticket
      if(key&&hash){
        const receipt=await existingSupportStatus(tx,'seller',actorId,id,key,hash)
        if(receipt)return {ticket:current,receipt,replayed:true,notice:null}
      }
      const changed=ticket.status!==requested
      // Preserve the real last recorded resolution timestamp on a same-state
      // action/reopen; stamp only a genuinely new transition to resolved.
      const updated=changed?await tx.sellerSupportTickets.update({where:{id},data:{
        status:requested,...(requested==='resolved'?{resolvedAt:new Date()}:{})}}):current
      const receipt=await recordSupportStatus(tx,'seller',actorId,ticket,updated,changed,key,hash)
      const notice=changed?await recordSupportNotice(tx,{userId:supplier.userId,
        title:`Ticket ${requested==='resolved'?'Resolved':'Updated'}: ${ticket.subject}`,
        body:`Your support ticket "${ticket.subject}" is now ${requested.replace('_',' ')}.`,relatedEntityId:id}):null
      return {ticket:updated,receipt,replayed:false,notice}
    })
    if(!result)return NextResponse.json({error:'Ticket not found'},{status:404})
    if(result.notice)publishSupportNotice(result.notice)
    return NextResponse.json({success:true,data:result.ticket,...(result.receipt?{statusReceipt:result.receipt,replayed:result.replayed}:{})})
  } catch (error) {
    if(error instanceof SupportStatusConflict)return NextResponse.json({error:error.message,existingTicketId:error.existingTicketId},{status:409})
    if(isCheckoutBusy(error))return NextResponse.json({error:'Ticket status is temporarily busy. Review the actual ticket and retry.'},{status:503,headers:{'Retry-After':'2'}})
    console.error('Support ticket PATCH error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

/* Ownership scoping (Task 50-b): every method resolves the session's
 * supplierProfile and only touches tickets where supplierId matches. A
 * foreign or unknown id gets the same 404 — no existence leak. */

const messageSchema = z.object({
  message: z.string().trim().min(1, 'Message cannot be empty').max(4000),
})

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireUserType(request, ['supplier', 'admin'])
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
    }

    // Task 76: admins open ANY seller thread; sellers only their own.
    const isAdmin = auth.user.userType === 'admin'
    let supplierId: string | null = null
    if (!isAdmin) {
      const profile = await resolveSupplierProfile(auth.user)
      if (!profile) {
        return NextResponse.json(SUPPLIER_PROFILE_REQUIRED, { status: 403 })
      }
      supplierId = profile.id
    }

    const { id } = await params
    const where=isAdmin?{id}:{id,supplierId:supplierId!}
    const identity={supplier:{select:{companyName:true,user:{select:{email:true}}}}} as const
    const query=request.nextUrl.searchParams
    if(!supportMessagePagingRequested(query)){
      const ticket=await db.sellerSupportTickets.findFirst({where,include:{...identity,messages:{orderBy:[{createdAt:'asc'},{id:'asc'}]}}})
      if(!ticket)return NextResponse.json({error:'Ticket not found'},{status:404})
      return NextResponse.json({success:true,data:ticket})
    }
    return await db.$transaction(async tx=>{
      const ticket=await tx.sellerSupportTickets.findFirst({where,include:identity})
      if(!ticket)return NextResponse.json({error:'Ticket not found'},{status:404})
      const window=await supportMessageHistoryPage(tx,'seller',id,query)
      if(!window)return NextResponse.json({error:'Conversation history position changed; reload the latest messages.'},{status:400})
      const rows=await tx.sellerSupportMessages.findMany({where:{ticketId:id,id:{in:window.ids}}})
      return NextResponse.json({success:true,data:{...ticket,messages:chronologicalMessageRows(window.ids,rows),messageCount:window.pagination.total},pagination:window.pagination})
    })
  } catch (error) {
    if(isCheckoutBusy(error))return NextResponse.json({error:'Conversation history is temporarily busy. Reload and retry.'},{status:503,headers:{'Retry-After':'2'}})
    console.error('Support ticket GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const rl = checkRateLimit(request, 'supplier-support-message', 30, 60_000)
    if (!rl.ok) return rateLimitResponse(rl)

    const auth = await requireUserType(request, ['supplier', 'admin'])
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
    }

    const parsed = messageSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid message' },
        { status: 400 }
      )
    }

    // Task 76: admins reply on ANY seller thread (senderRole 'admin' + the
    // seller gets a real notification); sellers only on their own.
    const isAdmin = auth.user.userType === 'admin'
    let supplierId: string | null = null
    if (!isAdmin) {
      const profile = await resolveSupplierProfile(auth.user)
      if (!profile) {
        return NextResponse.json(SUPPLIER_PROFILE_REQUIRED, { status: 403 })
      }
      supplierId = profile.id
    }

    const { id } = await params
    const key=request.headers.get('Idempotency-Key')||null
    if(key&&!validSupportRequestKey(key))return NextResponse.json({error:'Use a valid reply retry key.'},{status:400})
    const actorId=auth.user.id,intent={message:parsed.data.message}
    const hash=key?supportRequestHash(intent):null
    const result=await checkoutTransaction(Boolean(key),async tx=>{
      const ticket=await tx.sellerSupportTickets.findFirst({where:isAdmin?{id}:{id,supplierId:supplierId!},
        include:{supplier:{select:{userId:true}}}})
      if(!ticket)return null
      if(key&&hash){
        const receipt=await existingSupportReply(tx,'seller',actorId,id,key,hash)
        if(receipt){
          const message=await tx.sellerSupportMessages.findFirst({where:{id:receipt.id,ticketId:id,senderId:actorId}})
          if(!message)throw new SupportReplyConflict('Earlier reply is unavailable. Review the actual conversation.',receipt.id)
          return {message,ticket,receipt,replayed:true,notice:null}
        }
      }
      const message=await tx.sellerSupportMessages.create({data:{ticketId:id,senderId:actorId,senderRole:isAdmin?'admin':'supplier',...intent}})
      // Seller own replies retain their existing status. Their actual
      // conversation activity now advances the thread timestamp, as on the
      // buyer rail. A responder's existing reopen policy remains unchanged.
      const updated=await tx.sellerSupportTickets.update({where:{id},data:{
        status:isAdmin?(ticket.status==='resolved'||ticket.status==='closed'?'open':'in_progress'):ticket.status,
        updatedAt:new Date(Math.max(ticket.updatedAt.getTime(),message.createdAt.getTime()))}})
      const receipt=await recordSupportReply(tx,'seller',actorId,message,updated.status,key,hash)
      const notice=isAdmin?await recordSupportNotice(tx,{userId:ticket.supplier.userId,title:`Support replied: ${ticket.subject}`,
        body:intent.message.slice(0,300),relatedEntityId:id}):null
      return {message,ticket:updated,receipt,replayed:false,notice}
    })
    if(!result)return NextResponse.json({error:'Ticket not found'},{status:404})
    if(result.notice)publishSupportNotice(result.notice)
    return NextResponse.json({success:true,data:result.message,message:'Message sent',
      ticketState:{status:result.ticket.status,updatedAt:result.ticket.updatedAt,resolvedAt:result.ticket.resolvedAt},
      ...(result.receipt?{replyReceipt:result.receipt,replayed:result.replayed}:{})},{status:result.replayed?200:201})
  } catch (error) {
    if(error instanceof SupportReplyConflict)return NextResponse.json({error:error.message,existingMessageId:error.existingMessageId},{status:409})
    if(isCheckoutBusy(error))return NextResponse.json({error:'Reply is temporarily busy. Reload the actual conversation and retry.'},{status:503,headers:{'Retry-After':'2'}})
    console.error('Support message POST error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
