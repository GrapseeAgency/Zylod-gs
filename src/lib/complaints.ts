import type { ComplaintRemedy } from '@/lib/complaint-remedies'
import type { complaints } from '@prisma/client'
import { db } from '@/lib/db'
import { broadcastToRoom } from '@/lib/realtime-broadcast'
import { sendNotification } from '@/lib/notifications'
import { supportsCommercialComplaintRetry } from '@/lib/commercial-complaint-filing'

/**
 * Shared complaints types + serializer.
 *
 * Every field below is real DB data — no fabricated complaint numbers (the
 * cuid id IS the identifier), no client-set statuses. The status lifecycle is
 * server-guarded in the API routes (see the complaints model comment):
 *   open → in_review → resolved|rejected, open → withdrawn (owner only).
 */

export const COMPLAINT_CATEGORIES = [
  'order_issue',
  'product_quality',
  'delivery',
  'payment',
  'seller_behavior',
  'other',
] as const

export type ComplaintCategory = (typeof COMPLAINT_CATEGORIES)[number]

/** Real display label for a category — unknown real values pass through verbatim. */
export function complaintCategoryLabel(category: string): string {
  switch (category) {
    case 'order_issue': return 'Order issue'
    case 'product_quality': return 'Product quality'
    case 'delivery': return 'Delivery'
    case 'payment': return 'Payment'
    case 'seller_behavior': return 'Seller behavior'
    case 'other': return 'Other'
    default: return category
  }
}

export interface SerializedComplaint {
  id: string
  buyerId: string
  orderId: string | null
  subOrderId: string | null
  category: string
  title: string
  description: string
  status: string
  resolutionNote: string | null
  remedy:ComplaintRemedy|null
  resolvedById: string | null
  resolvedAt: string | null
  createdAt: string
  updatedAt: string
}

export function serializeComplaint(row: complaints,remedy:ComplaintRemedy|null=null): SerializedComplaint {
  return {
    id: row.id,
    buyerId: row.buyerId,
    orderId: row.orderId,
    subOrderId: row.subOrderId,
    category: row.category,
    title: row.title,
    description: row.description,
    status: row.status,
    resolutionNote: row.resolutionNote,
    remedy,
    resolvedById: row.resolvedById,
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

/** Buyer display context joined for admin views (users has NO name column). */
export interface ComplaintBuyer {
  id: string
  /** From buyerProfiles.fullName — null when the buyer has no profile. */
  name: string | null
  email: string | null
}

// ── Task 86 — the dispute surface's cohesion rails ─────────────────────────
// A filed complaint must REACH the humans who act on it, and the filer must
// HEAR every decision. Both directions ride the platform's two existing
// rails — durable notifications rows (the bell) and live pushes
// (sendNotification broadcasts 'notification:new' into the recipient's
// private user:<id> room; admins additionally get a 'complaint:new' tap on
// their admin:<id> room so an open review queue refreshes itself).
// Every helper is best-effort BY DESIGN: the complaint row is already
// persisted; a notification failure must never fail the API call.

/** Minimal real shape of a freshly created complaints row (full Prisma rows satisfy this). */
export interface ComplaintNoticeInput {
  id: string
  buyerId: string
  title: string
  category: string
  orderId: string | null
  subOrderId: string | null
}

/** Scope seller notifications to the actual shipment where one was named. */
async function notifyComplaintSuppliers(complaint: ComplaintNoticeInput, title: string, body: string): Promise<void> {
  if (!complaint.orderId) return
  const subs = await db.subOrders.findMany({
    where: { orderId: complaint.orderId, ...(complaint.subOrderId ? { id: complaint.subOrderId } : {}) },
    select: { supplierId: true },
    distinct: ['supplierId'],
  })
  const profiles = await db.supplierProfiles.findMany({
    where: { id: { in: subs.map(s => s.supplierId) } },
    select: { userId: true },
  })
  // Sequential writes avoid avoidable SQLite write contention. Realtime
  // delivery remains best effort; the persisted complaint is authoritative.
  const commercial = supportsCommercialComplaintRetry(complaint.category, complaint.orderId)
  for (const p of profiles) {
    await sendNotification({ userId: p.userId, type: 'system', title, body,
      relatedEntityId: complaint.id, relatedShipmentId: complaint.subOrderId,
      ...(commercial ? complaint.subOrderId
        ? { relatedComplaintTargetKind: 'shipment', relatedComplaintOrderId: complaint.orderId }
        : { relatedComplaintTargetKind: 'notice_only' } : {}) })
  }
}

/** Fired by POST /api/complaints after the row is persisted. */
export async function notifyComplaintFiled(
  complaint: ComplaintNoticeInput,
  ctx: { orderNumber?: string | null } = {}
): Promise<void> {
  try {
    const categoryLabel = complaintCategoryLabel(complaint.category)
    const orderSuffix = ctx.orderNumber ? ` Order ${ctx.orderNumber}.` : ''

    const admins = await db.users.findMany({
      where: { userType: 'admin' },
      select: { id: true },
    })
    await Promise.all([
      ...admins.map((a) =>
        sendNotification({
          userId: a.id,
          type: 'system',
          title: 'New complaint filed',
          body: `A buyer filed a ${categoryLabel.toLowerCase()} complaint: “${complaint.title}”.${orderSuffix}`,
          relatedEntityId: complaint.id,
          ...(supportsCommercialComplaintRetry(complaint.category, complaint.orderId ?? undefined) ? {relatedComplaintTargetKind:'complaint'} : {}),
        })
      ),
      // Live tap so an open admin review queue refreshes without polling luck
      // (consumed by admin-complaints-page via useRealtimeRoom).
      ...admins.map((a) =>
        broadcastToRoom(`admin:${a.id}`, 'complaint:new', {
          complaintId: complaint.id,
          title: complaint.title,
          category: complaint.category,
          categoryLabel,
          orderNumber: ctx.orderNumber ?? null,
        })
      ),
    ])

    // Shipment-specific complaints must reach only that shipment's supplier.
    // Keep buyer-authored private evidence and notes out of seller notices.
    await notifyComplaintSuppliers(complaint, 'Complaint filed on your order',
      `A buyer filed a ${categoryLabel.toLowerCase()} complaint.${orderSuffix} The Zylod team will review it and contact you if your input is needed.`)
  } catch (error) {
    console.error('notifyComplaintFiled error:', error)
  }
}

/** Fired by PATCH /api/admin/complaints/[id] after a guarded transition. */
export async function notifyComplaintDecided(
  complaint: ComplaintNoticeInput & { resolutionNote?: string | null },
  action: 'start_review' | 'resolve' | 'reject'
): Promise<void> {
  try {
    const payload: Parameters<typeof sendNotification>[0] = {
      userId: complaint.buyerId,
      type: 'system',
      title: '',
      body: '',
      relatedEntityId: complaint.id,
      ...(supportsCommercialComplaintRetry(complaint.category, complaint.orderId ?? undefined) ? {relatedComplaintTargetKind:'complaint'} : {}),
    }
    if (action === 'start_review') {
      payload.title = 'Your complaint is being reviewed'
      payload.body = `“${complaint.title}” has moved into review by the Zylod team. Evidence is now locked — the decision will appear here.`
    } else if (action === 'resolve') {
      payload.title = 'Complaint resolved'
      payload.body = `“${complaint.title}” was reviewed and resolved. Note from the team: ${complaint.resolutionNote ?? ''}`
    } else {
      payload.title = 'Complaint rejected'
      payload.body = `“${complaint.title}” was reviewed and rejected. Note from the team: ${complaint.resolutionNote ?? ''}`
    }
    await sendNotification(payload)
    if (action !== 'start_review') {
      await notifyComplaintSuppliers(complaint, 'Complaint decision recorded',
        'The Zylod team recorded a decision for the complaint on your order. Contact the team if further action is required. A complaint decision is not a payment or refund confirmation.')
    }
  } catch (error) {
    console.error('notifyComplaintDecided error:', error)
  }
}

/** A withdrawal closes the scope of the notice, not a payment. */
export async function notifyComplaintWithdrawn(complaint: ComplaintNoticeInput): Promise<void> {
  try {
    await notifyComplaintSuppliers(complaint, 'Complaint withdrawn', 'The buyer withdrew the complaint on your order. Continue through the ordinary order and settlement workflow.')
  } catch (error) {
    console.error('notifyComplaintWithdrawn error:', error)
  }
}
