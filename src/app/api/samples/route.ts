import {selectedShippingAddress,shippingAddressError} from '@/lib/reviewed-shipping-address'
import {revisionValid} from '@/lib/address-book-version'
import type { Prisma } from '@prisma/client'
import { serviceHistoryRequested, serviceRequestHistoryPage, serviceHistoryRows, type ServiceHistoryWindow } from '@/lib/service-request-history'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { buildAddressSnapshot, parseAddressSnapshot } from '@/lib/addresses'
import { existingServiceFiling, serviceFilingMetadata, serviceRequestHash, validServiceRequestKey, ServiceFilingConflict } from '@/lib/service-request-filing-receipt'
import { checkoutTransaction } from '@/lib/checkout-write'
import { readPurchaseInputJson } from '@/lib/purchase-input-json'
import { exactPurchaseQuantity, purchaseQuantityMessage } from '@/lib/purchase-quantity'
import { rfqSku } from '@/lib/rfq-offer'
import { validReviewedPurchaseBasisDigits } from '@/lib/purchase-basis-precondition'
import { parseSampleItem, parseReviewedSampleItem, sameSampleItem, sampleItem, sampleValueStatus, sampleValueEvidence } from '@/lib/sample-request-terms'
import { SampleRequestError, sampleRequestError } from '@/lib/sample-request-error'
import { sendNotification } from '@/lib/notifications'
import { broadcastToRoom } from '@/lib/realtime-broadcast'

/**
 * THE SAMPLE-ORDER RAIL (Task 90) — "try one before the bulk carton".
 * The sampleOrders table existed in the schema from day one with NO route,
 * NO writer, NO reader, and NO UI. This is the buyer side:
 *
 * POST /api/samples — request a sample of a REAL, visible product:
 *   - 401-first, then 'samples-create' 10/min.
 *   - The product must exist AND be visible (isActive + isApproved); its OWN
 *     supplierProfiles row is resolved server-side — a client-sent supplierId
 *     is impossible by construction (the anti-manipulation rule orders use).
 *   - One ACTIVE sample (requested|shipped) per buyer per product → 409;
 *     a delivered or cancelled sample frees the buyer to ask again.
 *   - shippingAddressId, when given, must be the buyer's OWN row (400 like
 *     checkout) and is snapshotted into the sample row AT CREATION — the
 *     Task 87 lesson replayed: addresses are user-deletable and this FK is
 *     SetNull, so the sample's real shipping history must live in the row.
 *   - The supplier is TOLD: a durable notifications row (preferences-checked,
 *     live 'notification:new' push on their user room via sendNotification)
 *     PLUS a live 'sample:new' tap on the seller:<supplierProfileId> room.
 *
 * GET /api/samples — the buyer's own samples, newest first, product +
 * supplier embedded, original shipping snapshot preferred over later address edits.
 * A legacy live-only address is explicitly marked unverified.
 */

const SampleCreateSchema = z
  .object({
    productId: z.string().trim().min(1).max(64),
    quantity: z.number().min(1).max(100).default(1),
    variantId: z.string().trim().min(1).max(64).nullable().optional(),
    shippingAddressId: z.string().trim().min(1).max(64).optional(),
    expectedShippingAddressRevision:z.string().refine(revisionValid,'Invalid reviewed address revision.').optional(),
    expectedItem: z.unknown().optional(),
    recoverOnly: z.boolean().optional(),
  })
  .strict()

export async function POST(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
  }

  const rl = checkRateLimit(request, 'samples-create', 10, 60 * 1000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const submitted = await readPurchaseInputJson(request).catch(() => null)
    const parsed = SampleCreateSchema.safeParse(submitted?.body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid sample request', details: parsed.error.flatten().fieldErrors },
        { status: 400 }
      )
    }
    const { productId, variantId, shippingAddressId,expectedShippingAddressRevision } = parsed.data
    if(expectedShippingAddressRevision&&!shippingAddressId)throw new SampleRequestError('Select the reviewed address.',400)
    const quantity = exactPurchaseQuantity(submitted?.quantity === undefined ? parsed.data.quantity : submitted.quantity)
    if (quantity === null) return NextResponse.json({ error: purchaseQuantityMessage }, { status: 400 })
    const expectedItem = parsed.data.expectedItem===undefined ? null : parseReviewedSampleItem(parsed.data.expectedItem)
    if(parsed.data.expectedItem!==undefined && (!expectedItem || !validReviewedPurchaseBasisDigits(submitted?.reviewedItemBundleSize,{unit:expectedItem.baseUnit,bundleSize:expectedItem.bundleSize})))
      throw new SampleRequestError('Provide the exact listing, option and pack reviewed for this sample.',400)
    const buyerId = auth.user.id
    const key=request.headers.get('Idempotency-Key')||null
    if(key&&!validServiceRequestKey(key)) throw new SampleRequestError('Use a valid sample request retry key.',400)
    if(parsed.data.recoverOnly&&!key)throw new SampleRequestError('Use the original sample request retry key to recover a filing.',400)
    // Preserve legacy fingerprints exactly; recovery is a mode, not new intent.
    const hash=key ? serviceRequestHash({productId,variantId:variantId??null,quantity,shippingAddressId:shippingAddressId??null,...(expectedShippingAddressRevision?{expectedShippingAddressRevision}:{}),...(expectedItem?{expectedItem}:{})}) : null
    const result = await checkoutTransaction(true, async tx => {
      if (key&&hash) {
        const receipt=await existingServiceFiling(tx,'sample',buyerId,key,hash)
        if(receipt) {
          const sample=await tx.sampleOrders.findFirst({where:{id:receipt.id,buyerId}})
          if(!sample) throw new ServiceFilingConflict('Earlier sample request is unavailable. Review your request history.',receipt.id)
          // Do not require a still-visible listing, option or address-book
          // row; the original request snapshot is the historical evidence.
          return {kind:'replay' as const,sample,requestedItem:parseSampleItem(sample.requestedItemSnapshot),receipt}
        }
      }
      if(parsed.data.recoverOnly)throw new SampleRequestError('No recorded sample receipt matches this attempt. Review the current listing before filing again.',409,undefined,'sample_receipt_not_found')
      const product = await tx.products.findFirst({
        where: { id: productId, isActive: true, isApproved: true },
        select: { id: true, name: true, sku: true, supplierId: true, unit: true, bundleSize: true,
          variants: { select: { id: true, variantName: true, variantValue: true, sku: true } },
          supplier: { select: { id: true, userId: true, companyName: true } } },
      })
      if (!product) throw new SampleRequestError('Product not found', 404)
      if (!product.supplier) throw new SampleRequestError('This product has no supplier to coordinate a sample')
      const variant = variantId ? product.variants.find(v => v.id === variantId) : null
      if(expectedItem&&variantId&&!variant)throw new SampleRequestError('The reviewed option is no longer available. Review the listing again.',409,undefined,'sample_item_changed')
      if (variantId && !variant) throw new SampleRequestError('Choose an actual option of this listing.', 400)
      const sku = rfqSku(product, variant)
      if (!sku) throw new SampleRequestError('The listing purchase unit must be clarified before requesting a sample.',409,undefined,expectedItem?'sample_item_changed':undefined)
      const requestedItem = sampleItem(sku, Boolean(product.variants.length))
      if(expectedItem&&!sameSampleItem(expectedItem,requestedItem))throw new SampleRequestError('The listing, option or pack changed. Review the current terms before filing.',409,undefined,'sample_item_changed')
      let addressSnapshot: string | null = null
      if (shippingAddressId) {
        const address=await selectedShippingAddress(tx,buyerId,shippingAddressId,expectedShippingAddressRevision)
        addressSnapshot = buildAddressSnapshot(address)
      }
      const active = await tx.sampleOrders.findFirst({
        where: { buyerId, productId, status: { in: ['requested', 'shipped'] } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { id: true },
      })
      if (active) throw new SampleRequestError('You already have an active sample of this product', 409, active.id)
      const buyerProfile = await tx.buyerProfiles.findUnique({ where: { userId: buyerId }, select: { fullName: true } })
      const sample = await tx.sampleOrders.create({ data: {
        buyerId, supplierId: product.supplierId, productId, quantity, status: 'requested', samplePrice: 0,
        requestedItemSnapshot: JSON.stringify(requestedItem),
        shippingAddressId: shippingAddressId ?? null, shippingAddressSnapshot: addressSnapshot,
      } })
      const filing=serviceFilingMetadata('sample',sample,key,hash)
      await tx.auditLogs.create({ data: { actorId: buyerId, action: 'sample_requested', entityType: 'sampleOrders', entityId: sample.id,
        metadata: JSON.stringify({ productId, supplierId: product.supplierId, quantity, requestedItem,...filing.metadata }) } })
      return { kind:'created' as const, product, sample, requestedItem, buyerProfile, addressSnapshot,receipt:filing.receipt }
    })
    const {sample,requestedItem,receipt}=result
    const data={sampleId:sample.id,status:sample.status,requestedItem,declaredValueStatus:sampleValueStatus(sample),valueDeclarationEvidence:sampleValueEvidence(sample)}
    if(result.kind==='replay') return NextResponse.json({success:true,data,filingReceipt:receipt,replayed:true})
    const { product, buyerProfile, addressSnapshot } = result

    // The supplier is TOLD — durable (prefs-checked) + live user-room push:
    await sendNotification({
      userId: product.supplier.userId,
      type: 'order',
      title: `Sample request: ${product.name} ×${quantity}`,
      body: `${buyerProfile?.fullName || 'A buyer'} requested a sample${addressSnapshot ? ' — shipping address attached' : ' — no address provided yet'}.`,
      relatedEntityId: sample.id,
      relatedServiceKind: 'sample',
    })
    // PLUS the seller console's live tap (fire-and-forget; DB row is truth).
    void broadcastToRoom(`seller:${product.supplier.id}`, 'sample:new', {
      sampleId: sample.id,
      productId,
      productName: product.name,
      quantity,
    })

    return NextResponse.json(
      { success:true,data,...(receipt?{filingReceipt:receipt,replayed:false}:{}) },
      { status:201 }
    )
  } catch (err) {
    if(err instanceof ServiceFilingConflict) return sampleRequestError(new SampleRequestError(err.message,409,err.existingId))!
    const addressError=shippingAddressError(err);if(addressError)return addressError
    const known = sampleRequestError(err)
    if (known) return known
    console.error('POST /api/samples error:', err)
    return NextResponse.json({ error: 'Failed to request sample' }, { status: 500 })
  }
}

export async function GET(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
  }

  const rl = checkRateLimit(request, 'samples-list', 60, 60 * 1000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const buyerId=auth.user.id,query=request.nextUrl.searchParams
    const read=async(client:Prisma.TransactionClient,window:ServiceHistoryWindow|null)=>{
      const loaded = await client.sampleOrders.findMany({
        where: { buyerId, ...(window?{id:{in:window.ids}}:{}) },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        include: {
          supplier: { select: { companyName: true } },
          product: {
            select: {
              id: true,
              name: true,
              slug: true,
              thumbnailUrl: true,
              unit: true,

            },
          },
        },
      })

      const rows=serviceHistoryRows(window,loaded)
      // A historical shipment uses its recorded address, not later address-book edits.
      const addressIds = rows.filter(r => !parseAddressSnapshot(r.shippingAddressSnapshot)).map(r => r.shippingAddressId).filter((id): id is string => Boolean(id))
      const liveAddresses = addressIds.length
        ? await client.addresses.findMany({ where: { id: { in: addressIds }, userId:buyerId } })
        : []
      const addressById = new Map(liveAddresses.map((a) => [a.id, a]))

      const samples = rows.map((s) => {
        const liveAddr = s.shippingAddressId ? addressById.get(s.shippingAddressId) : undefined
        const snapshot = parseAddressSnapshot(s.shippingAddressSnapshot)
        const requestedItem = parseSampleItem(s.requestedItemSnapshot)
        return {
          id: s.id,
          quantity: s.quantity,
          status: s.status,
          samplePrice: s.samplePrice,
          declaredValueStatus: sampleValueStatus(s),
          valueDeclarationEvidence: sampleValueEvidence(s),
          valueDeclaredAt: s.valueDeclaredAt,
          requestedItem,
          itemEvidence: requestedItem ? 'request_snapshot' : 'legacy_unknown',
          createdAt: s.createdAt,
          updatedAt: s.updatedAt,
          product: s.product
            ? {
                id: s.product.id,
                name: requestedItem?.productName ?? s.product.name,
                slug: s.product.slug,
                thumbnail: s.product.thumbnailUrl,
                unit: requestedItem?.unit ?? s.product.unit,
                supplierName: s.supplier.companyName ?? null,
              }
            : null,
          shippingAddress: snapshot ? { live: false, ...snapshot } : liveAddr
            ? {
                live: true,
                label: liveAddr.label,
                contactName: liveAddr.contactName,
                contactPhone: liveAddr.contactPhone,
                addressLine1: liveAddr.addressLine1,
                addressLine2: liveAddr.addressLine2,
                city: liveAddr.city,
                postalCode: liveAddr.postalCode,
              }
            : null,
          fromSnapshot: Boolean(snapshot),
          addressEvidence: snapshot ? 'request_snapshot' : liveAddr ? 'live_unverified' : 'not_recorded',
        }
      })

      return NextResponse.json({ success:true,data:{samples},...(window?{pagination:window.pagination}:{}) })
    }
    if(!serviceHistoryRequested(query,'buyer_sample'))return await read(db,null)
    return await db.$transaction(async tx=>{
      const window=await serviceRequestHistoryPage(tx,'buyer_sample',buyerId,query)
      if(!window)return NextResponse.json({error:'Sample history position changed; start a new page.'},{status:400})
      return read(tx,window)
    })
  } catch (err) {
    console.error('GET /api/samples error:', err)
    return NextResponse.json({ error: 'Failed to load samples' }, { status: 500 })
  }
}
