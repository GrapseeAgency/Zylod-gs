import { resolveReturnRefundTargets } from '@/lib/return-refund-notice'
import { outcomeView } from '@/lib/rfq-outcomes'
import { resolveRfqRevisionNoticeTargets } from '@/lib/rfq-revision-notice'
import { resolveServiceNoticeTargets } from '@/lib/service-notice-target'
import { resolveComplaintNoticeTargets } from '@/lib/commercial-complaint-notice'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'

/**
 * GET /api/notifications — fetch the authenticated user's notification feed.
 * Query params:
 *   page, limit, unreadOnly (boolean)
 *   types        — comma-separated type filter (order|payment|promotion|system|chat|review|delivery|price_drop|back_in_stock);
 *                  unknown tokens cannot silently broaden a requested filter
 *   startDate    — inclusive ISO date lower bound on createdAt
 *   endDate      — inclusive ISO date upper bound on createdAt
 * (Task 171: the notification-filter page's Apply now filters server-side —
 * the old page navigated with params the rail silently ignored.)
 */
const NOTIFICATION_TYPES = ['order', 'payment', 'promotion', 'system', 'chat', 'review', 'delivery', 'price_drop', 'back_in_stock']

export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request)
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
    }

    const { searchParams } = request.nextUrl
    const page = Math.max(1, Number(searchParams.get('page') || 1))
    const limit = Math.min(50, Math.max(1, Number(searchParams.get('limit') || 20)))
    const unreadOnly = searchParams.get('unreadOnly') === 'true'

    const typesParam = (searchParams.get('types') || '').trim()
    const typeList = typesParam
      ? typesParam.split(',').map(t => t.trim().toLowerCase()).filter(Boolean)
      : []

    if(typesParam&&(!typeList.length||typeList.some(t=>!NOTIFICATION_TYPES.includes(t))))return NextResponse.json({error:'Unsupported notification type filter.'},{status:400})

    let startDate: Date | undefined
    let endDate: Date | undefined
    const startDateRaw = (searchParams.get('startDate') || '').trim()
    const endDateRaw = (searchParams.get('endDate') || '').trim()
    if (startDateRaw) {
      const d = new Date(startDateRaw)
      if (!Number.isNaN(d.getTime())) startDate = d
    }
    if (endDateRaw) {
      const d = new Date(endDateRaw)
      if (!Number.isNaN(d.getTime())) {
        // Inclusive end: extend to the last millisecond of that day.
        d.setHours(23, 59, 59, 999)
        endDate = d
      }
    }

    const where: Record<string, unknown> = { userId: auth.user.id }
    if (unreadOnly) where.isRead = false
    if (typeList.length > 0) where.type = { in: typeList }
    if (startDate || endDate) {
      where.createdAt = {
        ...(startDate ? { gte: startDate } : {}),
        ...(endDate ? { lte: endDate } : {}),
      }
    }

    const skip = (page - 1) * limit

    const [notifications, total, unreadCount] = await Promise.all([
      db.notifications.findMany({
        where,
        orderBy: [{createdAt:'desc'},{id:'asc'}],
        skip,
        take: limit,
      }),
      db.notifications.count({ where }),
      db.notifications.count({ where: { userId: auth.user.id, isRead: false } }),
    ])

    const [refundTargets,serviceTargets,rfqRevisionTargets,complaintTargets]=await Promise.all([resolveReturnRefundTargets(notifications,auth.user.id),resolveServiceNoticeTargets(notifications,auth.user),resolveRfqRevisionNoticeTargets(notifications,auth.user.id),resolveComplaintNoticeTargets(notifications,auth.user)])
    const data = notifications.map(n => ({
      id: n.id,
      type: n.type,
      title: n.title,
      message: n.body,
      timestamp: n.createdAt.toISOString(),
      isRead: n.isRead,
      relatedId: n.relatedEntityId,
      relatedShipmentId: n.relatedShipmentId,
      relatedPaymentId: n.relatedPaymentId,
      rfqOutcome: outcomeView(n),
      rfqRevisionTarget: rfqRevisionTargets.get(n.id)??null,
      serviceTarget: serviceTargets.get(n.id)??null,
      complaintTarget: complaintTargets.get(n.id)??null,
      refundTarget: refundTargets.get(n.id)??null,
      actionUrl: null,
      actionLabel: null,
      priority: 'medium',
    }))

    return NextResponse.json({
      success: true,
      data,
      unreadCount,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    })
  } catch (error) {
    console.error('Notifications GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

/**
 * PATCH /api/notifications — mark notification(s) as read.
 * Body: { id: string } | { markAll: true }
 */
export async function PATCH(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request)
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
    }

    const rl = checkRateLimit(request, 'notifications-write', 30, 60000)

    if (!rl.ok) return rateLimitResponse(rl)


    const body = await request.json()

    if (body.markAll) {
      await db.notifications.updateMany({
        where: { userId: auth.user.id, isRead: false },
        data: { isRead: true },
      })
    } else if (body.id) {
      await db.notifications.updateMany({
        where: { id: body.id, userId: auth.user.id },
        data: { isRead: true },
      })
    } else {
      return NextResponse.json({ error: 'id or markAll required' }, { status: 400 })
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Notifications PATCH error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

/** Helper to create a notification. Call from other API routes. */
export async function createNotification(
  userId: string,
  type: string,
  title: string,
  body: string,
  relatedEntityId?: string,
) {
  try {
    return await db.notifications.create({
      data: { userId, type, title, body, relatedEntityId: relatedEntityId || null },
    })
  } catch (e) {
    console.error('Failed to create notification:', e)
    return null
  }
}