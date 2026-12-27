import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { resolveSupplierProfile, SUPPLIER_PROFILE_REQUIRED } from '@/lib/supplier-scope'
import { supportTicketHistoryPage } from '@/lib/support-ticket-history'
import { checkoutTransaction, isCheckoutBusy } from '@/lib/checkout-write'
import { existingSupportFiling, recordSupportFiling, supportRequestHash, validSupportRequestKey, SupportFilingConflict } from '@/lib/support-ticket-filing-receipt'

/**
 * GET  /api/supplier/support — REAL sellerSupportTickets for the signed-in
 *                          supplier with real message counts (honest empty).
 * POST /api/supplier/support — create a real support ticket row
 *                          (status 'open'), audit-logged. Replaces the old
 *                          fake body-echo POST.
 */

const TICKET_CATEGORIES = ['account', 'orders', 'payments', 'products', 'technical', 'other'] as const
const TICKET_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const

const createTicketSchema = z.object({
  category: z.enum(TICKET_CATEGORIES),
  subject: z.string().trim().min(3, 'Subject must be at least 3 characters').max(150),
  description: z.string().trim().min(10, 'Description must be at least 10 characters').max(4000),
  priority: z.enum(TICKET_PRIORITIES).default('medium'),
  relatedShipmentId: z.string().trim().min(1).nullable().optional(),
}).refine(v=>v.relatedShipmentId==null||v.category==='orders',{message:'Choose a shipment only for an order-category support ticket.',path:['relatedShipmentId']})

export async function GET(request: NextRequest) {
  try {
    const auth = await requireUserType(request, ['supplier', 'admin'])
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
    }

    const rl = checkRateLimit(request, 'supplier-support-get', 60, 60_000)
    if (!rl.ok) return rateLimitResponse(rl)

    // Task 76: the responder half — admins see EVERY seller thread (with the
    // filer's identity); a seller keeps their own. Admins have no supplier
    // profile, so the old unconditional profile resolution 403'd them.
    const isAdmin = auth.user.userType === 'admin'
    let supplierId: string | null = null
    if (!isAdmin) {
      const profile = await resolveSupplierProfile(auth.user)
      if (!profile) {
        return NextResponse.json(SUPPLIER_PROFILE_REQUIRED, { status: 403 })
      }
      supplierId = profile.id
    }

    return await db.$transaction(async tx => {
      const window = await supportTicketHistoryPage(tx,'seller',supplierId,request.nextUrl.searchParams)
      if (!window) return NextResponse.json({error:'Ticket history position changed; start a new page.'},{status:400})
      const rows = await tx.sellerSupportTickets.findMany({
        where: { ...(isAdmin ? {} : {supplierId:supplierId!}),id:{in:window.ids} },
        include: {
          _count: { select: { messages: true } },
          messages: {
            orderBy: [{createdAt:'desc'},{id:'desc'}],
            take: 1,
            select: { message:true,createdAt:true,senderRole:true },
          },
          supplier: { select: { id:true,companyName:true,user:{select:{email:true}} } },
        },
      })
      const byId = new Map(rows.map(row=>[row.id,row]))
      const tickets = window.ids.flatMap(id=>{const row=byId.get(id);return row?[row]:[]})
      return NextResponse.json({
        success:true,pagination:window.pagination,countsByStatus:window.countsByStatus,
        data:tickets.map(t=>({
          id:t.id,category:t.category,subject:t.subject,description:t.description,priority:t.priority,
          status:t.status,resolvedAt:t.resolvedAt,createdAt:t.createdAt,messageCount:t._count.messages,
          relatedShipmentId:t.relatedShipmentId,relatedOrderId:t.relatedOrderId,relatedOrderNumber:t.relatedOrderNumber,
          lastMessage:t.messages[0] || null,
          ...(isAdmin ? {supplier:{id:t.supplier?.id,companyName:t.supplier?.companyName,email:t.supplier?.user?.email}} : {}),
        })),
      })
    })
  } catch (error) {
    console.error('Supplier support GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireUserType(request, ['supplier', 'admin'])
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
    }

    const rl = checkRateLimit(request, 'supplier-support-post', 10, 60_000)
    if (!rl.ok) return rateLimitResponse(rl)

    const profile = await resolveSupplierProfile(auth.user)
    if (!profile) {
      return NextResponse.json(SUPPLIER_PROFILE_REQUIRED, { status: 403 })
    }

    const parsed = createTicketSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid ticket payload' },
        { status: 400 }
      )
    }
    const body = parsed.data

    const key = request.headers.get('Idempotency-Key') || null
    if (key && !validSupportRequestKey(key)) return NextResponse.json({ error: 'Use a valid support ticket retry key.' }, { status: 400 })
    const relatedShipmentId=body.relatedShipmentId??null
    const normalized={category:body.category,subject:body.subject,description:body.description,priority:body.priority}
    // Keep the original normalized hash for old/unlinked keyed filings.
    // An explicit actual shipment selection is now part of the intent.
    const actorId=auth.user.id
    const hash=key?supportRequestHash({supplierId:profile.id,...normalized,...(relatedShipmentId?{relatedShipmentId}:{})}):null
    const result = await checkoutTransaction(Boolean(key), async tx => {
      if (key && hash) {
        const receipt = await existingSupportFiling(tx,'seller',actorId,key,hash)
        if (receipt) {
          const ticket = await tx.sellerSupportTickets.findFirst({ where:{id:receipt.id,supplierId:profile.id} })
          if (!ticket) throw new SupportFilingConflict('Earlier ticket is unavailable. Review your actual ticket history.',receipt.id)
          return { ticket,receipt,replayed:true }
        }
      }
      // A seller picks one actual shipment from their existing order list.
      // The parent reference is derived, never accepted from form prose or
      // guessed from items/another shipment. Replay above recovers history.
      const shipment=relatedShipmentId?await tx.subOrders.findFirst({where:{id:relatedShipmentId,supplierId:profile.id},
        select:{id:true,orderId:true,order:{select:{orderNumber:true}}}}):null
      if(relatedShipmentId&&!shipment)return null
      const reference=shipment?{relatedShipmentId:shipment.id,relatedOrderId:shipment.orderId,relatedOrderNumber:shipment.order.orderNumber}:{}
      const ticket = await tx.sellerSupportTickets.create({
        data: { supplierId:profile.id,...normalized,status:'open',...reference },
      })
      // Existing seller creation audit now commits atomically with its
      // actual ticket; keyed requests also contain the immutable receipt.
      const receipt = await recordSupportFiling(tx,'seller',actorId,ticket,key,hash,
        { supplierId:profile.id,category:ticket.category,priority:ticket.priority,...reference })
      return { ticket,receipt:key?receipt:null,replayed:false }
    })
    if(!result)return NextResponse.json({error:'Choose an actual shipment from your seller orders, or leave this ticket unlinked.'},{status:400})
    return NextResponse.json({ success:true,data:result.ticket,
      ...(result.receipt ? { filingReceipt:result.receipt,replayed:result.replayed } : {}) },
      { status:result.replayed?200:201 })
  } catch (error) {
    if (error instanceof SupportFilingConflict) return NextResponse.json({ error:error.message,existingTicketId:error.existingTicketId }, { status:409 })
    if (isCheckoutBusy(error)) return NextResponse.json({ error:'Ticket filing is temporarily busy. Check your existing ticket history before retrying.' }, { status:503,headers:{'Retry-After':'2'} })
    console.error('Supplier support POST error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
