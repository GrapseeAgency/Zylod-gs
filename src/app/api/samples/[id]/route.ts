import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { checkoutTransaction } from '@/lib/checkout-write'
import { parseSampleItem, sampleValueStatus, sampleValueEvidence } from '@/lib/sample-request-terms'
import { SampleRequestError, sampleRequestError } from '@/lib/sample-request-error'
import { readPurchaseInputJson } from '@/lib/purchase-input-json'
import { exactNonNegativePurchaseQuantity } from '@/lib/purchase-quantity'
import { sendNotification } from '@/lib/notifications'
import { broadcastToRoom } from '@/lib/realtime-broadcast'

/**
 * PATCH /api/samples/[id] — the sample state machine (Task 90).
 *
 *   requested → shipped     SHIP    — the SAMPLE'S SUPPLIER only (the buyer
 *           …cannot ship to themselves); optional samplePrice (≥ 0) is the
 *           supplier's explicitly declared value (including an actual zero);
 *           omission is not a price declaration or evidence of payment.
 *   shipped → delivered     DELIVER — the BUYER confirms arrival.
 *   requested → cancelled   CANCEL  — either party, while nothing has shipped.
 *
 * Everything else is a REAL 409 that names the current state. A sample that
 * is not yours (neither its buyer nor its supplier) is a REAL 404 — the
 * platform's no-leak rule. Every transition:
 *   - audits into auditLogs (entityType 'sampleOrders', actor + role in metadata)
 *   - lands the other side a durable notification (prefs-checked) with a live
 *     'notification:new' push on their user room (sendNotification)
 *   - fires a live 'sample:status' tap on the seller:<supplierProfileId> room
 *     so the seller console refreshes without polling luck
 */

const SampleActionSchema = z
  .object({
    action: z.enum(['cancel', 'ship', 'deliver']),
    samplePrice: z.number().min(0).max(100_000).optional(),
  })
  .strict()

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
  }

  const rl = checkRateLimit(request, 'samples-write', 30, 60 * 1000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const { id } = await params
    const submitted = await readPurchaseInputJson(request).catch(() => null)
    const parsed = SampleActionSchema.safeParse(submitted?.body)
    if (!parsed.success) return NextResponse.json({ error: 'Invalid sample action', details: parsed.error.flatten().fieldErrors }, { status: 400 })
    const { action } = parsed.data
    if (parsed.data.samplePrice !== undefined && action !== 'ship') return NextResponse.json({ error: 'Declare a sample value only when recording shipment.' }, { status: 400 })
    // Check the actual numeric token, not a Number rounded by JSON.parse.
    // A tiny nonzero amount is not a declaration of zero.
    const samplePrice = parsed.data.samplePrice === undefined ? undefined
      : exactNonNegativePurchaseQuantity(submitted?.samplePrice ?? parsed.data.samplePrice)
    if (samplePrice === null || (samplePrice !== undefined && samplePrice > 100_000))
      return NextResponse.json({ error: 'Declare an exact non-negative BDT amount with up to two decimal places.' }, { status: 400 })
    const actorId = auth.user.id
    const { sample, updated, role, supplierUserId, isBuyer, isSupplier, nextStatus } = await checkoutTransaction(true, async tx => {
      const sample = await tx.sampleOrders.findUnique({
        where: { id }, include: { product: { select: { name: true } },
          supplier: { select: { id: true, userId: true, companyName: true } } },
      })
      if (!sample) throw new SampleRequestError('Sample not found', 404)
      const isBuyer = sample.buyerId === actorId, supplierUserId = sample.supplier.userId
      const isSupplier = supplierUserId === actorId
      if (!isBuyer && !isSupplier) throw new SampleRequestError('Sample not found', 404)
      if (action === 'ship' && !isSupplier) throw new SampleRequestError('Only the supplier can ship the sample', 403)
      if (action === 'deliver' && !isBuyer) throw new SampleRequestError('Only the buyer can confirm delivery', 403)
      const required = action === 'deliver' ? 'shipped' : 'requested'
      if (sample.status !== required) throw new SampleRequestError(`Cannot ${action} — the sample is ${sample.status}`)
      const nextStatus = action === 'cancel' ? 'cancelled' : action === 'ship' ? 'shipped' : 'delivered'
      const declared = action === 'ship'
        ? samplePrice === undefined ? { valueExplicitlyDeclared: false }
          : { samplePrice, valueDeclaredAt: new Date(), valueExplicitlyDeclared: true }
        : {}
      const change = await tx.sampleOrders.updateMany({ where: { id, status: required, buyerId: sample.buyerId, supplierId: sample.supplierId },
        data: { status: nextStatus, ...declared } })
      if (change.count !== 1) throw new SampleRequestError('The sample just changed. Reload and try again.')
      const updated = await tx.sampleOrders.findUniqueOrThrow({ where: { id } })
      const role = isBuyer ? 'buyer' : 'supplier'
      const auditAction = action === 'cancel' ? 'sample_cancelled' : action === 'ship' ? 'sample_shipped' : 'sample_delivered'
      await tx.auditLogs.create({ data: { actorId, action: auditAction, entityType: 'sampleOrders', entityId: id,
        metadata: JSON.stringify({ role, from: sample.status, to: nextStatus,
          ...(action === 'ship' ? {
            valueDeclarationEvidence: sampleValueEvidence(updated),
            ...(samplePrice === undefined
              ? { priorRecordedSampleValue: updated.samplePrice, priorValueDeclaredAt: updated.valueDeclaredAt }
              : { declaredSampleValue: updated.samplePrice, valueDeclaredAt: updated.valueDeclaredAt }),
          } : {}) }) } })
      return { sample, updated, role, supplierUserId, isBuyer, isSupplier, nextStatus }
    })

    // The OTHER side is told — durable + live:
    const productLabel = parseSampleItem(sample.requestedItemSnapshot)?.productName || sample.product?.name || 'a sample'
    if (isBuyer && supplierUserId) {
      await sendNotification({
        userId: supplierUserId,
        type: 'order',
        title:
          action === 'cancel'
            ? `Sample cancelled: ${productLabel}`
            : `Sample delivered: ${productLabel}`,
        body:
          action === 'cancel'
            ? 'The buyer cancelled their sample request before shipment.'
            : 'The buyer confirmed the sample arrived. A bulk order may follow.',
        relatedEntityId: id,
        relatedServiceKind: 'sample',
      })
    } else if (isSupplier && sample.buyerId) {
      await sendNotification({
        userId: sample.buyerId,
        type: 'order',
        title: action === 'ship' ? `Your sample is on its way: ${productLabel}` : `Sample cancelled: ${productLabel}`,
        body:
          action === 'ship'
            ? `${sample.supplier.companyName || 'The supplier'} shipped your sample${sampleValueEvidence(updated) === 'explicit' && updated.samplePrice > 0 ? ` (declared value ৳${updated.samplePrice})` : ''}.`
            : 'The supplier cancelled the sample request before shipment.',
        relatedEntityId: id,
        relatedServiceKind: 'sample',
      })
    }

    // Seller console live tap (supplier side refreshes without polling).
    if (sample.supplier.id) {
      void broadcastToRoom(`seller:${sample.supplier.id}`, 'sample:status', {
        sampleId: id,
        status: nextStatus,
        action,
        role,
      })
    }

    return NextResponse.json({ success: true, data: { sample: { ...updated, requestedItem: parseSampleItem(updated.requestedItemSnapshot), declaredValueStatus: sampleValueStatus(updated), valueDeclarationEvidence: sampleValueEvidence(updated) } } })
  } catch (err) {
    const known = sampleRequestError(err)
    if (known) return known
    console.error('PATCH /api/samples/[id] error:', err)
    return NextResponse.json({ error: 'Failed to update sample' }, { status: 500 })
  }
}
