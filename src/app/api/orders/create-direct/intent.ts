import { revisionValid } from '@/lib/address-book-version'
import { readPurchaseInputJson } from '@/lib/purchase-input-json'
import { exactPurchaseQuantity, normalizeExactPurchaseInput, purchaseQuantityMessage } from '@/lib/purchase-quantity'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createHash } from 'node:crypto'
import { db } from '@/lib/db'
import { reviewedVariantIdentitySchema } from '@/lib/variant-identity-schema'
import { normalizeReviewedVariantIdentity } from '@/lib/variant-identity-precondition'
import { reviewedPurchaseBasisSchema } from '@/lib/purchase-basis-schema'
import { normalizeReviewedPurchaseBasis, validReviewedPurchaseBasisDigits } from '@/lib/purchase-basis-precondition'
import { isReviewedOrdinaryUnitPrice, matchesReviewedOrdinaryPriceDigits } from '@/lib/ordinary-price-precondition'
import { isExactExpectedShippingPrice, matchesExpectedShippingDigits } from '@/lib/shipping-quote-precondition'

/* ─── Body schema: the client never sends prices — only what it wants to buy ─── */
const createDirectSchema = z.object({
  productId: z.string().min(1, 'productId is required'),
  quantity: z.preprocess(normalizeExactPurchaseInput, z.coerce
    .number()
    .positive('Quantity must be greater than 0')
    .max(10000, 'Quantity exceeds the per-line limit of 10000')),
  expectedUnitPrice: z.number().refine(isReviewedOrdinaryUnitPrice,'Reviewed ordinary unit price must be a positive exact recorded amount.').optional(),
  expectedPurchaseBasis: reviewedPurchaseBasisSchema.optional(),
  expectedVariantIdentity: reviewedVariantIdentitySchema.optional(),
  variantId: z.string().min(1).optional().nullable(),
  // t190 SECURITY HARDENING: a wholesale order ships physical goods — an
  // order without a real shipping address can never be fulfilled, so the
  // address is REQUIRED (the address must also belong to the buyer —
  // validated below). The buy-now page always sends it; direct API callers
  // no longer get address-less orders through.
  shippingAddressId: z.string().min(1, 'shippingAddressId is required'),
  expectedShippingAddressRevision:z.string().refine(revisionValid,'Invalid reviewed delivery address revision.').optional(),
  // t194 ZERO-PAYMENT HARDENING: buy-now can no longer silently default to a
  // zero-money COD order. The buyer must explicitly pick HOW they pay —
  //   wallet         → debited now, order lands 'paid' (402 if balance short)
  //   bank_transfer  → pending payments row, verified via the manual leg
  //   mobile_banking → pending payments row, verified via the manual leg
  //   cod            → explicit pay-on-delivery choice, stays 'unpaid'
  paymentMethod: z.enum(['wallet', 'bank_transfer', 'mobile_banking', 'cod'], {
    message: 'paymentMethod is required — choose wallet, bank transfer, mobile banking or cash on delivery',
  }),
  // Task 95: the shipping method the buyer picked for this shipment. The
  // client may supply its reviewed price only as a precondition. The server
  // re-quotes the shipment and calculates the fee.
  shippingMethodId: z.string().min(1).optional(),
  expectedShippingPrice: z.number().refine(isExactExpectedShippingPrice,'Reviewed shipping price must be an exact nonnegative BDT amount.').optional(),
  acceptSeparateShipping: z.boolean().optional(),
})

/** Shared input normalization for submission and read-only receipt lookup. Never creates an order. */
export async function prepareDirectIntent(request: NextRequest, buyerId:string){
  const submitted = await readPurchaseInputJson(request).catch(() => null)
  const body = submitted?.body
  const parsed = createDirectSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Missing required fields: productId, quantity' },
      { status: 400 }
    )
  }
  if(parsed.data.expectedVariantIdentity){
    if(!parsed.data.variantId)return NextResponse.json({error:'A reviewed option identity requires the exact selected variant.'},{status:400})
    parsed.data.expectedVariantIdentity=normalizeReviewedVariantIdentity(parsed.data.expectedVariantIdentity)
  }
  if(parsed.data.expectedPurchaseBasis){
    if(!validReviewedPurchaseBasisDigits(submitted?.expectedPurchaseBasisBundleSize,parsed.data.expectedPurchaseBasis)){
      return NextResponse.json({error:'Reviewed purchase pack count must preserve the recorded decimal amount.'},{status:400})
    }
    parsed.data.expectedPurchaseBasis=normalizeReviewedPurchaseBasis(parsed.data.expectedPurchaseBasis)
  }
  const {shippingMethodId,expectedShippingPrice,expectedUnitPrice} = parsed.data
  if(expectedUnitPrice!==undefined&&!matchesReviewedOrdinaryPriceDigits(submitted?.expectedUnitPrice,expectedUnitPrice)){
    return NextResponse.json({error:'Reviewed ordinary unit price must preserve the recorded decimal amount.'},{status:400})
  }
  if(expectedShippingPrice!==undefined&&(!shippingMethodId||!matchesExpectedShippingDigits(submitted?.expectedShippingPrice,expectedShippingPrice))) {
    return NextResponse.json({error:'A reviewed shipping price requires a selected method and an exact nonnegative BDT amount.'},{status:400})
  }

  // Keep original digits: coercing '1.23000000000000001' to Number hides the excess.
  const qty = exactPurchaseQuantity(submitted?.quantity)
  const invalidQuantity = () => NextResponse.json({ error: purchaseQuantityMessage }, { status: 400 })

  const checkoutKey = request.headers.get('Idempotency-Key')
  if (checkoutKey && !/^[A-Za-z0-9_-]{16,100}$/.test(checkoutKey)) {
    return NextResponse.json({error:'Invalid checkout retry key'},{status:400})
  }
  const checkoutRequestHash = checkoutKey ? createHash('sha256').update(JSON.stringify({endpoint:'create-direct',...parsed.data})).digest('hex') : null
  const replay = async () => {
    if (!checkoutKey) return null
    const existing = await db.orders.findUnique({where:{buyerId_checkoutKey:{buyerId,checkoutKey}},select:{checkoutRequestHash:true,checkoutReceipt:true,checkoutExactQuantity:true}})
    if (!existing) return null
    if (existing.checkoutRequestHash!==checkoutRequestHash || !existing.checkoutReceipt) return NextResponse.json({error:'This checkout retry key belongs to a different order intent.'},{status:409})
    if (qty === null && existing.checkoutExactQuantity === true) return invalidQuantity()
    return NextResponse.json(JSON.parse(existing.checkoutReceipt),{status:200,headers:{'Cache-Control':'private, no-store'}})
  }

  return {data:parsed.data, checkoutKey, checkoutRequestHash, replay, invalidQuantity, qty}
}
