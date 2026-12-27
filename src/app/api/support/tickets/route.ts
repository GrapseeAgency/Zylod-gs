import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { buyerSupportArchiveRequested, supportTicketHistoryPage } from '@/lib/support-ticket-history'
import { checkoutTransaction, isCheckoutBusy } from '@/lib/checkout-write'
import { existingSupportFiling, recordSupportFiling, supportRequestHash, validSupportRequestKey, SupportFilingConflict } from '@/lib/support-ticket-filing-receipt'

/**
 * GET /api/support/tickets — list the user's support/dispute tickets.
 * POST /api/support/tickets — open a new ticket.
 * Body: { category: order_issue|payment_issue|account_issue|product_issue|seller_issue|general,
 *         subject, description, priority?, relatedOrderId? }
 */
export async function GET(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }
  try {
    // Task 75: the responder half — admins see EVERY thread (with the
    // filer's identity); buyers keep seeing only their own.
    const isAdmin = auth.user.userType === 'admin'
    const ownerId = isAdmin ? null : auth.user.id
    const scope = ownerId!==null ? {userId:ownerId} : {}
    const include = {
      _count: { select: { messages: true } },
      ...(isAdmin
        ? { user: { select: { id: true, email: true, userType: true, buyerProfile: { select: { fullName: true } } } } }
        : {}),
    } as const
    const query = request.nextUrl.searchParams
    if (!buyerSupportArchiveRequested(query)) {
      // Preserve the complete legacy list for existing callers.
      const tickets = await db.supportTickets.findMany({where:scope,orderBy:[{createdAt:'desc'},{id:'desc'}],include})
      return NextResponse.json({ success:true,data:tickets })
    }
    return await db.$transaction(async tx => {
      const window = await supportTicketHistoryPage(tx,'buyer',ownerId,query)
      if (!window) return NextResponse.json({error:'Ticket history position changed; start a new page.'},{status:400})
      const rows = await tx.supportTickets.findMany({where:{...scope,id:{in:window.ids}},include})
      const byId = new Map(rows.map(row=>[row.id,row]))
      const tickets = window.ids.flatMap(id=>{const row=byId.get(id);return row?[row]:[]})
      return NextResponse.json({success:true,data:tickets,pagination:window.pagination,countsByStatus:window.countsByStatus})
    })
  } catch (error) {
    console.error('Support tickets GET error:', error)
    return NextResponse.json({ error: 'Failed to load tickets' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }
  const rl = checkRateLimit(request, 'support-tickets-create', 5, 60000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const body = await request.json()
    const { category, subject, description, priority, relatedOrderId } = body

    const VALID_CATEGORIES = ['order_issue', 'payment_issue', 'account_issue', 'product_issue', 'seller_issue', 'general']
    const VALID_PRIORITIES = ['low', 'medium', 'high', 'urgent']

    if (!VALID_CATEGORIES.includes(String(category || ''))) {
      return NextResponse.json({ error: 'Please choose a valid category' }, { status: 400 })
    }
    if (!subject || String(subject).trim().length < 5) {
      return NextResponse.json({ error: 'Subject must be at least 5 characters' }, { status: 400 })
    }
    if (!description || String(description).trim().length < 20) {
      return NextResponse.json({ error: 'Please describe the issue in at least 20 characters' }, { status: 400 })
    }

    const key = request.headers.get('Idempotency-Key') || null
    if (key && !validSupportRequestKey(key)) return NextResponse.json({ error: 'Use a valid support ticket retry key.' }, { status: 400 })
    const intent = { category: String(category), subject: String(subject).trim(), description: String(description).trim(),
      priority: VALID_PRIORITIES.includes(String(priority)) ? String(priority) : 'medium',
      relatedOrderId: relatedOrderId || null }
    const actorId = auth.user.id, hash = key ? supportRequestHash(intent) : null
    const result = await checkoutTransaction(Boolean(key), async tx => {
      if (key && hash) {
        const receipt = await existingSupportFiling(tx, 'buyer', actorId, key, hash)
        if (receipt) {
          const ticket = await tx.supportTickets.findFirst({ where:{id:receipt.id,userId:actorId} })
          if (!ticket) throw new SupportFilingConflict('Earlier ticket is unavailable. Review your actual ticket history.', receipt.id)
          return { ticket,receipt,replayed:true }
        }
      }
      // Preserve existing actual order context and ownership validation for
      // new tickets, now in the same transaction as a keyed filing.
      if (intent.relatedOrderId) {
        const order = await tx.orders.findFirst({ where:{id:intent.relatedOrderId,buyerId:actorId},select:{id:true} })
        if (!order) return null
      }
      const ticket = await tx.supportTickets.create({ data:{userId:actorId,...intent} })
      const receipt = key && hash ? await recordSupportFiling(tx,'buyer',actorId,ticket,key,hash,
        { category:ticket.category,priority:ticket.priority }) : null
      return { ticket,receipt,replayed:false }
    })
    if (!result) return NextResponse.json({ error: 'Order not found or not yours' }, { status: 403 })
    return NextResponse.json({ success:true,data:result.ticket,
      ...(result.receipt ? { filingReceipt:result.receipt,replayed:result.replayed } : {}) },
      { status:result.replayed?200:201 })
  } catch (error) {
    if (error instanceof SupportFilingConflict) return NextResponse.json({ error:error.message,existingTicketId:error.existingTicketId }, { status:409 })
    if (isCheckoutBusy(error)) return NextResponse.json({ error:'Ticket filing is temporarily busy. Check your existing ticket history before retrying.' }, { status:503,headers:{'Retry-After':'2'} })
    console.error('Support ticket POST error:', error)
    return NextResponse.json({ error: 'Failed to create ticket' }, { status: 500 })
  }
}