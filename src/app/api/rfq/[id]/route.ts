import { rfqFulfillmentLinks } from '@/lib/rfq-fulfillment-link'
import { rfqSubmissionWindow } from '@/lib/rfq-submission-window'
import { latestRevisionRequest,revisionRequestView } from '@/lib/rfq-revision-request'
import { basketItemView, parseBasketOffer } from '@/lib/rfq-basket'
import { NextRequest, NextResponse } from 'next/server'
import { legacyLinkedOffer, parseRequestedSku, parseRfqOffer } from '@/lib/rfq-offer'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'

/**
 * GET /api/rfq/[id] — buyer-owned RFQ detail with the FULL quote list.
 *
 * Mandate order (Task 52-b contract):
 *   1) authenticateRequest → 401 FIRST (nothing else is revealed before auth).
 *   2) rate limit 60/min 'rfq-buyer-detail'.
 *   3) RFQ missing → 404 'RFQ request not found'. A non-owner (any user type
 *      except admin) receives the SAME 404 — existence never leaks across
 *      accounts (same no-leak pattern as the Task-51 order fix).
 *   4) Admin bypasses ownership for oversight (userType === 'admin').
 *
 * Privacy: supplier identity is exposed as displayName ONLY
 * (supplierProfiles.companyName — the display-name field, verified in
 * schema.prisma; there is no storeName column). Never supplier
 * email/phone/NID/bank/userId. rfqQuotes.supplierId is a supplierProfiles.id
 * and is included (internal reference, not PII). Buyer display name comes
 * from buyerProfiles.fullName (users has no name column) — an admin-oversight
 * benefit; the owner sees their own name, which is theirs.
 */

const RATE_LIMIT = { limit: 60, windowMs: 60_000 }

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  // 1) Auth first — 401 before anything else.
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  // 2) Rate limit second (mandated order).
  const rl = checkRateLimit(request, 'rfq-buyer-detail', RATE_LIMIT.limit, RATE_LIMIT.windowMs)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const { id } = await params

    const rfq = await db.rfqRequests.findUnique({
      where: { id },
      include: {
        items: true,
        product: {include:{variants:{take:1,select:{id:true}}}},
        quotes: {
          orderBy: { createdAt: 'desc' },
          include: {
            supplier: { select: { id: true, companyName: true } },
            revisionRequests:{...latestRevisionRequest,where:{quote:{rfqRequest:{buyerId:auth.user.id}}}},
          },
        },
        buyer: { include: { buyerProfile: { select: { fullName: true } } } },
      },
    })

    // 3) Missing or not the owner → the SAME 404 (no-leak). Admin bypasses.
    if (!rfq) {
      return NextResponse.json({ error: 'RFQ request not found' }, { status: 404 })
    }
    const isOwner = rfq.buyerId === auth.user.id
    const isAdmin = auth.user.userType === 'admin'
    if (!isOwner && !isAdmin) {
      return NextResponse.json({ error: 'RFQ request not found' }, { status: 404 })
    }

    const fulfillment = isOwner ? (await rfqFulfillmentLinks([rfq])).get(rfq.id) : null
    const data = {
      id: rfq.id,
      buyerId: rfq.buyerId,
      title: rfq.title,
      description: rfq.description,
      categorySlug: rfq.categorySlug,
      productId: rfq.productId,
      requestedVariantId:rfq.requestedVariantId,
      requestedSku:parseRequestedSku(rfq.requestedSkuSnapshot),
      quantity: rfq.quantity,
      unit: rfq.unit,
      targetPrice: rfq.targetPrice,
      deliveryCity: rfq.deliveryCity,
      deadline: rfq.deadline,
      status: rfq.status,
      submissionWindow:rfqSubmissionWindow(rfq.status,rfq.deadline),
      requestMode:rfq.requestMode,items:rfq.items.map(basketItemView),
      quotes: rfq.quotes.map((q) => ({
        id: q.id,
        rfqId: q.rfqId,
        supplierId: q.supplierId,
        revision:q.revision,
        ...(isOwner?{revisionRequest:revisionRequestView(q.revisionRequests[0])}:{}),
        offerMode:q.offerMode,
        offer:parseRfqOffer(q.offerSnapshot),lines:parseBasketOffer(q.offerSnapshot,q.offerMode),
        legacyOffer:legacyLinkedOffer(rfq,q,rfq.product),
        pricePerUnit: q.pricePerUnit,
        totalPrice: q.totalPrice,
        deliveryDays: q.deliveryDays,
        message: q.message,
        status: q.status,
        createdAt: q.createdAt,
        supplier: { displayName: q.supplier?.companyName ?? null },
      })),
      quoteCount: rfq.quotes.length,
      convertedOrderId:rfq.convertedOrderId,
      convertedOrderNumber:rfq.convertedOrderNumber,
      convertedFulfillment: fulfillment ?? null,
      buyerName: rfq.buyer?.buyerProfile?.fullName ?? null,
      // Task 82: the buyer learns their RFQ became a real order — the
      // denormalized order number rides the row itself (id + payment status
      // need no join the buyer surface shouldn't make).
      convertedOrder: rfq.convertedOrderId
        ? { id: rfq.convertedOrderId, orderNumber: rfq.convertedOrderNumber }
        : null,
      createdAt: rfq.createdAt,
      updatedAt: rfq.updatedAt,
    }

    // Buyer compares actual named SKUs under each stated requirement. Matching
    // a unit/pack is not a claim that a supplier's product satisfies the spec.
    const lineComparison=rfq.requestMode==='sourcing-basket'?data.items.map(item=>({
      requestItemId:item.id,
      requested:{productName:item.productName,specifications:item.specifications,quantity:item.quantity,unit:item.unit,
        baseUnit:item.requestedBaseUnit,bundleSize:item.requestedBundleSize},
      offers:data.quotes.flatMap(q=>{
        const offer=q.lines?.find(l=>l.requestItemId===item.id)
        return offer?[{quoteId:q.id,revision:q.revision,status:q.status,supplierId:q.supplierId,supplierName:q.supplier.displayName,
          quoteTotal:q.totalPrice,deliveryDays:q.deliveryDays,offer}]:[]
      }),
    })):undefined
    return NextResponse.json({ success:true,data:{...data,...(lineComparison?{lineComparison}:{})} })
  } catch (error) {
    console.error('RFQ detail GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
