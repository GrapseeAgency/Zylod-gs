import { linkedComplaintRemedies } from '@/lib/complaint-remedies'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { serializeComplaint, notifyComplaintFiled } from '@/lib/complaints'
import { fileCommercialComplaint, supportsCommercialComplaintRetry, ComplaintFilingError } from '@/lib/commercial-complaint-filing'
import { validSupportRequestKey } from '@/lib/support-ticket-filing-receipt'
import { isCheckoutBusy } from '@/lib/checkout-write'
import { commercialComplaintHistory, complaintArchiveReferences, complaintArchiveReferenceInput } from '@/lib/commercial-complaint-history'

/**
 * POST /api/complaints — the authenticated buyer files a complaint.
 *
 * Real behavior (no fake data):
 * - Creates a real `complaints` row with status 'open'. The cuid id IS the
 *   complaint identifier — no fabricated complaint numbers.
 * - Statuses are server-guarded and never client-set (see schema comment).
 * - When orderId is provided, the order must exist AND belong to the
 *   authenticated buyer (404 / 403 honestly). When subOrderId is provided it
 *   must belong to that same order.
 */

const CreateSchema = z.object({
  category: z.enum(['order_issue', 'product_quality', 'delivery', 'payment', 'seller_behavior', 'other']),
  title: z.string().trim().min(3, 'Title must be at least 3 characters').max(120, 'Title must be 120 characters or fewer'),
  description: z.string().trim().min(10, 'Description must be at least 10 characters').max(5000, 'Description must be 5000 characters or fewer'),
  orderId: z.string().trim().min(1).max(255).optional(),
  subOrderId: z.string().trim().min(1).max(255).optional(),
})

export async function POST(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
  }

  const rl = checkRateLimit(request, 'complaints-create', 10, 5 * 60 * 1000)
  if (!rl.ok) return rateLimitResponse(rl)

  let keyedCommercialFiling = false
  try {
    let body: unknown
    try {
      body = await request.json()
    } catch {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
    }

    const parsed = CreateSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid payload', issues: parsed.error.flatten().fieldErrors },
        { status: 400 }
      )
    }
    const { category, title, description, orderId, subOrderId } = parsed.data
    const key = request.headers.get('Idempotency-Key')
    // The existing text-only and unkeyed paths retain their filing behavior.
    // Explicit retry applies only to the supported order-linked commercial rail.
    if (orderId && supportsCommercialComplaintRetry(category, orderId) && key !== null) {
      if (!validSupportRequestKey(key)) return NextResponse.json({ error: 'Use a valid complaint retry key.' }, { status: 400 })
      keyedCommercialFiling = true
      const result = await fileCommercialComplaint(auth.user.id, key, { category, title, description, orderId, subOrderId: subOrderId ?? null })
      // The existing notification rail deliberately remains best-effort after
      // persistence. A receipt recovery never sends another filing notice.
      if (!result.replayed) await notifyComplaintFiled(result.row, { orderNumber: result.orderNumber })
      const remedy = result.replayed ? (await linkedComplaintRemedies([result.row.id])).get(result.row.id) ?? null : null
      return NextResponse.json({
        success: true,
        data: serializeComplaint(result.row, remedy),
        filingReceipt: result.receipt,
        replayed: result.replayed,
        message: result.replayed
          ? `Existing complaint recovered. Your reference is ${result.row.id}.`
          : `Complaint filed. Your reference is ${result.row.id} — it is now open and waiting for review by the Zylod team.`,
      }, { status: result.replayed ? 200 : 201 })
    }
    // Captured when orderId is given — the cohesion rails (notifyComplaintFiled)
    // reference the real order number even though the ownership block ends below.
    let orderNumber: string | null = null

    // A sub-order reference only makes sense together with its parent order.
    if (subOrderId && !orderId) {
      return NextResponse.json(
        { error: 'A sub-order reference requires the orderId of the order it belongs to' },
        { status: 400 }
      )
    }

    // Real ownership check: the referenced order (when given) must exist and
    // belong to the authenticated buyer — never another buyer's order.
    if (orderId) {
      const order = await db.orders.findUnique({
        where: { id: orderId },
        select: { id: true, buyerId: true, orderNumber: true },
      })
      if (!order) {
        return NextResponse.json({ error: 'Order not found' }, { status: 404 })
      }
      if (order.buyerId !== auth.user.id) {
        return NextResponse.json({ error: 'Not authorized' }, { status: 403 })
      }
      orderNumber = order.orderNumber

      if (subOrderId) {
        const subOrder = await db.subOrders.findUnique({
          where: { id: subOrderId },
          select: { id: true, orderId: true },
        })
        if (!subOrder || subOrder.orderId !== orderId) {
          return NextResponse.json(
            { error: 'Sub-order does not belong to this order' },
            { status: 400 }
          )
        }
      }
    }

    const created = await db.complaints.create({
      data: {
        buyerId: auth.user.id,
        orderId: orderId ?? null,
        subOrderId: subOrderId ?? null,
        category,
        title,
        description,
        status: 'open',
      },
    })

    // Task 86 cohesion rails — the complaint must REACH its reviewers: every
    // admin (durable notification + live 'complaint:new' tap on their
    // admin:<id> room) and every seller with a sub-order on the named order.
    // Best-effort by design; the row above is already the persisted truth.
    await notifyComplaintFiled(created, { orderNumber })

    return NextResponse.json(
      {
        success: true,
        data: serializeComplaint(created),
        message: `Complaint filed. Your reference is ${created.id} — it is now open and waiting for review by the Zylod team.`,
      },
      { status: 201 }
    )
  } catch (error) {
    if (error instanceof ComplaintFilingError) return NextResponse.json({
      error: error.message, ...(error.existingComplaintId ? { existingComplaintId: error.existingComplaintId } : {}),
    }, { status: error.status })
    if (keyedCommercialFiling && isCheckoutBusy(error)) return NextResponse.json({
      error: 'Filing is temporarily busy. Retry the same complaint with the same key.',
    }, { status: 503 })
    console.error('Complaint create error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

/**
 * GET /api/complaints — the authenticated buyer's own complaints, newest first.
 * Optional ?status=<open|in_review|resolved|rejected|withdrawn|all>
 * (Zod-validated — anything else is a 400) and ?take (1..100, default 100).
 * Exact complaintId/orderId/subOrderId filters and optional page/cursor.
 */
const ListQuerySchema = z.object({
  status: z
    .enum(['open', 'in_review', 'resolved', 'rejected', 'withdrawn', 'all'])
    .default('all'),
  take: z.coerce.number().int().min(1).max(100).default(100),
  ...complaintArchiveReferences,
})

export async function GET(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
  }

  const rl = checkRateLimit(request, 'complaints-list', 60, 60 * 1000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const { searchParams } = request.nextUrl
    const parsed = ListQuerySchema.safeParse({
      status: searchParams.get('status') ?? undefined,
      take: searchParams.get('take') ?? undefined,
      ...complaintArchiveReferenceInput(searchParams),
    })
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid query parameters', issues: parsed.error.flatten().fieldErrors },
        { status: 400 }
      )
    }
    const buyerId = auth.user.id
    const window = await db.$transaction(tx=>commercialComplaintHistory(tx,buyerId,parsed.data,searchParams))
    if (!window) return NextResponse.json({ error:'Complaint history position changed; start a new page.' },{ status:400 })
    const {complaints,pagination}=window

    const remedies=await linkedComplaintRemedies(complaints.map(c=>c.id))
    return NextResponse.json({
      success: true,
      data: complaints.map(c=>serializeComplaint(c,remedies.get(c.id)??null)),
      pagination,
    })
  } catch (error) {
    console.error('Complaints list error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
