import {selectedShippingAddress,shippingAddressError} from '@/lib/reviewed-shipping-address'
import {revisionValid} from '@/lib/address-book-version'
import { acquireCheckoutKey, checkoutTransaction, isCheckoutBusy } from '@/lib/checkout-write'
import { applyHistoricalPoolPrice, GroupPoolConflict } from '@/lib/group-pool-pricing'
import { pendingBuyerHold } from '@/lib/payouts'
import { holdEscrowInTx } from '@/lib/escrow'
import { readPurchaseInputJson } from '@/lib/purchase-input-json'
import { exactPurchaseQuantity, normalizeExactPurchaseInput, purchaseQuantityMessage } from '@/lib/purchase-quantity'
import { CheckoutStockError, checkPurchaseBalance, reserveCheckoutStock } from '@/lib/checkout-stock'
import {exactOrdinaryAmounts,ordinaryTotalRule} from '@/lib/ordinary-settlement'
import { snapshotOrderFinancials } from '@/lib/order-financials'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { createHash } from 'node:crypto'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { notifyOrderMilestone } from '@/lib/notifications'
import { resolveUnitPrice, PricingError } from '@/lib/wholesale-pricing'
import { broadcastToRoom } from '@/lib/realtime-broadcast'
import { buildAddressSnapshot } from '@/lib/addresses'
import { reviewedVariantIdentitySchema } from '@/lib/variant-identity-schema'
import { normalizeReviewedVariantIdentity, assertReviewedVariantIdentity, VariantIdentityChangedError } from '@/lib/variant-identity-precondition'
import { reviewedPurchaseBasisSchema } from '@/lib/purchase-basis-schema'
import { normalizeReviewedPurchaseBasis, validReviewedPurchaseBasisDigits, assertReviewedPurchaseBasis, PurchaseBasisChangedError } from '@/lib/purchase-basis-precondition'
import { assertReviewedOrdinaryUnitPrice, OrdinaryPriceChangedError, isReviewedOrdinaryUnitPrice, matchesReviewedOrdinaryPriceDigits } from '@/lib/ordinary-price-precondition'
import { assertExpectedShippingQuote, ShippingQuoteChangedError, isExactExpectedShippingPrice, matchesExpectedShippingDigits } from '@/lib/shipping-quote-precondition'
import { computeQuote, shipmentWeightKg, exactShippingGoodsSubtotal } from '@/lib/shipping'
import { activePromotionFilter, resolveBestPromotionApplication, claimPromotionUsage } from '@/lib/promotions'
import { PromotionUsageError } from '@/lib/promotions-errors'

/**
 * POST /api/orders/create-direct — Buy Now (single product, no cart).
 *
 * SECURITY CONTRACT (de-fake campaign Task 37/38, pricing rule Task 50-b):
 * - The server is the ONLY source of price: the recorded unitPrice is always
 *   resolved by the canonical wholesale pricing rule in
 *   src/lib/wholesale-pricing.ts (variant priceOverride → matching price
 *   tier → basePrice). Any client-sent unitPrice/supplierId/total is ignored,
 *   not validated — a client cannot choose what it pays.
 * - MOQ and maxOrderQty are enforced on the server (422 with the real limit).
 * - Variant stock is decremented atomically with a guarded update — a
 *   variant oversell returns 409 with the REAL remaining stock.
 * - Orders are ALWAYS created paymentStatus='unpaid'. No payment method in
 *   this request (or any client request) can mark an order paid. The only
 *   paths to 'paid' are the HMAC-verified payment webhook
 *   (/api/payments/webhook) or audited admin verification
 *   (/api/admin/orders/[id]/verify-payment).
 * - supplierId is taken from the product row, never from the client.
 */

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

/** Task 95: thrown when the shipping choice cannot be honored — 400 for
 *  structurally wrong requests, 409 when the quoted book no longer covers
 *  the picked method. */
class ShippingChoiceError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = 'ShippingChoiceError'
    this.status = status
  }
}

export async function POST(request: NextRequest) {
  try {
    // Auth-first (Task 51-a mandate), then the purchase abuse guard.
    const authResult = await requireUserType(request, ['buyer'])
    if (!authResult.authenticated || !authResult.user) {
      return NextResponse.json({ error: authResult.error || 'Authentication required' }, { status: 401 })
    }

    const rl = checkRateLimit(request, 'orders-create-direct', 10, 60_000)
    if (!rl.ok) return rateLimitResponse(rl)

    const buyerId = authResult.user.id

    // NOTE: unitPrice / supplierId / totalAmount are deliberately NOT read
    // from the body — the server derives all of them from the database.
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
    const { productId, variantId, shippingAddressId, shippingMethodId, paymentMethod, acceptSeparateShipping, expectedShippingPrice, expectedUnitPrice, expectedPurchaseBasis, expectedVariantIdentity } = parsed.data
    if(expectedUnitPrice!==undefined&&!matchesReviewedOrdinaryPriceDigits(submitted?.expectedUnitPrice,expectedUnitPrice)){
      return NextResponse.json({error:'Reviewed ordinary unit price must preserve the recorded decimal amount.'},{status:400})
    }
    if(expectedShippingPrice!==undefined&&(!shippingMethodId||!matchesExpectedShippingDigits(submitted?.expectedShippingPrice,expectedShippingPrice))) {
      return NextResponse.json({error:'A reviewed shipping price requires a selected method and an exact nonnegative BDT amount.'},{status:400})
    }

    // t196 ZERO-PAYMENT GATE: cash on delivery ships goods before any money
    // arrives, so an UNVERIFIED account must never be able to place one.
    // The verification flags come from the session row (validateSession
    // select) — editing the request body cannot bypass this.
    if (
      paymentMethod === 'cod' &&
      !authResult.user.isEmailVerified &&
      !authResult.user.isPhoneVerified
    ) {
      return NextResponse.json(
        {
          error: 'Cash on Delivery requires a verified account — verify your email or phone in your profile first.',
          code: 'COD_VERIFICATION_REQUIRED',
        },
        { status: 403 },
      )
    }

    /** Thrown when the wallet cannot cover the server-priced total. */
    class WalletInsufficientError extends Error {
      balance: number
      constructor(balance: number) {
        super('Insufficient wallet balance for this order')
        this.name = 'WalletInsufficientError'
        this.balance = balance
      }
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
      return NextResponse.json(JSON.parse(existing.checkoutReceipt),{status:200})
    }
    const previous = await replay()
    if (previous) return previous
    if (qty === null) return invalidQuantity()
    if (checkoutKey && !shippingMethodId && acceptSeparateShipping!==true) {
      return NextResponse.json({error:'Confirm that shipping will be arranged and paid separately with the supplier.'},{status:400})
    }

    // Validate shipping address belongs to this buyer
    // Task 87: capture the address for the immutable order-time snapshot
    // (addresses are user-deletable; the FK alone would lose the history).
    // t190: schema now REQUIRES shippingAddressId — the address must exist
    // AND belong to this buyer, or the order is refused outright.


    const orderNumber = 'ORD-' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 6).toUpperCase()

    const releaseCheckout = await acquireCheckoutKey(buyerId, checkoutKey)
    try {
      const queuedReplay = await replay()
      if (queuedReplay) return queuedReplay
      // Atomic creation — order + sub-order + item + tracking + pricing +
      // stock decrement all resolve inside ONE transaction.
      const order = await checkoutTransaction(Boolean(checkoutKey), async (tx) => {
        const address=await selectedShippingAddress(tx,buyerId,shippingAddressId,parsed.data.expectedShippingAddressRevision)
        const shippingAddressSnapshot=buildAddressSnapshot(address),shippingDistrict=address.district
        // Load the real product — the only source of truth for price & supplier
        const product = await tx.products.findUnique({ where: { id: productId } })
        if (!product || !product.isActive || !product.isApproved) {
          throw new PricingError('PRODUCT_NOT_FOUND', 'Product not available')
        }

        assertReviewedPurchaseBasis(productId,variantId??null,qty,expectedPurchaseBasis,product)

        if (!variantId && await tx.productVariants.count({where:{productId}})) {
          throw new PricingError('VARIANT_MISMATCH','Choose a specific product variant before ordering')
        }
        // Variant must exist and belong to this product
        let variantRef: { id: string; productId: string; priceOverride: number | null } | null = null
        if (variantId) {
          const variant = await tx.productVariants.findUnique({ where: { id: variantId } })
          if (!variant || variant.productId !== productId) {
            throw new PricingError('VARIANT_MISMATCH', 'Invalid variant for this product')
          }
          assertReviewedVariantIdentity(productId,variantId,qty,expectedVariantIdentity,variant)
          variantRef = { id: variant.id, productId: variant.productId, priceOverride: variant.priceOverride }
        }

        // Fail fast on product-level stock before pricing (variant-level
        // stock is guarded atomically at decrement time below).
        checkPurchaseBalance(product.stockQuantity, qty, `Insufficient stock for ${product.name}`)

        // SERVER TRUTH: the recorded unitPrice always comes from the pricing
        // rule. MOQ and maxOrderQty are enforced here (PricingError → 422
        // with the real limit in `details`).
        const resolved = await resolveUnitPrice(tx, productId, qty, variantRef)
        assertReviewedOrdinaryUnitPrice(productId,variantId??null,qty,expectedUnitPrice,resolved)

        // SECURITY: supplier always comes from the product row (anti-manipulation)
        const supplierId = product.supplierId
        if (!supplierId) {
          throw new PricingError('PRODUCT_NOT_FOUND', 'Product has no supplier assigned')
        }

        const pool = await applyHistoricalPoolPrice(tx,{buyerId,productId,variantId,quantity:qty,unitPrice:resolved.unitPrice,currency:resolved.currency,orderNumber})
        let totalPrice = resolved.unitPrice * qty - pool.savings
        let lineUnitPrice = totalPrice / qty

        // Task 100: PLATFORM PROMOTION — the same engine the cart path uses,
        // applied BEFORE the order total (goods → promotion → + shipping).
        // Automatic: no code, no opt-in. The usage claim is atomic; a
        // campaign exhausted between read and write refuses the order (409).
        // Task 115: TWO OWNERS — a seller campaign (supplierId set) may only
        // score lines from its own supplier; this path is single-product, so
        // the guard drops foreign campaigns before the resolver sees them.
        let appliedPromotion: { id: string; name: string; discount: number; supplierId: string | null } | null = null
        {
          const now = new Date()
          const rows = await tx.promotionProducts.findMany({
            where: { productId, promotion: activePromotionFilter(now) },
            include: {
              promotion: {
                select: {
                  id: true, name: true, type: true, value: true, minOrderAmount: true,
                  maxDiscount: true, usageLimit: true, usedCount: true, isActive: true, validFrom: true, validUntil: true,
                  supplierId: true,
                },
              },
            },
          })
          const ownRows = rows.filter((row) => row.promotion.supplierId === null || row.promotion.supplierId === supplierId)
          if (ownRows.length > 0) {
            const best = resolveBestPromotionApplication(
              ownRows.map((row) => ({ promotion: row.promotion, pinnedProductIds: new Set([productId]) })),
              [{ productId, totalPrice }],
              now
            )
            if (best) {
              await claimPromotionUsage(tx, best.promotion)
              appliedPromotion = { id: best.promotion.id, name: best.promotion.name, discount: best.discount, supplierId: best.promotion.supplierId }
              await tx.auditLogs.create({
                data: {
                  actorId: buyerId,
                  action: 'promotion_applied',
                  entityType: 'orders',
                  entityId: orderNumber,
                  metadata: JSON.stringify({
                    promotionId: best.promotion.id,
                    promotionName: best.promotion.name,
                    type: best.promotion.type,
                    value: best.promotion.value,
                    promotedSubtotal: best.promotedSubtotal,
                    discount: best.discount,
                    funding: best.promotion.supplierId ? 'seller' : 'platform',
                  }),
                },
              })
            }
          }
        }

        // Task 95: SHIPPING — re-quote the shipment server-side when the
        // buyer picked a method. Weight = qty × product.weightKg (null
        // weight = honestly unquotable, never priced as 0 kg), district
        // from the buyer's own address, subtotal = the server-priced goods.
        let shippingFee = 0
        let shippingLeg: {
          methodId: string
          methodName: string
          price: number
          weightKg: number
        } | null = null
        if (shippingMethodId) {
          if (!shippingDistrict) {
            throw new ShippingChoiceError(
              'A shipping address with a district is required when a shipping method is selected',
              400
            )
          }
          if (product.weightKg === null || product.weightKg === undefined) {
            throw new ShippingChoiceError(
              `Shipping cannot be quoted: "${product.name}" has no usable measured weight — review separate supplier shipping before placing the order`,
              400
            )
          }
          const weightKg = shipmentWeightKg([{ quantity: qty, weightKg: product.weightKg }])
          if (weightKg === null) {
            throw new ShippingChoiceError(
              `Shipping cannot be quoted for "${product.name}": a usable measured shipment weight is unavailable. Review separate supplier shipping.`,
              400
            )
          }
          const [zones, methods, rates] = await Promise.all([
            tx.shippingZones.findMany(),
            tx.shippingMethods.findMany(),
            tx.shippingRates.findMany(),
          ])
          const quoteSubtotal = exactShippingGoodsSubtotal([{unitPrice:resolved.unitPrice,quantity:qty,recordedSavings:pool.savings}]) ?? totalPrice
          const options = computeQuote(zones, methods, rates, shippingDistrict, weightKg, quoteSubtotal)
          const picked = options.find((o) => o.methodId === shippingMethodId)
          assertExpectedShippingQuote(supplierId,shippingMethodId,expectedShippingPrice,picked)
          if (!picked) {
            throw new ShippingChoiceError(
              `The selected shipping method no longer covers this shipment (${weightKg}kg to ${shippingDistrict}) — refresh the shipping options and pick again`,
              409
            )
          }
          shippingFee = picked.price
          shippingLeg = {
            methodId: picked.methodId,
            methodName: picked.methodName,
            price: picked.price,
            weightKg,
          }
        }
        // ORDER total = goods after promotion + quoted shipping — payment math reads this.
        const basis=[{unitPrice:resolved.unitPrice,quantity:qty,recordedSavings:pool.savings}]
        const exactLine=exactOrdinaryAmounts(basis),exactSupplier=exactOrdinaryAmounts(basis,[],[appliedPromotion?.supplierId?appliedPromotion.discount:0])
        const exactTotal=exactLine&&exactSupplier?exactOrdinaryAmounts(basis,[shippingFee],[appliedPromotion?.discount??0]):null
        const orderTotal=exactTotal?.payable ?? Math.round((totalPrice-(appliedPromotion?.discount??0)+shippingFee)*100)/100
        if(exactTotal&&exactLine){
          totalPrice=exactLine.raw
          lineUnitPrice=pool.savings?totalPrice/qty:resolved.unitPrice
        }

        // t194: wallet leg — guarded debit inside the same tx (race-proof
        // conditional updateMany, identical doctrine to the cart checkout).
        let walletLeg: { walletId: string; balanceAfter: number } | null = null
        if (orderTotal <= 0) throw new WalletInsufficientError(0)
        if (paymentMethod === 'wallet') {
          const wallet = await tx.wallets.findFirst({ where: { userId: buyerId } })
          const held = await pendingBuyerHold(tx, buyerId)
          const available = Math.max(0, (wallet?.balance ?? 0) - held)
          if (!wallet || available + 1e-8 < orderTotal) {
            throw new WalletInsufficientError(available)
          }
          const debited = await tx.wallets.updateMany({
            where: { id: wallet.id, balance: { gte: orderTotal + held } },
            data: { balance: { decrement: orderTotal } },
          })
          if (debited.count === 0) {
            const current = await tx.wallets.findFirst({ where: { userId: buyerId } })
            throw new WalletInsufficientError(Math.max(0, (current?.balance ?? 0) - held))
          }
          walletLeg = { walletId: wallet.id, balanceAfter: wallet.balance - orderTotal }
        }

        const newOrder = await tx.orders.create({
          data: {
            buyerId,
            orderNumber,
            totalAmount: orderTotal,
            shippingFee,
            promotionId: appliedPromotion?.id ?? null,
            promotionName: appliedPromotion?.name ?? null,
            promotionDiscount: appliedPromotion?.discount ?? 0,
            paymentStatus: walletLeg ? 'paid' : 'unpaid',
            shippingAddressId,
            shippingAddressSnapshot,
            checkoutKey: checkoutKey || null,
            checkoutRequestHash,
          },
        })

        // t194: wallet ledger + verified payments row (money was real).
        let walletPaymentId: string | null = null
        if (walletLeg) {
          const walletTx = await tx.walletTransactions.create({
            data: {
              walletId: walletLeg.walletId,
              type: 'payment',
              amount: -orderTotal,
              balanceAfter: walletLeg.balanceAfter,
              description: `Order ${orderNumber} paid from wallet balance`,
              relatedEntityId: newOrder.id,
            },
          })
          const walletPayment = await tx.payments.create({
            data: {
              orderId: newOrder.id,
              method: 'wallet',
              amount: orderTotal,
              status: 'success',
              transactionId: `WALLET-${orderNumber}`,
              gatewayResponse: JSON.stringify({
                walletTransactionId: walletTx.id,
                paidFrom: 'wallet_balance',
                balanceAfter: walletLeg.balanceAfter,
              }),
              paidAt: new Date(),
            },
          })
          walletPaymentId = walletPayment.id
        }

        // t194: manual legs get a REAL pending payments row in the same tx —
        // the order is born awaiting payment verification, never a silent
        // free order. 'cod' leaves no row (cash collected on delivery).
        let manualPaymentId: string | null = null
        if (paymentMethod === 'bank_transfer' || paymentMethod === 'mobile_banking' || paymentMethod === 'cod') {
          const manualPayment = await tx.payments.create({
            data: {
              orderId: newOrder.id,
              method: paymentMethod,
              amount: orderTotal,
              status: 'pending',
            },
          })
          manualPaymentId = manualPayment.id
        }

        // SELLER-FUNDED (Task 115): a seller campaign's discount comes off
        // THIS supplier's subOrder subtotal too (the seller gives it from
        // their own pocket) — subtotal is written POST-discount so escrow,
        // payouts and every revenue reader stay consistent; campaignDiscount
        // keeps the delta visible against the full orderItems line truth.
        const sellerFundedDiscount = appliedPromotion?.supplierId ? (appliedPromotion?.discount ?? 0) : 0
        const subOrder = await tx.subOrders.create({
          data: {
            orderId: newOrder.id,
            supplierId,
            subtotal: exactTotal&&exactSupplier ? exactSupplier.raw : totalPrice - sellerFundedDiscount,
            campaignDiscount: sellerFundedDiscount,
            shippingCost: shippingLeg ? shippingLeg.price : null,
            shippingMethodId: shippingLeg?.methodId ?? null,
            shippingMethodName: shippingLeg?.methodName ?? null,
            status: 'pending',
            // estimatedDelivery intentionally left null — set by the supplier
            // when they actually confirm the order, never fabricated here.
          },
        })
        if (shippingLeg) {
          await tx.auditLogs.create({
            data: {
              actorId: buyerId,
              action: 'shipping_selected',
              entityType: 'subOrders',
              entityId: subOrder.id,
              metadata: JSON.stringify({
                orderId: newOrder.id,
                orderNumber,
                supplierId,
                methodId: shippingLeg.methodId,
                methodName: shippingLeg.methodName,
                price: shippingLeg.price,
                weightKg: shippingLeg.weightKg,
                district: shippingDistrict,
              }),
            },
          })
        }

        await tx.orderItems.create({
          data: {
            subOrderId: subOrder.id,
            productId,
            variantId: variantId || null,
            quantity: qty,
            unitPrice: lineUnitPrice,
            totalPrice,
          },
        })

        await tx.orderTracking.create({
          data: {
            subOrderId: subOrder.id,
            status: 'pending',
            location: 'Order placed',
            note: 'Order has been created and is awaiting payment and supplier confirmation.',
          },
        })

        await reserveCheckoutStock(tx, { productId, variantId, quantity: qty })

        if (walletPaymentId) await holdEscrowInTx(tx, newOrder.id, buyerId)
        await snapshotOrderFinancials(tx,newOrder.id,exactTotal?ordinaryTotalRule:undefined)
        const receipt = {
        success: true,
        data: {
          orderId: newOrder.id,
          orderNumber: newOrder.orderNumber,
          totalAmount: newOrder.totalAmount,
          shippingFee: newOrder.shippingFee,
          paymentStatus: newOrder.paymentStatus,
          // t194: the honest receipt — the method chosen + pending payment
          // row for the manual legs awaiting verification.
          paymentMethod,
          walletPaymentId: walletPaymentId,
          manualPaymentId: manualPaymentId,
          // Task 100: the honest buy-now receipt — the campaign that applied.
          promotionApplied: appliedPromotion,
          groupPoolDiscount: pool.savings > 0 ? { amount:pool.savings } : null,
        },
      }
        if (checkoutKey) await tx.orders.update({where:{id:newOrder.id},data:{checkoutReceipt:JSON.stringify(receipt),checkoutExactQuantity:true}})
        return { order: newOrder, subOrder, supplierId, appliedPromotion, walletPaymentId, manualPaymentId, receipt }
      })
      releaseCheckout()

      await notifyOrderMilestone(buyerId, order.order.orderNumber, 'confirmed', order.order.id)

      // Real-time (Task 51-a): the seller gets a live order:new push on their
      // seller:<supplierId> room — real persisted values, no buyer PII.
      void broadcastToRoom(`seller:${order.supplierId}`, 'order:new', {
        orderId: order.order.id,
        subOrderIds: [order.subOrder.id],
        itemCount: qty,
        // Goods subtotal of the seller's slice (consistent with the cart
        // path) — the quoted shipping rides on the subOrder row they see
        // through their authenticated GET.
        totalAmount: order.subOrder.subtotal,
        createdAt: order.order.createdAt.toISOString(),
      })

      return NextResponse.json(order.receipt,{status:201})
    } catch (txError) {
      const committed = await replay()
      if (committed) return committed
      const addressError=shippingAddressError(txError);if(addressError)return addressError
      if (txError instanceof CheckoutStockError) {
        return NextResponse.json(
          { error: txError.message, available: txError.available },
          { status: 409 }
        )
      }
      if (txError instanceof WalletInsufficientError) {
        // 402 Payment Required — with the REAL balance so the buy-now page
        // can state exactly how much is missing.
        return NextResponse.json(
          { error: 'Insufficient wallet balance for this order — top up or pick another payment method.', walletBalance: txError.balance },
          { status: 402 }
        )
      }
      if (txError instanceof GroupPoolConflict) return NextResponse.json({ error: txError.message, code:txError.code }, { status:409 })
      if (txError instanceof PromotionUsageError) {
        return NextResponse.json({ error: txError.message }, { status: 409 })
      }
      if(txError instanceof VariantIdentityChangedError){
        return NextResponse.json(txError.response(),{status:409})
      }
      if(txError instanceof PurchaseBasisChangedError){
        return NextResponse.json(txError.response(),{status:409})
      }
      if (txError instanceof OrdinaryPriceChangedError) {
        return NextResponse.json(txError.response(),{status:409})
      }
      if (txError instanceof ShippingQuoteChangedError) {
        return NextResponse.json(txError.response(),{status:409})
      }
      if (txError instanceof ShippingChoiceError) {
        return NextResponse.json({ error: txError.message }, { status: txError.status })
      }
      if (txError instanceof PricingError) {
        return NextResponse.json(
          { error: txError.message, code: txError.code, ...txError.details },
          { status: txError.status }
        )
      }
      throw txError
    } finally {
      releaseCheckout()
    }
  } catch (error) {
    if (isCheckoutBusy(error)) return NextResponse.json({ error: 'Checkout is temporarily busy. Check recent orders, then retry with the same checkout key where available.', code:'CHECKOUT_BUSY' }, { status:503, headers:{ 'Retry-After':'2' } })
    console.error('Direct order creation error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
