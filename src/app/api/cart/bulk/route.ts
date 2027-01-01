import { unsupportedPurchaseCurrency } from '@/lib/purchase-currency'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { resolveUnitPrice, PricingError } from '@/lib/wholesale-pricing'
import { parsePurchaseInputJson } from '@/lib/purchase-input-json'
import {commercialRequestFingerprint} from '@/lib/commercial-request-identity'
import {checkoutTransaction,isCheckoutBusy} from '@/lib/checkout-write'
import {type Prisma} from '@prisma/client'
import { exactPurchaseQuantity, purchaseQuantityMessage } from '@/lib/purchase-quantity'
import {parseReviewedSampleItem,sameSampleItem,sampleItem,type SampleItem} from '@/lib/sample-request-terms'
import {rfqSku} from '@/lib/rfq-offer'
import {isUsableReviewedPurchaseBasis,unsupportedPurchaseBasisMessage,validReviewedPurchaseBasisDigits} from '@/lib/purchase-basis-precondition'
import {matchesRecordedDecimalDigits} from '@/lib/ordinary-price-precondition'
import { roundQty } from '@/lib/product-contract'

/**
 * REBUILT bulk add-to-cart (Task 51-d) — the wholesale bulk line merger.
 *
 * BEFORE (broken, Task 51-c audit): upserted cartItems with
 * where: { cartId_productId: { cartId: auth.user.id, productId } } — but
 * (a) the cartItems model has NO cartId_productId compound unique (only
 * plain @@index([cartId]) / @@index([productId]) — the upsert threw),
 * (b) it passed the USER id as cartId while carts.id is a separate cuid
 * (FK orphan), (c) no variant support, (d) it REPLACED quantity instead
 * of merging, (e) no MOQ/stock/maxOrderQty checks, (f) no supplierId on
 * created lines (cartItems.supplierId is required).
 *
 * AFTER — mirrors POST /api/cart exactly (Task 50/51 canonical add path):
 *  - requireUserType(['buyer']) → 401 FIRST, then 30/min rate limit.
 *  - Zod body { items: [{ productId, variantId?, quantity ≥1, wishlistItemId? }] },
 *    ≤50 items. wishlistItemId is accepted because the real caller
 *    (bulk-add-to-cart-page.tsx) sends it; every keyed reviewed saved line must match its actual owner's row.
 *    maxOrderQty is NOT accepted from the client — the server reads the real
 *    one from the product row, same as /api/cart.
 *  - The caller's REAL cart row is resolved exactly like /api/cart
 *    (carts.findFirst({ buyerId }) → create if missing) — inside the same
 *    transaction as every line write.
 *  - Each line: product must exist + isActive + isApproved (else honest
 *    rejection), variant must belong to the product, incoming quantity must
 *    meet the real MOQ, then the MERGED total (existing + incoming) must fit
 *    the real maxOrderQty and real stock (variant stock when a variant is
 *    set) — the same rules the single-add path enforces, applied to the
 *    post-merge state. Rejections carry the honest per-item reason
 *    (e.g. 'insufficient stock: 3 left').
 *  - Merge (not replace): existing line for the same (productId, variantId)
 *    → quantity += incoming; new line → create with the product's REAL
 *    supplierId. Duplicate lines within one request merge naturally because
 *    each entry re-reads the line inside the transaction.
 *  - Everything runs in ONE db.$transaction.
 *  - After the write, EVERY cart line is re-priced server-side with the
 *    canonical rule (resolveUnitPrice — variant priceOverride → covering
 *    tier → basePrice) and the GET /api/cart response shape
 *    { cartId, totalItems, totalAmount, suppliers } is returned, plus a real
 *    per-item results array (added | merged | rejected + reason).
 *  - auditLogs: POST /api/cart does not audit-log cart line writes, so this
 *    route mirrors that (no audit where the surrounding code has none).
 */

const bulkBodySchema = z.object({
  items: z
    .array(
      z
        .object({
          productId: z.string().min(1, 'productId is required'),
          variantId: z.string().min(1).nullish(),
          quantity: z
            .number({ message: 'quantity must be a number' })
            .positive('quantity must be greater than 0')
            .max(10000, 'quantity must be at most 10000'),
          // Sent by bulk-add-to-cart-page.tsx (wishlist bulk add). Accepted so
          // the real caller works unchanged; never trusted — cart lines are
          // keyed by (productId, variantId), never by client-said wishlist ids.
          wishlistItemId: z.string().min(1).optional(),
          expectedItem:z.unknown().optional(),expectedUnitPrice:z.number().finite().positive().optional(),expectedCurrency:z.literal('BDT').optional(),
        })
        .strict()
    )
    .min(1, 'items array is required')
    .max(50, 'Bulk add is limited to 50 items per request'),
})

type BulkItem = z.infer<typeof bulkBodySchema>['items'][number]

interface BulkItemResult {
  wishlistItemId?:string
  /** Actual accepted cart row at filing; absent on rejection and older receipts. */
  cartItemId?: string
  productId: string
  variantId: string | null
  status: 'added' | 'merged' | 'rejected'
  /** Line quantity AFTER the write (merged/added), or the requested quantity. */
  quantity: number
  /** Present on merged lines: what the line held before this request. */
  previousQuantity?: number
  /** Present on rejected items: the honest reason, verbatim. */
  reason?: string
  /** Real limit values that caused a rejection (moq / maxOrderQty / stock). */
  details?: Record<string, unknown>
  /** Accepted cart position and quote recorded at this action, not a current
   * price or stock promise after a later catalog or cart change. */
  cartQuoteAtAdd?:{currency:string;unitPrice:number;lineTotal:number;item:SampleItem}|null
}

type ReceiptRow={id:string;buyerId:string;operationKey:string;fingerprint:string;cartId:string;resultsJson:string;createdAt:Date}
function receiptHeader(row:Pick<ReceiptRow,'id'|'cartId'|'createdAt'>){return {id:row.id,cartId:row.cartId,createdAt:row.createdAt.toISOString()}}
function recoverReceipt(row:ReceiptRow,fingerprint:string){
 if(row.fingerprint!==fingerprint)return NextResponse.json({error:'This bulk cart key belongs to different items or quantities.',code:'bulk_cart_filing_changed'},{status:409})
 let results:BulkItemResult[]
 try{
  const saved=JSON.parse(row.resultsJson);if(!Array.isArray(saved)||!saved.length||!saved.every(x=>x&&typeof x.productId==='string'&&(x.variantId===null||typeof x.variantId==='string')&&['added','merged','rejected'].includes(x.status)&&typeof x.quantity==='number'&&Number.isFinite(x.quantity)))throw Error()
  results=saved
 }catch{return NextResponse.json({error:'The bulk cart action exists, but its original results could not be verified.',code:'bulk_cart_receipt_unavailable'},{status:503})}
 return NextResponse.json({success:true,replayed:true,filingReceipt:receiptHeader(row),results,data:null,cartProjection:'not_read_on_replay',message:'Recovered the original cart action. Nothing was added again.'})
}

export async function POST(request: NextRequest) {
  // AUTH FIRST — 401 before any rate limiting or validation.
  const auth = await requireUserType(request, ['buyer'])
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
  }

  // Rate limit AFTER auth — 30 bulk writes per minute per client.
  const rl = checkRateLimit(request, 'cart-bulk-write', 30, 60_000)
  if (!rl.ok) return rateLimitResponse(rl)

  const buyerId = auth.user.id

  // Parse + validate the body (Zod — every write validated).
  const raw=await request.text().catch(()=>null)
  let submitted:ReturnType<typeof parsePurchaseInputJson>
  try{if(raw===null)throw Error();submitted=parsePurchaseInputJson(raw)}catch{return NextResponse.json({error:'Invalid JSON body'},{status:400})}
  const incoming=submitted.body
  if(!incoming||typeof incoming!=='object'||Array.isArray(incoming))return NextResponse.json({error:'Invalid bulk cart body'},{status:400})
  const {recoverOnly,...intent}=incoming
  const key=request.headers.get('Idempotency-Key')
  if(key!==null&&!/^[-A-Za-z0-9_]{16,100}$/.test(key)||recoverOnly!==undefined&&typeof recoverOnly!=='boolean'||recoverOnly&&!key)return NextResponse.json({error:'Use a valid original key for this cart action.'},{status:400})
  const fingerprint=key?commercialRequestFingerprint(raw!,intent):null
  const previous=(client:Pick<Prisma.TransactionClient,'cartBulkAddReceipts'>)=>key?client.cartBulkAddReceipts.findUnique({where:{buyerId_operationKey:{buyerId,operationKey:key}}}):null
  if(key&&fingerprint){
    try{const saved=await previous(db);if(saved)return recoverReceipt(saved,fingerprint)}
    catch{return NextResponse.json({error:'Could not check the original bulk cart receipt.'},{status:503})}
    if(recoverOnly)return NextResponse.json({error:'No recorded bulk cart action matches this key. No new cart addition was made.',code:'bulk_cart_filing_not_found'},{status:409})
  }
  const parsed = bulkBodySchema.safeParse(submitted.body)
  if (!parsed.success) {
    const flat = parsed.error.flatten()
    const firstField = Object.values(flat.fieldErrors)[0]?.[0]
    return NextResponse.json(
      { error: firstField || flat.formErrors[0] || 'Invalid request body', fieldErrors: flat.fieldErrors },
      { status: 400 }
    )
  }
  const items: BulkItem[] = parsed.data.items
  const reviews:(SampleItem|null)[]=[]
  // Unit-bearing decimals (kg: 2.5 kg line is valid) — 2 dp normalization.
  for (const [index, item] of items.entries()) {
    const exact = exactPurchaseQuantity(submitted.itemQuantities[index])
    if (exact === null) return NextResponse.json({ error: `Line ${index + 1}: ${purchaseQuantityMessage}` }, { status: 400 })
    item.quantity = exact
    const opted=item.expectedItem!==undefined||item.expectedUnitPrice!==undefined||item.expectedCurrency!==undefined
    const review=opted?parseReviewedSampleItem(item.expectedItem):null
    if(opted&&(!review||review.productId!==item.productId||review.variantId!==(item.variantId??null)||!validReviewedPurchaseBasisDigits(submitted.cartReviewedPackSizes[index],{unit:review.baseUnit,bundleSize:review.bundleSize})||item.expectedCurrency!=='BDT'||item.expectedUnitPrice===undefined||!matchesRecordedDecimalDigits(submitted.itemExpectedUnitPrices[index],item.expectedUnitPrice)))
      return NextResponse.json({error:'Line '+(index+1)+': review the exact product, option, purchasing unit and stand-alone BDT price before adding it.'},{status:400})
    reviews.push(review)
  }

  try {
    // ─── ONE TRANSACTION: cart resolution + every line check/write ───
    const operation=await checkoutTransaction(!!key,async(tx)=>{
      const earlier=await previous(tx)
      if(earlier)return {kind:'replay' as const,row:earlier}
      // Resolve the caller's REAL cart row the same way /api/cart does.
      let cart = await tx.carts.findFirst({ where: { buyerId } })
      if (!cart) {
        cart = await tx.carts.create({ data: { buyerId } })
      }

      const results: BulkItemResult[] = []

      for (const [index,item] of items.entries()) {
        const review=reviews[index]
        const variantId = item.variantId ?? null
        const reject = (reason: string, details?: Record<string, unknown>): void => {
          results.push({
            ...(item.wishlistItemId?{wishlistItemId:item.wishlistItemId}:{}),
            productId: item.productId,
            variantId,
            status: 'rejected',
            quantity: item.quantity,
            reason,
            details,
          })
        }

        // The row the buyer selected must still be present. A re-save of the
        // same product or a different buyer's selection is not the old row.
        if(item.wishlistItemId){
          if(!review||!key){reject('Review this saved product and its exact quantity before a keyed cart action.',{code:'cart_review_changed',field:'savedSelection'});continue}
          const source=await tx.wishlists.findFirst({where:{id:item.wishlistItemId,buyerId,productId:item.productId},select:{id:true}})
          if(!source){reject('The selected wishlist record is no longer here. No substitute was added.',{code:'cart_review_changed',field:'savedSelection'});continue}
        }
        const product = await tx.products.findUnique({
          where: { id: item.productId },
          select: {
            id: true,
            name:true, sku:true, unit:true, bundleSize:true, currency:true,
            isActive: true,
            isApproved: true,
            stockQuantity: true,
            moq: true,
            maxOrderQty: true,
            supplierId: true,
          },
        })

        if (!product || !product.isActive || !product.isApproved) {
          reject('Product not found or no longer available',review?{code:'cart_review_changed'}:undefined)
          continue
        }

        const currencyIssue=unsupportedPurchaseCurrency(product.currency)
        if(currencyIssue){
          reject(currencyIssue,{code:review?'cart_review_changed':'unsupported_currency',field:'currency',currency:product.currency})
          continue
        }

        if (!isUsableReviewedPurchaseBasis({unit: product.unit, bundleSize: product.bundleSize})) {
          reject(unsupportedPurchaseBasisMessage, { code: review ? 'cart_review_changed' : 'unsupported_purchase_basis', field: 'purchaseBasis', unit: product.unit, bundleSize: product.bundleSize })
          continue
        }

        if (!variantId && await tx.productVariants.count({where:{productId:item.productId}})) {
          reject('Choose a specific product variant before adding to cart',review?{code:'cart_review_changed'}:undefined)
          continue
        }
        // Variant must exist and belong to this product (same rule as /api/cart).
        let variant: {id:string;productId:string;stockQuantity:number;variantName:string;variantValue:string;sku:string|null;priceOverride:number|null} | null = null
        if (variantId) {
          const row = await tx.productVariants.findUnique({ where: { id: variantId } })
          if (!row || row.productId !== item.productId) {
            reject('Invalid variant for this product',review?{code:'cart_review_changed'}:undefined)
            continue
          }
          variant = row
        }

        // The original stand-alone preview refers to the incoming quantity,
        // not to a volume price after merging pre-existing cart quantities.
        if(review){
          const sku=rfqSku(product,variant),current=sku?sampleItem(sku,!!variant):null
          if(!isUsableReviewedPurchaseBasis({unit:product.unit,bundleSize:product.bundleSize})||!current||!sameSampleItem(review,current)||product.currency!==item.expectedCurrency){
            reject('The reviewed item, seller, currency or pack changed. Review the current SKU before adding it.',{code:'cart_review_changed',field:'item'});continue
          }
        }
        // MOQ on the incoming quantity — same check the single-add path makes.
        if (item.quantity < product.moq) {
          reject(`Minimum order quantity is ${product.moq}`, { moq: product.moq })
          continue
        }

        // Existing line for the SAME identity /api/cart uses: cartId + productId + variantId.
        const existing = await tx.cartItems.findFirst({
          where: { cartId: cart.id, productId: item.productId, variantId },
        })

        const stockAvailable = variant ? Math.min(variant.stockQuantity,product.stockQuantity) : product.stockQuantity
        const previousQuantity = existing?.quantity ?? 0
        // Match the single-cart writer before applying stock, MOQ/tier and
        // maximum bounds: 0.10 + 0.20 must be the purchasable 0.30 unit.
        const mergedQuantity = roundQty(previousQuantity + item.quantity)

        // Max order quantity (real column, server-side) applies to the merged line.
        if (mergedQuantity > 10000 || (product.maxOrderQty != null && mergedQuantity > product.maxOrderQty)) {
          reject(`Maximum order quantity is ${product.maxOrderQty}`, {
            maxOrderQty: product.maxOrderQty,
            requestedTotal: mergedQuantity,
            alreadyInCart: previousQuantity,
          })
          continue
        }

        // Stock applies to the merged line — the honest post-merge state.
        if (mergedQuantity > stockAvailable) {
          reject(`insufficient stock: ${stockAvailable} left`, {
            stockAvailable,
            requestedTotal: mergedQuantity,
            alreadyInCart: previousQuantity,
          })
          continue
        }

        if(review){
          let currentPrice:number|null=null
          try{currentPrice=(await resolveUnitPrice(tx,product.id,item.quantity,variant)).unitPrice}catch(error){if(!(error instanceof PricingError))throw error}
          if(currentPrice===null||currentPrice!==item.expectedUnitPrice){
            reject('The stand-alone catalog price changed. Review this quantity again before adding it.',{code:'cart_review_changed',field:'price'});continue
          }
        }
        let cartQuoteAtAdd:BulkItemResult['cartQuoteAtAdd']=null
        if(key&&isUsableReviewedPurchaseBasis({unit:product.unit,bundleSize:product.bundleSize})){
          const sku=rfqSku(product,variant)
          if(sku)try{
            const price=await resolveUnitPrice(tx,product.id,mergedQuantity,variant),amount=price.unitPrice*mergedQuantity
            if(typeof product.currency==='string'&&product.currency.trim()&&Number.isFinite(price.unitPrice)&&price.unitPrice>=0&&Number.isFinite(amount))cartQuoteAtAdd={currency:product.currency,unitPrice:price.unitPrice,lineTotal:amount,item:sampleItem(sku,!!variant)}
          }catch(error){if(!(error instanceof PricingError))throw error}
        }
        if (existing) {
          // MERGE — never replace.
          const changed=await tx.cartItems.update({
            where: { id: existing.id },
            data: { quantity: mergedQuantity },
            select:{id:true},
          })
          results.push({
            ...(item.wishlistItemId?{wishlistItemId:item.wishlistItemId}:{}),
            productId: item.productId,
            variantId,
            status: 'merged',
            cartItemId:changed.id,
            quantity: mergedQuantity,
            previousQuantity,
            ...(key?{cartQuoteAtAdd}:{}),
          })
        } else {
          // NEW line — supplierId always comes from the product row (never the client).
          const created=await tx.cartItems.create({
            select:{id:true},
            data: {
              cartId: cart.id,
              productId: item.productId,
              variantId,
              quantity: item.quantity,
              supplierId: product.supplierId,
            },
          })
          results.push({ ...(item.wishlistItemId?{wishlistItemId:item.wishlistItemId}:{}),productId: item.productId, variantId, status: 'added', cartItemId:created.id, quantity: item.quantity,...(key?{cartQuoteAtAdd}:{}) })
        }
      }

      const receipt=key&&fingerprint?await tx.cartBulkAddReceipts.create({data:{buyerId,operationKey:key,fingerprint,cartId:cart.id,resultsJson:JSON.stringify(results)}}):null
      return {kind:'new' as const,cartId:cart.id,results,receipt}
    })
    if(operation.kind==='replay')return recoverReceipt(operation.row,fingerprint!)
    const {cartId,results,receipt}=operation

    // ─── SERVER TRUTH RE-PRICING (canonical rule, every line) ───
    // Re-read the cart post-write and price it exactly like GET /api/cart so
    // the response reflects what the buyer will actually be charged.
    const cart = await db.carts.findUnique({
      where: { id: cartId },
      include: {
        items: {
          include: {
            product: {
              include: {
                images: { take: 1, orderBy: { sortOrder: 'asc' } },
                priceTiers: { orderBy: { minQty: 'asc' } },
                supplier: { select: { id: true, companyName: true } },
              },
            },
            variant: true,
          },
          orderBy: { addedAt: 'desc' },
        },
      },
    })

    type CartLine = NonNullable<typeof cart>['items'][number]
    type PricedLine = CartLine & {
      unitPrice: number | null
      totalPrice: number | null
      priceSource?: string
      pricingIssueCode?: string
      pricingIssue: string | null
    }

    const pricedItems: PricedLine[] = []
    for (const item of cart?.items ?? []) {
      if (!item.product.isActive || !item.product.isApproved) {
        pricedItems.push({ ...item, unitPrice: null, totalPrice: null, pricingIssue: 'Product is no longer available' })
        continue
      }
      try {
        const resolved = await resolveUnitPrice(
          db,
          item.productId,
          item.quantity,
          item.variant
            ? { id: item.variant.id, productId: item.variant.productId, priceOverride: item.variant.priceOverride }
            : null
        )
        pricedItems.push({
          ...item,
          unitPrice: resolved.unitPrice,
          totalPrice: resolved.unitPrice * item.quantity,
          priceSource: resolved.priceSource,
          pricingIssue: null,
        })
      } catch (pricingError) {
        if (pricingError instanceof PricingError) {
          pricedItems.push({ ...item, unitPrice: null, totalPrice: null, pricingIssue: pricingError.message,pricingIssueCode:pricingError.code })
          continue
        }
        throw pricingError
      }
    }

    // Same supplier grouping as GET /api/cart — subtotals use ONLY server-resolved prices.
    const groupedBySupplier = pricedItems.reduce(
      (groups, item) => {
        const supplierId = item.supplierId
        if (!groups[supplierId]) {
          groups[supplierId] = {
            supplierId,
            supplierName: item.product.supplier?.companyName || 'Unknown',
            items: [],
            subtotal: 0,
          }
        }
        groups[supplierId].items.push(item)
        if (item.totalPrice != null) {
          groups[supplierId].subtotal += item.totalPrice
        }
        return groups
      },
      {} as Record<string, { supplierId: string; supplierName: string; items: typeof pricedItems; subtotal: number }>
    )

    const totalAmount = Object.values(groupedBySupplier).reduce((sum, g) => sum + g.subtotal, 0)

    const added = results.filter((r) => r.status === 'added').length
    const merged = results.filter((r) => r.status === 'merged').length
    const rejected = results.filter((r) => r.status === 'rejected').length

    return NextResponse.json({
      success: true,
      ...(receipt?{replayed:false,filingReceipt:receiptHeader(receipt),cartProjection:'current_at_read'}:{}),
      data: {
        cartId,
        totalItems: pricedItems.length,
        totalAmount,
        totalAmountComplete:pricedItems.every(i=>i.totalPrice!==null),
        unpricedItems:pricedItems.filter(i=>i.totalPrice===null).length,
        suppliers: Object.values(groupedBySupplier),
      },
      // Real per-item outcomes — added/merged/rejected with the honest reason.
      results,
      message: `${added} added, ${merged} merged, ${rejected} rejected`,
    })
  } catch (error) {
    if(key&&fingerprint&&(isCheckoutBusy(error)||error&&typeof error==='object'&&'code' in error&&error.code==='P2002')){
      const saved=await Promise.resolve(previous(db)).catch(()=>null);if(saved)return recoverReceipt(saved,fingerprint)
      return NextResponse.json({error:'This cart action is still being processed. Recover the original key.',code:'bulk_cart_busy'},{status:409})
    }
    console.error('CartBulk POST error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
