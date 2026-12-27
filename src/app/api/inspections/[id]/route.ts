import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { checkoutTransaction } from '@/lib/checkout-write'
import { InspectionLifecycleError, inspectionLifecycleError } from '@/lib/inspection-lifecycle-error'
import { sendNotification } from '@/lib/notifications'

/**
 * PATCH /api/inspections/[id] — the inspection state machine, ADMIN-ONLY
 * (Task 91). The buyer requests; the platform disposes:
 *
 *   pending → scheduled    SCHEDULE  {scheduledAt} — an inspection slot is
 *                                     booked (self or third party).
 *   scheduled → completed  COMPLETE  {reportUrl} — REQUIRED: a completed
 *                                     inspection without its report is a
 *                                     lie, so the URL is a hard guard.
 *   scheduled → failed     FAIL      {note} — REQUIRED: the finding must be
 *                                     recorded, verbatim, for the buyer.
 *
 * Illegal moves are REAL 409s naming the current state. The requester's own
 * id-space is preserved: only the inspection's BUYER is notified at every
 * step (durable, prefs-checked, with the report URL or the failure note
 * verbatim). Unknown id → real 404. Every transition audits
 * (entityType 'inspectionRequests').
 */

const InspectionPatchSchema = z
  .object({
    action: z.enum(['schedule', 'complete', 'fail']),
    scheduledAt: z.string().datetime({ offset: true }).optional(),
    reportUrl: z.string().trim().url().max(2048).refine(value => /^https?:\/\//i.test(value), 'Provide an HTTP(S) report location.').optional(),
    note: z.string().trim().max(1000).optional(),
  })
  .strict()
  .refine((v) => v.action === 'schedule' || v.scheduledAt === undefined, { message: 'Only schedule records a booking time', path: ['scheduledAt'] })
  .refine((v) => v.action === 'complete' || v.reportUrl === undefined, { message: 'Only complete records a completed report', path: ['reportUrl'] })
  .refine((v) => v.action !== 'schedule' || typeof v.scheduledAt === 'string' && Number.isFinite(Date.parse(v.scheduledAt)), {
    message: 'schedule requires scheduledAt',
    path: ['scheduledAt'],
  })
  .refine((v) => v.action !== 'complete' || Boolean(v.reportUrl), {
    message: 'complete requires reportUrl',
    path: ['reportUrl'],
  })
  .refine((v) => v.action !== 'fail' || Boolean(v.note), {
    message: 'fail requires note',
    path: ['note'],
  })

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUserType(request, ['admin'])
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: auth.error || 'Admin authentication required' }, { status: 401 })
  }

  const rl = checkRateLimit(request, 'admin-inspections-write', 30, 60 * 1000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const { id } = await params
    const parsed = InspectionPatchSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'Invalid inspection action', details: parsed.error.flatten().fieldErrors }, { status: 400 })
    const { action, reportUrl, note } = parsed.data
    const scheduledAt = parsed.data.scheduledAt ? new Date(parsed.data.scheduledAt) : undefined
    const actorId = auth.user.id
    const { inspection, updated } = await checkoutTransaction(true, async tx => {
      const inspection = await tx.inspectionRequests.findUnique({ where: { id }, include: { order: { select: { orderNumber: true } } } })
      if (!inspection) throw new InspectionLifecycleError('Inspection not found', 404)
      const required = action === 'schedule' ? 'pending' : 'scheduled'
      if (inspection.status !== required) throw new InspectionLifecycleError(`Cannot ${action} — the inspection is ${inspection.status}`)
      const nextStatus = action === 'schedule' ? 'scheduled' : action === 'complete' ? 'completed' : 'failed'
      const changed = await tx.inspectionRequests.updateMany({ where: { id, status: required }, data: {
        status: nextStatus,
        ...(action === 'schedule' ? { scheduledAt, scheduleNote: note || null } : {}),
        ...(action === 'complete' ? { reportUrl, completedAt: new Date(), completionNote: note || null } : {}),
        ...(action === 'fail' ? { completedAt: new Date(), failureReason: note } : {}),
      } })
      if (changed.count !== 1) throw new InspectionLifecycleError('The inspection just changed. Reload and try again.')
      const updated = await tx.inspectionRequests.findUniqueOrThrow({ where: { id } })
      await tx.auditLogs.create({ data: { actorId, action: `inspection_${nextStatus}`, entityType: 'inspectionRequests',
        entityId: id, metadata: JSON.stringify({ orderId: inspection.orderId, orderNumber: inspection.order.orderNumber,
          from: inspection.status, to: nextStatus, scheduledAt: scheduledAt?.toISOString() ?? null, reportUrl: reportUrl ?? null, note: note || null }) } })
      return { inspection, updated }
    })

    // The BUYER is told — every step, durably (prefs-checked + live push):
    const orderLabel = inspection.order?.orderNumber || 'your order'
    if (action === 'schedule' && scheduledAt) {
      await sendNotification({
        userId: inspection.buyerId,
        type: 'order',
        title: `Inspection scheduled — ${orderLabel}`,
        body: `A slot was recorded for your ${inspection.inspectorType === 'third_party' ? 'third-party' : 'self'} inspection: ${scheduledAt.toISOString()}. Review it on your order page.`,
        relatedEntityId: id,
        relatedServiceKind: 'inspection',
        relatedServiceOrderId: inspection.orderId,
      })
    } else if (action === 'complete' && reportUrl) {
      await sendNotification({
        userId: inspection.buyerId,
        type: 'order',
        title: `Inspection completed — ${orderLabel}`,
        body: 'An inspection completion and report location were recorded. Review the report for the actual findings; completion is not a pass verdict.',
        relatedEntityId: id,
        relatedServiceKind: 'inspection',
        relatedServiceOrderId: inspection.orderId,
      })
    } else if (action === 'fail' && note) {
      await sendNotification({
        userId: inspection.buyerId,
        type: 'order',
        title: `Inspection failed — ${orderLabel}`,
        body: `Finding: "${note}"`,
        relatedEntityId: id,
        relatedServiceKind: 'inspection',
        relatedServiceOrderId: inspection.orderId,
      })
    }

    return NextResponse.json({ success: true, data: { inspection: updated } })
  } catch (err) {
    const known = inspectionLifecycleError(err)
    if (known) return known
    console.error('PATCH /api/inspections/[id] error:', err)
    return NextResponse.json({ error: 'Failed to update inspection' }, { status: 500 })
  }
}
