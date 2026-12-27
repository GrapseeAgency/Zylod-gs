import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { checkoutTransaction, isCheckoutBusy } from '@/lib/checkout-write'
import { realRescheduleCalendarDate, rescheduleCalendarEvidence } from '@/lib/order-reschedule-date'
import type { orderReschedules } from '@prisma/client'

/**
 * The delivery-reschedule circuit (audit unit 20).
 *
 * POST /api/orders/[id]/reschedule — the BUYER-OWNER asks for a different
 *      delivery date/window on THEIR order. The old page faked the whole
 *      thing with a setTimeout "Delivery Rescheduled" screen and a
 *      hard-coded order number; nothing was ever persisted and no seller
 *      ever heard about it.
 *      Guards: 401-first (buyer only) → rate limit → ownership (foreign or
 *      phantom order = the SAME 404) → the order must still be reschedulable
 *      (delivered / cancelled / returned are final) → ONE pending request
 *      per order (409 — honest friction beats ambiguous duplicates) →
 *      Zod strict body.
 *      Persisted atomically: orderReschedules row (status pending) + auditLogs row +
 *      a durable notifications row per supplier feed (the seller side of
 *      the circuit — the subOrders' suppliers' users in one findMany).
 *      This records a request only; no delivery date or seller/carrier
 *      confirmation is applied by this existing endpoint.
 *
 * GET /api/orders/[id]/reschedule — the owner (or admin) lists the
 *      reschedule requests for the order, newest first.
 */

const rescheduleSchema = z
  .object({
    requestedDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'requestedDate must be a YYYY-MM-DD date'),
    window: z.enum(['morning', 'afternoon']),
    instructions: z.string().trim().max(500, 'Instructions are limited to 500 characters').optional().nullable(),
  })
  .strict()

class RescheduleProblem extends Error {
  constructor(message: string, readonly status: number) { super(message) }
}

function requestView(row: orderReschedules, evidence: ReturnType<typeof rescheduleCalendarEvidence>) {
  return { id: row.id, requestedDate: row.requestedDate.toISOString(), ...evidence,
    window: row.window, instructions: row.instructions, status: row.status,
    confirmationStatus: row.status === 'pending' ? 'not_confirmed' : null,
    createdAt: row.createdAt.toISOString() }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUserType(request, ['buyer'])
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
  }
  const rl = checkRateLimit(request, 'order-reschedule-write', 5, 60_000)
  if (!rl.ok) return rateLimitResponse(rl)

  const { id } = await params
  const userId = auth.user.id // narrow once for the tx closure
  try {
    const parsed = rescheduleSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid reschedule payload' },
        { status: 400 }
      )
    }

    const { requestedDate, window } = parsed.data
    const instructions = parsed.data.instructions?.trim() || null
    const result = await checkoutTransaction(true, async tx => {
      const order = await tx.orders.findUnique({
        where: { id },
        select: { id: true, orderNumber: true, buyerId: true, subOrders: { select: { supplierId: true, status: true } } },
      })
      if (!order || order.buyerId !== userId) throw new RescheduleProblem('Order not found', 404)
      const FINAL = ['delivered', 'cancelled', 'returned']
      if (order.subOrders.length > 0 && order.subOrders.every(s => FINAL.includes(s.status))) {
        throw new RescheduleProblem('Every shipment on this order is already delivered/closed — there is no delivery left to reschedule.', 409)
      }

      // A date-only request is not permission to silently roll February 30
      // into March. Retain the existing server-local future-day policy.
      if (!realRescheduleCalendarDate(requestedDate)) throw new RescheduleProblem('Enter an actual calendar date (YYYY-MM-DD).', 400)
      const requested = new Date(`${requestedDate}T00:00:00`)
      if (Number.isNaN(requested.getTime())) throw new RescheduleProblem('requestedDate is not a valid date', 400)
      const today = new Date(); today.setHours(0, 0, 0, 0)
      if (requested.getTime() <= today.getTime()) throw new RescheduleProblem('Pick a future date — the delivery cannot move into the past.', 400)

      // Existing one-pending policy must be checked within the SAME
      // transaction as the request, audit and durable supplier notices.
      const pending = await tx.orderReschedules.findMany({
        where: { orderId: order.id, status: 'pending' },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 2,
      })
      if (pending.length) {
        const row = pending[0]
        const logs = await tx.auditLogs.findMany({ where: { entityType: 'orderReschedules', action: 'delivery_reschedule_requested', entityId: row.id, actorId: userId },
          select: { metadata: true } })
        const evidence = rescheduleCalendarEvidence(logs.map(l => l.metadata))
        const sameIntent = pending.length === 1 && evidence.requestedCalendarDate === requestedDate
          && row.window === window && row.instructions === instructions
        return { order, row, evidence, existing: true as const, sameIntent, multiplePending: pending.length > 1 }
      }

      const row = await tx.orderReschedules.create({
        data: { orderId: order.id, buyerId: userId, requestedDate: requested, window, instructions },
      })
      const metadata = JSON.stringify({ orderId: order.id, orderNumber: order.orderNumber, requestedDate, window })
      await tx.auditLogs.create({ data: { actorId: userId, action: 'delivery_reschedule_requested',
        entityType: 'orderReschedules', entityId: row.id, metadata } })

      // Same existing supplier feed audience, one durable notice per actual
      // supplier user. A committed pending request cannot lose this record
      // due to a separate post-commit notification creation failure.
      const supplierIds = [...new Set(order.subOrders.map(s => s.supplierId))]
      const sellerUsers = supplierIds.length ? await tx.supplierProfiles.findMany({
        where: { id: { in: supplierIds } }, select: { userId: true },
      }) : []
      const userIds = [...new Set(sellerUsers.map(s => s.userId).filter((v): v is string => Boolean(v)))]
      const noticeCount = userIds.length ? (await tx.notifications.createMany({
        data: userIds.map(userId => ({
          userId, type: 'order', title: `Reschedule request — ${order.orderNumber}`,
          body: `The buyer requested ${requestedDate} (${window === 'morning' ? '8:00 AM–12:00 PM' : '12:00 PM–4:00 PM'}). This is a pending request, not a confirmed delivery date.${instructions ? ` Note: ${instructions.slice(0, 140)}` : ''}`,
          relatedEntityId: order.id,
        })),
      })).count : 0
      return { order, row, evidence: rescheduleCalendarEvidence([metadata]), existing: false as const, noticeCount }
    })

    const data = { ...requestView(result.row, result.evidence), orderId: result.order.id, orderNumber: result.order.orderNumber }
    if (result.existing) {
      return NextResponse.json({
        error: result.multiplePending ? 'This order has multiple earlier pending requests. Review the recorded history before requesting another date.'
          : result.sameIntent ? 'This exact request is already pending; no new request was recorded.'
          : 'This order already has a pending reschedule request — track it from the order page.',
        existingRequestId: result.row.id, sameIntent: result.sameIntent, multiplePending: result.multiplePending, data,
      }, { status: 409 })
    }
    return NextResponse.json({ success: true, data, noticeCount: result.noticeCount,
      message: 'Reschedule request recorded and pending. The delivery date has not been changed or confirmed.' }, { status: 201 })
  } catch (error) {
    if (error instanceof RescheduleProblem) return NextResponse.json({ error: error.message }, { status: error.status })
    if (isCheckoutBusy(error)) return NextResponse.json({ error: 'The request is temporarily busy. Reload the existing request history before retrying.' }, { status: 503, headers: { 'Retry-After': '2' } })
    console.error('Order reschedule POST error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUserType(request, ['buyer', 'admin'])
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
  }
  const rl = checkRateLimit(request, 'order-reschedule-read', 60, 60_000)
  if (!rl.ok) return rateLimitResponse(rl)

  const { id } = await params
  try {
    const order = await db.orders.findUnique({
      where: { id },
      select: { id: true, buyerId: true },
    })
    if (!order || (auth.user.userType !== 'admin' && order.buyerId !== auth.user.id)) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 })
    }
    const rows = await db.orderReschedules.findMany({
      where: { orderId: order.id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 20,
    })
    const logs = rows.length ? await db.auditLogs.findMany({
      where: { entityType: 'orderReschedules', action: 'delivery_reschedule_requested',
        entityId: { in: rows.map(r => r.id) }, actorId: order.buyerId },
      select: { entityId: true, metadata: true },
    }) : []
    const byRequest = new Map<string, (string | null)[]>()
    for (const log of logs) if (log.entityId) {
      const list = byRequest.get(log.entityId) ?? []
      list.push(log.metadata); byRequest.set(log.entityId, list)
    }
    return NextResponse.json({ success: true,
      data: rows.map(r => requestView(r, rescheduleCalendarEvidence(byRequest.get(r.id) ?? []))),
    })
  } catch (error) {
    console.error('Order reschedule GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
