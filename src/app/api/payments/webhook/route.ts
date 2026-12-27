import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { createHmac, timingSafeEqual } from 'crypto'
import { db } from '@/lib/db'
import { clientIp } from '@/lib/rate-limit'
import { notifyPaymentVerified, notifyPaymentRejected } from '@/lib/notifications'
import { PaymentConflict, verifyReceipt, reconcileOrderPayment, validAmount, assertNotCreditedAsTopup } from '@/lib/order-payments'

/**
 * POST /api/payments/webhook — THE ONLY AUTOMATED PATH THAT CAN MARK AN ORDER PAID.
 *
 * Security model (no trust in the client):
 * 1. Raw body is verified with HMAC-SHA256 against PAYMENT_WEBHOOK_SECRET
 *    (timing-safe compare). Header: `x-zylod-signature: sha256=<hex>`.
 * 2. amount in the payload must match order.totalAmount from the DB
 *    (±0.01 tolerance for gateway rounding) — a signed payload paying the
 *    wrong amount is still rejected.
 * 3. Idempotent by transactionId — replays return 200 without side effects.
 * 4. Missing secret env → 503 (honest: channel not configured), never 200.
 * 5. Invalid signatures are logged with the caller IP for audit.
 *
 * Expected JSON body:
 * { "orderId": "...", "transactionId": "...", "amount": 1234.56,
 *   "status": "success" | "failed", "gateway": "bank|bKash|Nagad|..." }
 */
export async function POST(request: NextRequest) {
  const rl = checkRateLimit(request, 'payments-webhook', 120, 60000)
  if (!rl.ok) return rateLimitResponse(rl)

  const secret = process.env.PAYMENT_WEBHOOK_SECRET
  if (!secret) {
    return NextResponse.json(
      { error: 'Payment webhook is not configured (missing PAYMENT_WEBHOOK_SECRET).' },
      { status: 503 }
    )
  }

  const raw = await request.text()
  const sigHeader = request.headers.get('x-zylod-signature') || ''
  const expected = 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex')

  const a = Buffer.from(sigHeader)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    console.warn(
      `[SECURITY] Invalid payment webhook signature from ${clientIp(request)} at ${new Date().toISOString()}`
    )
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
  }

  let payload: {
    orderId?: string
    transactionId?: string
    amount?: number
    status?: string
    gateway?: string
    method?: string
  }
  try {
    payload = JSON.parse(raw)
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const { orderId, transactionId, amount, status } = payload
  // t229: the gateway declares the method; we validate it against the schema
  // enum instead of silently recording every gateway event as 'bank_transfer'.
  const VALID_METHODS = ['cod', 'bank_transfer', 'card', 'mobile_banking', 'wallet'] as const
  const method = VALID_METHODS.includes(payload.method as (typeof VALID_METHODS)[number])
    ? (payload.method as (typeof VALID_METHODS)[number])
    : null
  if (!method) return NextResponse.json({ error: 'Unknown payment method' }, { status: 400 })
  if (!orderId || !transactionId || typeof amount !== 'number' || !status) {
    return NextResponse.json(
      { error: 'orderId, transactionId, amount and status are required' },
      { status: 400 }
    )
  }
  if (!['success', 'failed'].includes(status)) {
    return NextResponse.json({ error: 'status must be success or failed' }, { status: 400 })
  }

  const order = await db.orders.findUnique({ where: { id: orderId } })
  if (!order) {
    return NextResponse.json({ error: 'Order not found' }, { status: 404 })
  }

  if (!validAmount(amount)) return NextResponse.json({ error: 'Invalid payment amount' }, { status: 400 })
  let result
  try {
    result = await db.$transaction(async tx => {
      const previous = await tx.payments.findFirst({ where: { transactionId } })
      if (previous) {
        if (previous.orderId !== order.id || previous.amount !== amount || previous.method !== method) throw new PaymentConflict('Payment reference conflicts with recorded transfer')
        if (previous.status === 'success') return { duplicate: true, paymentId: previous.id, paymentStatus: order.paymentStatus }
        if (previous.status === 'failed' && status === 'failed') return { duplicate: true, paymentId: previous.id, paymentStatus: order.paymentStatus }
      }
      if (status === 'success') { await verifyReceipt(tx, order.id, amount); await assertNotCreditedAsTopup(tx, transactionId) }
      const data = { status: status === 'success' ? 'success' : 'failed', paidAt: status === 'success' ? new Date() : null, gatewayResponse: 'Verified gateway event' }
      const payment = previous ? await tx.payments.update({ where: { id: previous.id }, data }) :
        await tx.payments.create({ data: { orderId: order.id, transactionId, method, amount, ...data } })
      const reconciled = await reconcileOrderPayment(tx, order.id)
      await tx.auditLogs.create({ data: { actorId: null, action: 'gateway_payment_recorded', entityType: 'payments', entityId: payment.id,
        metadata: JSON.stringify({ orderId: order.id, amount, status, paymentStatus: reconciled.status }) } })
      return { duplicate: false, paymentId: payment.id, paymentStatus: reconciled.status, received: reconciled.received }
    })
  } catch(error) {
    if (error instanceof PaymentConflict) return NextResponse.json({ error: error.message }, { status: error.status })
    console.error('Gateway payment could not be reconciled', error)
    return NextResponse.json({ error: 'Unable to reconcile payment' }, { status: 500 })
  }
  if (result.duplicate) return NextResponse.json({ success: true, data: { alreadyProcessed: true, paymentId: result.paymentId } })

  // Task 68-c: the webhook is the THIRD money path — its decision reaches the
  // buyer as a REAL notification row too (bell + list + deep-link), exactly
  // like the seller/admin manual verify paths.
  if (status === 'success') {
    void notifyPaymentVerified(order.buyerId, order.orderNumber, order.id, result.paymentId, result.received ?? amount, order.totalAmount, result.paymentStatus)
  } else {
    void notifyPaymentRejected(order.buyerId, order.orderNumber, order.id, result.paymentId, null)
  }

  return NextResponse.json({ success: true, data: { orderNumber: order.orderNumber, paymentStatus: result.paymentStatus } })
}
