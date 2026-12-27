import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { returnHistoryPage } from '@/lib/return-history-page'
import { serializeAdminReturn } from '@/lib/admin-returns'
import type { EvidencePhotoMeta } from '@/lib/evidence'

/**
 * GET /api/admin/returns — admin review queue for buyer return requests.
 *
 * Real behavior (no fake data):
 * - Auth is checked FIRST (401 before any query work).
 * - Rows come newest-first from the real returnRequests table, with the
 *   real per-item reasons/quantities and manually joined order + buyer info
 *   (plain string FKs — no Prisma relations on this model).
 * - Buyers are joined from users (id + email ONLY — never password or other
 *   private fields) + buyerProfiles.fullName for the display name; missing
 *   values stay honestly null.
 * - Exact reference/reason search and stable pages match real review rows.
 *   Counts per status remain whole-queue groupBy/count aggregates.
 * - Refunds (Task 47): per-return refunds[] come from the real refunds ledger
 *   (money that actually moved outside the system) in ONE batch query;
 *   refundTotal/refundRemaining are real sums, not estimates.
 * - Evidence (Task 49-b): per-return evidence[] metadata (id, mimeType,
 *   sizeBytes, note) comes in ONE batch query — admins review the buyer's
 *   actual photos; bytes are served by /api/attachments/[id].
 * - orders.paymentStatus is NEVER written by this rail — see the dataNotes.
 */

const QuerySchema = z.object({
  status: z.enum(['pending', 'approved', 'rejected', 'refunded', 'all']).default('all'),
  take: z.coerce.number().int().min(1).max(200).default(100),
})

export async function GET(request: NextRequest) {
  const auth = await requireUserType(request, ['admin'])
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: auth.error || 'Admin authentication required' }, { status: 401 })
  }

  const rl = checkRateLimit(request, 'admin-returns-list', 60, 60 * 1000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const { searchParams } = request.nextUrl
    const parsed = QuerySchema.safeParse({
      status: searchParams.get('status') ?? undefined,
      take: searchParams.get('take') ?? undefined,
    })
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid query parameters', issues: parsed.error.flatten().fieldErrors },
        { status: 400 }
      )
    }
    const { take } = parsed.data
    return await db.$transaction(async tx => {
      const window = await returnHistoryPage(tx, searchParams, { admin: true, take })
      if (!window) return NextResponse.json({ error: 'Return history position changed; start a new page.' }, { status: 400 })
      const rows = await tx.returnRequests.findMany({ where: { id: { in: window.ids } } })
      const rowById = new Map(rows.map(r => [r.id, r]))
      const returns = window.ids.flatMap(id => { const row = rowById.get(id); return row ? [row] : [] })

      // Items live in a separate table (plain string FK, no Prisma relation).
      const returnIds = returns.map((r) => r.id)
      const allItems = returnIds.length
        ? await tx.returnRequestItems.findMany({ where: { returnRequestId: { in: returnIds } } })
        : []
      const itemsByReturn = new Map<string, typeof allItems>()
      for (const item of allItems) {
        const list = itemsByReturn.get(item.returnRequestId) ?? []
        list.push(item)
        itemsByReturn.set(item.returnRequestId, list)
      }

      // Real refund ledger rows for this page — ONE query, batched by plain FK.
      // refunds[] are documents of money that actually moved outside the system;
      // refundTotal/refundRemaining on each row are real sums.
      const allRefunds = returnIds.length
        ? await tx.refunds.findMany({
            where: { returnRequestId: { in: returnIds } },
            orderBy: { createdAt: 'desc' },
          })
        : []
      const refundIds=allRefunds.map(r=>r.id)
      const [refundEvidence,refundAllocations]=await Promise.all([
        tx.outboundTransferRecords.findMany({where:{rail:'return_refund',ledgerEntryId:{in:refundIds}}}),
        tx.refundFundingAllocations.findMany({where:{refundId:{in:refundIds}}}),
      ])
      const refundsByReturn = new Map<string, typeof allRefunds>()
      for (const refund of allRefunds) {
        const list = refundsByReturn.get(refund.returnRequestId) ?? []
        list.push(refund)
        refundsByReturn.set(refund.returnRequestId, list)
      }

      // Real buyer evidence metadata for this page — ONE batch query over the
      // plain FK. Metadata only (id/mimeType/sizeBytes/note) — the bytes stay
      // behind the owner-or-admin /api/attachments/[id] gate.
      const allEvidence = returnIds.length
        ? await tx.evidencePhotos.findMany({
            where: { ownerType: 'return', returnRequestId: { in: returnIds } },
            orderBy: { createdAt: 'asc' },
            select: { id: true, returnRequestId: true, mimeType: true, sizeBytes: true, note: true, createdAt: true },
          })
        : []
      const evidenceByReturn = new Map<string, EvidencePhotoMeta[]>()
      for (const photo of allEvidence) {
        // ownerType 'return' rows always carry returnRequestId (enforced by every
        // write path) — the guard keeps types honest instead of asserting.
        if (!photo.returnRequestId) continue
        const list = evidenceByReturn.get(photo.returnRequestId) ?? []
        list.push({
          id: photo.id,
          mimeType: photo.mimeType,
          sizeBytes: photo.sizeBytes,
          note: photo.note,
          createdAt: photo.createdAt.toISOString(),
          url: `/api/attachments/${photo.id}`,
        })
        evidenceByReturn.set(photo.returnRequestId, list)
      }

      // Real seller receipts of the returned GOODS (Task 60-a) — ONE batch
      // query; plus the receipt denominator (distinct suppliers per return)
      // from the return items' orderItems → subOrders.supplierId chain.
      const allReceipts = returnIds.length
        ? await tx.returnReceipts.findMany({ where: { returnRequestId: { in: returnIds } }, orderBy: { createdAt: 'asc' } })
        : []
      const receiptsByReturn = new Map<string, typeof allReceipts>()
      for (const rc of allReceipts) {
        const list = receiptsByReturn.get(rc.returnRequestId) ?? []
        list.push(rc)
        receiptsByReturn.set(rc.returnRequestId, list)
      }
      const allItemOrderIds = [...new Set(allItems.map((i) => i.orderItemId))]
      const itemSupplierRows = allItemOrderIds.length
        ? await tx.orderItems.findMany({
            where: { id: { in: allItemOrderIds } },
            select: { id: true, quantity: true, subOrder: { select: { supplierId: true } } },
          })
        : []
      const receiptLines = new Map(itemSupplierRows.map(i => [i.id, { supplierId: i.subOrder.supplierId, quantity: i.quantity }]))
      const supplierByOrderItem = new Map(itemSupplierRows.map((i) => [i.id, i.subOrder.supplierId]))
      const supplierSetsByReturn = new Map<string, Set<string>>()
      for (const item of allItems) {
        const sid = supplierByOrderItem.get(item.orderItemId)
        if (!sid) continue
        const set = supplierSetsByReturn.get(item.returnRequestId) ?? new Set<string>()
        set.add(sid)
        supplierSetsByReturn.set(item.returnRequestId, set)
      }

      // Real order context (orderNumber / paymentStatus / subOrder statuses).
      const orderIds = [...new Set(returns.map((r) => r.orderId))]
      const orders = orderIds.length
        ? await tx.orders.findMany({
            where: { id: { in: orderIds } },
            select: {
              id: true,
              orderNumber: true,
              paymentStatus: true,
              financialSnapshot: true,
              subOrders: { select: { status: true } },
            },
          })
        : []
      const orderById = new Map(orders.map((o) => [o.id, o]))

      // Buyer context: only safe public fields (id, email, profile full name).
      // users has NO name column — the display name comes from buyerProfiles.
      const buyerIds = [...new Set(returns.map((r) => r.buyerId))]
      const buyers = buyerIds.length
        ? await tx.users.findMany({
            where: { id: { in: buyerIds } },
            select: {
              id: true,
              email: true,
              buyerProfile: { select: { fullName: true } },
            },
          })
        : []
      const buyerById = new Map(
        buyers.map((u) => [
          u.id,
          { id: u.id, email: u.email, fullName: u.buyerProfile?.fullName ?? null },
        ])
      )

      // Real per-status counts (groupBy) + total (count).
      const [statusRows, total] = await Promise.all([
        tx.returnRequests.groupBy({ by: ['status'], _count: { _all: true } }),
        tx.returnRequests.count(),
      ])
      const counts: Record<string, number> = {
        pending: 0,
        approved: 0,
        rejected: 0,
        refunded: 0,
      }
      for (const row of statusRows) counts[row.status] = row._count._all

      return NextResponse.json({
        success: true,
        pagination: window.pagination,
        data: {
          returns: returns.map((r) =>
            serializeAdminReturn(
              r,
              itemsByReturn.get(r.id) ?? [],
              orderById.get(r.orderId) ?? null,
              buyerById.get(r.buyerId) ?? null,
              refundsByReturn.get(r.id) ?? [],
              evidenceByReturn.get(r.id) ?? [],
              receiptsByReturn.get(r.id) ?? [],
              supplierSetsByReturn.get(r.id)?.size ?? 0,
              {evidence:refundEvidence,allocations:refundAllocations},
              receiptLines
            )
          ),
          counts: { ...counts, total },
          dataNotes: [
            'Order fulfillmentStatus is the canonical actual overall state of the recorded shipments. Legacy order.status retains the earlier coarse compatibility labels.',
            'Buyer name comes from the buyer profile (users table has no name column); a missing profile or email is shown as null.',
            'Refunds are a real ledger of money that actually moved OUTSIDE this system (bank transfer / mobile banking / cash) — recording one requires a real transaction reference; the return closes only at full approved settlement. This rail never moves money itself.',
            'orders.paymentStatus is deliberately never modified by the refund rail — no real payment write-back exists, and flipping it without one would fake financial truth.',
            'Evidence photos are buyer-provided: they can only be attached while a return request is pending and are locked from the review decision onwards. Bytes are served by /api/attachments/[id] to the uploading buyer and admins only.',
            'Seller receipts (returnReceipts) record the returned GOODS physically arriving back at each supplier\u2019s warehouse — that confirmation, not the approval, is what restores their stock. Money stays on the refunds ledger.',
          ],
        },
      })
    })
  } catch (error) {
    console.error('Admin returns GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
