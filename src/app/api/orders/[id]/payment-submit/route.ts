import {readPurchaseInputJson} from '@/lib/purchase-input-json'
import {exactPurchaseQuantity} from '@/lib/purchase-quantity'
import { PaymentConflict, outstanding, validAmount } from '@/lib/order-payments'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { broadcastToRoom } from '@/lib/realtime-broadcast'
import { notifyPaymentSubmitted } from '@/lib/notifications'

/**
 * POST /api/orders/[id]/payment-submit — the buyer's MANUAL payment leg
 * (Task 56-b). The verified webhook (POST /api/payments/webhook) is the only
 * AUTOMATED path that flips paymentStatus; this route is the missing manual
 * path it pairs with: a buyer who paid by bKash/bank/COD/etc. submits their
 * payment reference here, a payments row is recorded with status 'pending',
 * and the SELLER (or an admin) verifies it through
 * /api/seller/payments/[id]/verify · /api/admin/payments/[id]/verify —
 * the only routes that may transition orders.paymentStatus besides the
 * webhook (paymentStatus transitions ONLY here via verify, or the webhook).
 *
 * Mandate order (house contract):
 *   1) authenticateRequest → 401 FIRST.
 *   2) rate limit 10/min 'order-payment-submit'.
 *   3) Ownership: order not found OR buyerId !== session user → the SAME
 *      404 { error: 'Order not found' } (no-leak — existence never crosses
 *      accounts).
 *   4) Guard: order.paymentStatus must be 'unpaid' | 'partial' else 409
 *      spelling the current status (paid/refunded orders take no submissions).
 *   5) Zod STRICT body — unknown fields rejected:
 *        method        enum ['bank_transfer','mobile_banking','cod','wallet','card']
 *        brand?        trimmed 1..40        (bKash / Nagad / Rocket / bank name)
 *        transactionId /^[A-Za-z0-9\-_]{6,64}$/  (the human payment reference)
 *        senderNumber? /^\+?[0-9]{6,20}$/     (wallet/sender msisdn)
 *        note?         trimmed ≤500
 *        amount?       positive number ≤ order.totalAmount (server defaults
 *                      it to the FULL order total when omitted)
 *   6) transactionId uniqueness across the payments table: same order →
 *      409 'This transaction ID was already submitted for this order';
 *      a DIFFERENT order → 409 'This transaction ID is already used by
 *      another order' (a reference is globally unique, like the webhook's
 *      idempotency check).
 *   7) ONE transaction: payments row {status:'pending', …,
 *      gatewayResponse: JSON {brand, senderNumber, note, submittedAt}} +
 *      auditLogs 'payment_submitted' with the real before/after.
 *   8) AFTER commit (fire-and-forget doctrine — the socket service being
 *      down never fails the request): 'payment:submitted' to
 *      seller:<supplierId> for EVERY distinct subOrder supplierId, to each
 *      admin's own admin:<adminUserId> room (the house admin-room convention
 *      — room-token authorizes admins to their own id only), and to
 *      order:<orderId>.
 *
 * Response 201 { success: true, data: { paymentId, status: 'pending', orderNumber } }.
 */

const RATE_LIMIT = { limit: 10, windowMs: 60_000 }

// t229: 'card' removed — there is NO card gateway wired; accepting the string
// here created payments that sat pending forever with no path to completion
// (the exact half-fake surface the owner bans). The schema enum keeps 'card'
// for a future gateway; the submit contract does not offer it until then.
const PAYMENT_METHODS = ['bank_transfer', 'mobile_banking', 'cod'] as const

const submitSchema = z.object({
  method: z.enum(PAYMENT_METHODS),
  brand: z.string().trim().min(1).max(40).optional(),
  transactionId: z
    .string()
    .regex(/^[A-Za-z0-9\-_]{6,64}$/, 'transactionId must be 6-64 characters (letters, numbers, dash, underscore)'),
  senderNumber: z
    .string()
    .trim()
    .regex(/^\+?[0-9]{6,20}$/, 'senderNumber must be 6-20 digits, optionally starting with +')
    .optional(),
  note: z.string().trim().max(500).optional(),
  amount: z.number().positive('amount must be greater than 0').optional(),
})

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  // 1) Auth first — 401 before anything else.
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  // 2) Rate limit second (mandated order).
  const rl = checkRateLimit(request, 'order-payment-submit', RATE_LIMIT.limit, RATE_LIMIT.windowMs)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const { id } = await params

    // 3) Ownership — the buyer-owner only, no-leak 404 otherwise.
    const order = await db.orders.findUnique({
      where: { id },
      include: { subOrders: { select: { supplierId: true } } },
    })
    if (!order || order.buyerId !== auth.user.id) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 })
    }

    // 4) Only orders that can still take money.
    if (order.paymentStatus !== 'unpaid' && order.paymentStatus !== 'partial') {
      return NextResponse.json(
        { error: `This order is already ${order.paymentStatus} — no further payment submissions are accepted` },
        { status: 409 }
      )
    }

    // 5) Zod strict — verbatim issue on failure.
    let submitted:Awaited<ReturnType<typeof readPurchaseInputJson>>
    try {
      submitted = await readPurchaseInputJson(request)
    } catch {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
    }
    const parsed = submitSchema.safeParse(submitted.body)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      return NextResponse.json(
        { error: issue ? `${issue.path.join('.') || 'body'}: ${issue.message}` : 'Invalid request body' },
        { status: 400 }
      )
    }
    const { method, brand, transactionId, senderNumber, note } = parsed.data
    // Preserve the existing omitted-amount flow separately. Never round a
    // buyer's explicitly reported transfer into some other pending amount.
    const explicit=parsed.data.amount===undefined?null:exactPurchaseQuantity(submitted.paymentProofAmount)
    if(parsed.data.amount!==undefined&&explicit===null)return NextResponse.json({error:'Use a positive transfer amount in exact BDT hundredths.'},{status:400})
    if (method === 'cod' && (!(await db.payments.findFirst({where:{orderId:order.id,method:'cod',status:'pending'},select:{id:true}})) || await db.subOrders.findFirst({where:{orderId:order.id,status:{notIn:['delivered','cancelled']}},select:{id:true}}))) return NextResponse.json({error:'Cash on delivery can be recorded only after the actual cash-on-delivery shipment is delivered.'},{status:409})
    const current = await outstanding(db, order.id)
    const amount = explicit ?? (current.remaining / 100)
    if (!validAmount(amount) || Math.round(amount * 100) > current.remaining) {
      return NextResponse.json(
        { error: `amount ${amount} exceeds the order total ${order.totalAmount}` },
        { status: 400 }
      )
    }

    // 6) Transaction-reference uniqueness — global across orders.
    const existingTx = await db.payments.findFirst({ where: { transactionId } })
    if (existingTx) {
      if (existingTx.orderId === order.id) {
        return NextResponse.json(
          { error: 'This transaction ID was already submitted for this order' },
          { status: 409 }
        )
      }
      return NextResponse.json(
        { error: 'This transaction ID is already used by another order' },
        { status: 409 }
      )
    }

    const gatewayResponse = JSON.stringify({
      brand: brand ?? null,
      senderNumber: senderNumber ?? null,
      note: note ?? null,
      submittedAt: new Date().toISOString(),
    })

    // 7) ONE transaction: the pending payment + its audit row.
    //    t294 ATTACH-DON'T-STACK: payments/initiate already creates an
    //    instruction-only pending row for (order, method) and explicitly
    //    promises "reuse … instead of stacking rows". Submitting the
    //    reference used to CREATE a second pending row for the same
    //    (order, method), so the seller's verify console showed two
    //    candidates for one order — one empty, one with the reference —
    //    and verifying the empty one would mark the order paid with no
    //    reference at all. The reference now ATTACHES to the existing
    //    reference-less pending row when one exists (initiate's own row);
    //    a create happens only when none does (first submission path).
    const payment = await db.$transaction(async (tx) => {
      const balance = await outstanding(tx, order.id)
      if (Math.round(amount * 100) > balance.remaining) throw new PaymentConflict('Amount exceeds outstanding verified balance', 422)
      if (await tx.payments.findFirst({ where: { transactionId }, select: { id: true } })) throw new PaymentConflict('Transfer reference already recorded')
      const orphanInitiate = await tx.payments.findFirst({
        where: {
          orderId: order.id,
          method,
          status: 'pending',
          transactionId: null,
        },
        orderBy: { id: 'asc' }, // cuids sort by creation time; payments has no createdAt
      })
      let created
      if (orphanInitiate) {
        created = await tx.payments.update({
          where: { id: orphanInitiate.id },
          data: { transactionId, gatewayResponse, amount },
        })
      } else {
        created = await tx.payments.create({
          data: {
            orderId: order.id,
            method,
            amount,
            status: 'pending',
            transactionId,
            gatewayResponse,
          },
        })
      }
      await tx.auditLogs.create({
        data: {
          actorId: auth.user!.id,
          action: 'payment_submitted',
          entityType: 'payments',
          entityId: created.id,
          metadata: JSON.stringify({
            orderId: order.id,
            orderNumber: order.orderNumber,
            before: { paymentStatus: order.paymentStatus },
            after: { submission: created.id, amount, method },
          }),
        },
      })
      return created
    })

    // 8) Fire-and-forget broadcasts of REAL persisted state — seller rooms
    //    (one per distinct supplier), each admin's own room, the order room.
    const supplierIds = [...new Set(order.subOrders.map((so) => so.supplierId))]
    const admins = await db.users.findMany({
      where: { userType: 'admin' },
      select: { id: true },
    })
    const payload = {
      orderId: order.id,
      orderNumber: order.orderNumber,
      paymentId: payment.id,
      amount,
      method,
      transactionId,
    }
    void Promise.allSettled([
      ...supplierIds.map((supplierId) => broadcastToRoom(`seller:${supplierId}`, 'payment:submitted', payload)),
      ...admins.map((admin) => broadcastToRoom(`admin:${admin.id}`, 'payment:submitted', payload)),
      broadcastToRoom(`order:${order.id}`, 'payment:submitted', payload),
    ])

    // Task 68-c: the buyer gets a REAL notification row (bell + list +
    // deep-link), not just a room broadcast that needs the order page open.
    void notifyPaymentSubmitted(order.buyerId, order.orderNumber, order.id, payment.id, amount, method)

    return NextResponse.json(
      {
        success: true,
        data: {
          paymentId: payment.id,
          status: payment.status,
          orderNumber: order.orderNumber,
        },
      },
      { status: 201 }
    )
  } catch (error) {
    if (error instanceof PaymentConflict) return NextResponse.json({ error: error.message }, { status: error.status })
    console.error('Order payment-submit POST error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
