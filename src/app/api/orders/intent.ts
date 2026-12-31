import { revisionValid } from '@/lib/address-book-version'
import { ORDINARY_CHECKOUT_METHODS } from '@/lib/ordinary-checkout-methods'
import { readPurchaseInputJson } from '@/lib/purchase-input-json'
import { exactPurchaseQuantity, normalizeExactPurchaseInput, purchaseQuantityMessage } from '@/lib/purchase-quantity'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createHash } from 'node:crypto'
import { db } from '@/lib/db'
import { roundQty } from '@/lib/product-contract'
import { reviewedVariantIdentitySchema } from '@/lib/variant-identity-schema'
import { normalizeReviewedVariantIdentity } from '@/lib/variant-identity-precondition'
import { reviewedPurchaseBasisSchema } from '@/lib/purchase-basis-schema'
import { normalizeReviewedPurchaseBasis, validReviewedPurchaseBasisDigits } from '@/lib/purchase-basis-precondition'
import { isReviewedOrdinaryUnitPrice, matchesReviewedOrdinaryPriceDigits } from '@/lib/ordinary-price-precondition'
import { isExactExpectedShippingPrice, matchesExpectedShippingDigits } from '@/lib/shipping-quote-precondition'

/* Body schema: optional reviewed ordinary price is only a precondition; charges are server-derived. */
const orderItemSchema = z.object({
  productId: z.string().min(1, 'productId is required'),
  variantId: z.string().min(1).optional().nullable(),
  quantity: z.preprocess(normalizeExactPurchaseInput, z.coerce
    .number()
    .positive('Quantity must be greater than 0')
    .max(10000, 'Quantity exceeds the per-line limit of 10000')),
  expectedUnitPrice: z.number().refine(isReviewedOrdinaryUnitPrice,'Reviewed ordinary unit price must be a positive exact recorded amount.').optional(),
  expectedPurchaseBasis: reviewedPurchaseBasisSchema.optional(),
  expectedVariantIdentity: reviewedVariantIdentitySchema.optional(),
})

const createOrderSchema = z.object({
  // t191 SECURITY HARDENING (mirrors create-direct): a wholesale order
  // ships physical goods — an order without a real shipping address can
  // never be fulfilled, so the address is REQUIRED (and must belong to the
  // buyer — validated below). The checkout page always sends it; direct
  // API callers no longer get address-less orders through.
  shippingAddressId: z.string().min(1, 'shippingAddressId is required'),
  expectedShippingAddressRevision:z.string().refine(revisionValid,'Invalid reviewed delivery address revision.').optional(),
  couponCode: z.string().min(1).optional().nullable(),
  items: z.array(orderItemSchema).min(1, 'At least one item is required').max(50, 'Too many items per order'),
  // Optional for legacy clients. Current web checkout always supplies
  // actual cart-line IDs (not product IDs) and a unique retry key.
  cartItemIds: z.array(z.string().min(1)).min(1).max(50).optional(),
  acceptSeparateShipping: z.boolean().optional(),

  // Task 70: pay the (server-priced) total straight from the buyer's real
  // wallet balance — the order lands PAID in the same transaction that
  // decrements stock. Omitted/false keeps the classic UNPAID manual leg.
  payWithWallet: z.boolean().optional(),
  // t194 ZERO-PAYMENT HARDENING: an order can no longer be created with NO
  // payment intent at all. The buyer must explicitly pick HOW they pay:
  //   wallet        → debited now, order lands 'paid' (402 if balance short)
  //   bank_transfer → pending payments row + instructions, verified later
  //   mobile_banking→ pending payments row + instructions, verified later
  //   cod           → explicit pay-on-delivery choice, stays 'unpaid'
  // Legacy callers that only send payWithWallet=true still map to 'wallet'.
  // A request with NEITHER payWithWallet=true NOR paymentMethod is rejected
  // with 400 — the silent zero-payment order path is closed.
  paymentMethod: z
    .enum(ORDINARY_CHECKOUT_METHODS)
    .optional(),
  // Task 95: the shipping method the buyer picked PER SUPPLIER SHIPMENT.
  // The optional reviewed price is only a precondition. The server still
  // re-quotes against the active configuration and calculates the fee.
  shippingChoices: z
    .array(
      z.object({
        supplierId: z.string().min(1, 'supplierId is required'),
        methodId: z.string().min(1, 'methodId is required'),
        expectedPrice: z.number().refine(isExactExpectedShippingPrice,'Reviewed shipping price must be an exact nonnegative BDT amount.').optional(),
      })
    )
    .max(20, 'Too many shipping choices')
    .optional(),
})

/** Shared input normalization for submission and read-only receipt lookup. Never creates an order. */
export async function prepareCartIntent(request: NextRequest, buyerId:string){
  const submitted = await readPurchaseInputJson(request).catch(() => null)
  const body = submitted?.body
  const parsed = createOrderSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid request body' },
      { status: 400 }
    )
  }
  const {items,cartItemIds,shippingChoices,payWithWallet,paymentMethod} = parsed.data
  for(const [index,item] of items.entries()){
    if(item.expectedVariantIdentity){
      if(!item.variantId)return NextResponse.json({error:'A reviewed option identity requires the exact selected variant.'},{status:400})
      item.expectedVariantIdentity=normalizeReviewedVariantIdentity(item.expectedVariantIdentity)
    }
    if(item.expectedPurchaseBasis){
      if(!validReviewedPurchaseBasisDigits(submitted?.itemExpectedPurchaseBasisBundleSizes[index],item.expectedPurchaseBasis)){
        return NextResponse.json({error:'Reviewed purchase pack count must preserve the recorded decimal amount.'},{status:400})
      }
      item.expectedPurchaseBasis=normalizeReviewedPurchaseBasis(item.expectedPurchaseBasis)
    }
    if(item.expectedUnitPrice!==undefined&&!matchesReviewedOrdinaryPriceDigits(submitted?.itemExpectedUnitPrices[index],item.expectedUnitPrice)){
      return NextResponse.json({error:'Reviewed ordinary unit price must preserve the recorded decimal amount.'},{status:400})
    }
  }
  for (const [index,choice] of (shippingChoices??[]).entries()) {
    if(choice.expectedPrice!==undefined&&!matchesExpectedShippingDigits(submitted?.shippingChoiceExpectedPrices[index],choice.expectedPrice)) {
      return NextResponse.json({error:'Reviewed shipping price must be an exact nonnegative BDT amount.'},{status:400})
    }
  }

  // t194: a payment intent is MANDATORY. payWithWallet=true is the legacy
  // spelling of method 'wallet'; anything else must name its method.
  const wantsWallet = payWithWallet === true || paymentMethod === 'wallet'
  const effectiveMethod = wantsWallet ? 'wallet' : paymentMethod
  if (!effectiveMethod) {
    return NextResponse.json(
      { error: 'A payment method is required — choose wallet, bank transfer, mobile banking or cash on delivery.' },
      { status: 400 },
    )
  }
  const exactQuantities = (submitted?.itemQuantities ?? []).map(exactPurchaseQuantity)
  const invalidIndex = exactQuantities.findIndex(quantity => quantity === null)
  const invalidQuantity = () => NextResponse.json({ error: `Line ${invalidIndex + 1}: ${purchaseQuantityMessage}` }, { status: 400 })
  // Retain historical normal-checkout fingerprint construction, which used
  // rounded quantities. Only committed legacy receipts can use its fallback.
  for (const [index, item] of items.entries()) {
    item.quantity = exactQuantities[index] ?? roundQty(item.quantity)
  }

  const lineKey = (item: { productId: string; variantId?: string | null }) => JSON.stringify([item.productId, item.variantId ?? null])
  const itemKeys = new Set(items.map(lineKey))
  if (itemKeys.size !== items.length) {
    return NextResponse.json({ error: 'Duplicate product/variant lines: combine quantities before ordering.' }, { status: 400 })
  }
  if (cartItemIds && (new Set(cartItemIds).size !== cartItemIds.length || cartItemIds.length !== items.length)) {
    return NextResponse.json({ error: 'Selected cart lines do not match the order.' }, { status: 400 })
  }
  const checkoutKey = request.headers.get('Idempotency-Key')
  if (checkoutKey && !/^[A-Za-z0-9_-]{16,100}$/.test(checkoutKey)) {
    return NextResponse.json({ error: 'Invalid checkout retry key' }, { status: 400 })
  }
  if (cartItemIds && !checkoutKey) {
    return NextResponse.json({ error: 'A checkout retry key is required for selected cart lines.' }, { status: 400 })
  }
  const checkoutRequestHash = checkoutKey
    ? createHash('sha256').update(JSON.stringify({ endpoint: 'orders', ...parsed.data })).digest('hex')
    : null
  // Replay is deliberately before address/cart lookups: a committed
  // checkout consumed its cart lines and the address may since be edited.
  const replay = async () => {
    if (!checkoutKey) return null
    const existing = await db.orders.findUnique({ where: { buyerId_checkoutKey: { buyerId, checkoutKey } },
      select: { checkoutRequestHash: true, checkoutReceipt: true, checkoutExactQuantity: true } })
    if (!existing) return null
    if (existing.checkoutRequestHash !== checkoutRequestHash || !existing.checkoutReceipt) {
      return NextResponse.json({ error: 'This checkout retry key belongs to a different order intent.' }, { status: 409 })
    }
    if (invalidIndex !== -1 && existing.checkoutExactQuantity === true) return invalidQuantity()
    return NextResponse.json(JSON.parse(existing.checkoutReceipt),{status:200,headers:{'Cache-Control':'private, no-store'}})
  }

  return {data:parsed.data, checkoutKey, checkoutRequestHash, replay, invalidQuantity, invalidIndex,lineKey,wantsWallet,effectiveMethod}
}
