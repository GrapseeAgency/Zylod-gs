import {parseRfqReview,reviewedLinkedRfqSku} from '@/lib/rfq-reviewed-item'
import {newRfqFilingRecord, previousRfqFiling, rfqFilingFingerprint, rfqFilingProof, validRfqFilingKey, type RfqFilingIntent} from '@/lib/rfq-filing-receipt'
import { parsePurchaseInputJson } from '@/lib/purchase-input-json'
import {exactPurchaseQuantity} from '@/lib/purchase-quantity'
import { exactRfqGridToken } from '@/lib/rfq-negotiated-price'
import { explicitRfqDeadlineCalendarValid } from '@/lib/explicit-calendar-date'
import type { Prisma } from '@prisma/client'
import { buyerRfqHistoryPage, positivePageParam } from '@/lib/buyer-rfq-history'
import { rfqFulfillmentLinks } from '@/lib/rfq-fulfillment-link'
import { rfqSubmissionWindow } from '@/lib/rfq-submission-window'
import { basketRequestSchema, createBasket, sourcingRequestSchema, createSourcingBasket, basketItemView, parseBasketOffer } from '@/lib/rfq-basket'
import { acquireCheckoutKey, checkoutTransaction, isCheckoutBusy } from '@/lib/checkout-write'
import { rfqErrorResponse } from '@/lib/rfq-write'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { rfqSku, parseRequestedSku, parseRfqOffer } from '@/lib/rfq-offer'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { exactRfqPurchaseQuantity } from '@/lib/rfq-purchase-quantity'

/**
 * GET /api/rfq — list RFQ requests for the authenticated user
 * Query params: role (buyer|supplier), status, page, limit; buyer history also accepts q and cursor.
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request)
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    }
    const userId = auth.user.id

    const { searchParams } = request.nextUrl
    const role = searchParams.get('role') || auth.user.userType || 'buyer'
    const status = searchParams.get('status') || ''
    const page = positivePageParam(searchParams.get('page'), 1, 40_000_000)
    const limit = positivePageParam(searchParams.get('limit'), 20, 50)

    const skip = (page - 1) * limit
    // Task 82: role=supplier filters by the caller's SUPPLIER PROFILE id —
    // rfqQuotes.supplierId is a supplierProfiles reference (schema relation),
    // so the old `supplierId: userId` compared two different id spaces and
    // always matched nothing (a seller listing their quoted RFQs via this
    // route saw an empty list). Sellers without a profile get an honest
    // empty result, not a silent wrong one.
    let supplierFilterId: string | null = null
    if (role === 'supplier') {
      const profile = await db.supplierProfiles.findUnique({
        where: { userId },
        select: { id: true },
      })
      supplierFilterId = profile?.id ?? null
    }
    const where: Record<string, unknown> =
      role === 'supplier'
        ? supplierFilterId
          ? { quotes: { some: { supplierId: supplierFilterId } } }
          : { id: '__no_supplier_profile__' } // honest empty set
        : { buyerId: userId }
    if (status) Object.assign(where, { status })

    const include = {
      items: true,
      quotes: role === 'supplier' ? { where: { supplierId: supplierFilterId ?? '__none__' } }
        : { take: 5, orderBy: { createdAt: 'desc' } },
      _count: { select: { quotes: true } },
    } satisfies Prisma.rfqRequestsInclude
    const orderBy = [{ createdAt: 'desc' }, { id: 'desc' }] satisfies Prisma.rfqRequestsOrderByWithRelationInput[]
    const result = role === 'buyer'
      ? await db.$transaction(async tx => {
        const match = await buyerRfqHistoryPage(tx, { buyerId: userId, search: (searchParams.get('q') ?? '').trim(), status },
          { page, limit, cursor: searchParams.get('cursor') })
        if (!match) return null
        const rfqs = await tx.rfqRequests.findMany({ where: { id: { in: match.ids }, buyerId: userId }, include, orderBy })
        return { rfqs, total: match.total, page: match.page, hasMore: match.hasMore, nextCursor: match.nextCursor }
      }, { maxWait: 5000, timeout: 10000 })
      : await (async () => {
        const [rfqs, total] = await Promise.all([
          db.rfqRequests.findMany({ where, orderBy, skip, take: limit, include }), db.rfqRequests.count({ where }),
        ])
        return { rfqs, total, page, hasMore: skip + rfqs.length < total, nextCursor: null }
      })()
    if (!result) return NextResponse.json({ error: 'This history position no longer matches. Restart from the first page.' }, { status: 400 })
    const { rfqs, total } = result

    const fulfillment = await rfqFulfillmentLinks(role === 'buyer' ? rfqs.filter(r => r.buyerId === userId) : [])
    const data = rfqs.map(r => ({
      id: r.id,
      buyerId: r.buyerId,
      title: r.title,
      description: r.description,
      categorySlug: r.categorySlug,
      quantity: r.quantity,
      unit: r.unit,
      targetPrice: r.targetPrice,
      deliveryCity: r.deliveryCity,
      deadline: r.deadline,
      status: r.status,
      submissionWindow:rfqSubmissionWindow(r.status,r.deadline),
      // Task 55-b (additive): product link + conversion state so the buyer UI
      // can show the 'Order placed' chip and gate 'Convert to order'.
      productId: r.productId,
      requestedVariantId: r.requestedVariantId,
      requestedSku: parseRequestedSku(r.requestedSkuSnapshot),
      convertedOrderId: r.convertedOrderId,
      convertedOrderNumber: r.convertedOrderNumber,
      convertedFulfillment: fulfillment.get(r.id) ?? null,
      requestMode:r.requestMode,items:r.items.map(basketItemView),
      quotes: r.quotes.map(q => ({ ...q, offer:parseRfqOffer(q.offerSnapshot),lines:parseBasketOffer(q.offerSnapshot,q.offerMode) })),
      quoteCount: r._count.quotes,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }))

    return NextResponse.json({
      success: true,
      data,
      pagination: { page: result.page, limit, total, totalPages: Math.ceil(total / limit), ...(role === 'buyer' ? { hasMore: result.hasMore, nextCursor: result.nextCursor } : {}) },
    })
  } catch (error) {
    console.error('RFQ GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

/**
 * POST /api/rfq — create a new RFQ request
 * Body: { title, description, categorySlug?, productId?, quantity?, unit?, targetPrice?, deliveryCity?, deadline?, items? }
 * buyerId is taken from auth token.
 *
 * Task 55-b (ADDITIVE): optional productId links the RFQ to a marketplace
 * product. It must reference an ACTIVE + APPROVED product (the same live
 * visibility rule the public catalog and the order path use) — anything else
 * is a 400 with a truthful message, because a linked-but-dead product would
 * make the eventual quote→order conversion impossible. When absent, the RFQ
 * behaves exactly as before (freeform request; such RFQs are honestly NOT
 * convertible to orders later — there is no SKU to buy).
 */
const productIdSchema = z.string().min(1).optional().nullable()
export async function POST(request: NextRequest) {
  let filing:RfqFilingIntent|null=null
  let release:(()=>void)|undefined
  try {
    const auth = await authenticateRequest(request)
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    }
    const rl = checkRateLimit(request, 'rfq-create', 10, 60000)
    if (!rl.ok) return rateLimitResponse(rl)

    const buyerId = auth.user.id

    const raw=await request.text()
    let submitted:ReturnType<typeof parsePurchaseInputJson>
    try{submitted=parsePurchaseInputJson(raw)}catch{return NextResponse.json({error:'Enter a valid RFQ request.'},{status:400})}
    const incoming=submitted.body
    if(!incoming||typeof incoming!=='object'||Array.isArray(incoming))return NextResponse.json({error:'Enter a valid RFQ request.'},{status:400})
    const {recoverOnly,...body}=incoming
    if(recoverOnly!==undefined&&typeof recoverOnly!=='boolean')return NextResponse.json({error:'Use a boolean recovery mode.'},{status:400})
    const key=request.headers.get('Idempotency-Key')
    if(key!==null&&!validRfqFilingKey(key))return NextResponse.json({error:'Use a valid sourcing request retry key.'},{status:400})
    if(recoverOnly&&!key)return NextResponse.json({error:'Use the original RFQ filing key to recover this request.'},{status:400})
    if(key){
      filing={buyerId,key,fingerprint:rfqFilingFingerprint(raw,body)}
      release=await acquireCheckoutKey('rfq-filing:'+buyerId,key)
      const earlier=await previousRfqFiling(filing);if(earlier)return earlier
      if(recoverOnly)return NextResponse.json({error:'No earlier RFQ filing was recorded. Review current terms before filing again.',code:'rfq_filing_not_found'},{status:409})
    }
    if(body && Object.hasOwn(body,'sourcingLines')){
      const parsed=sourcingRequestSchema.safeParse(body)
      if(!parsed.success)return NextResponse.json({error:parsed.error.issues[0]?.message||'Invalid sourcing basket'},{status:400})
      if(parsed.data.sourcingLines.some((line,index)=>
        !exactRfqGridToken(submitted.rfqSourcingQuantities[index]??line.quantity,line.quantity) ||
        (line.bundleSize!=null&&!exactRfqGridToken(submitted.rfqSourcingBundleSizes[index]??line.bundleSize,line.bundleSize))))
        return NextResponse.json({error:'Enter exact positive requesting quantities and bundle sizes with at most two decimal places.'},{status:400})
      // The parent and all its items are one atomic Prisma nested write; no
      // interactive transaction needs to time out around that single operation.
      const rfq=await createSourcingBasket(db,buyerId,parsed.data,newRfqFilingRecord(filing))
      return NextResponse.json({success:true,data:{...rfq,items:rfq.items.map(basketItemView)},...(filing?{filingReceipt:rfqFilingProof(rfq),replayed:false}:{})},{status:201})
    }
    if (body && Object.hasOwn(body,'basketLines')) {
      const parsed=basketRequestSchema.safeParse(body)
      if(!parsed.success)return NextResponse.json({error:parsed.error.issues[0]?.message||'Invalid basket request'},{status:400})
      if(parsed.data.basketLines.some((line,index)=>!exactRfqGridToken(submitted.rfqBasketQuantities[index]??line.quantity,line.quantity)))
        return NextResponse.json({error:'Enter exact positive basket quantities with at most two decimal places.'},{status:400})
      const rfq=await checkoutTransaction(Boolean(filing),tx=>createBasket(tx,buyerId,parsed.data,newRfqFilingRecord(filing),submitted.rfqBasketReviewedPackSizes))
      return NextResponse.json({success:true,data:{...rfq,items:rfq.items.map(basketItemView)},...(filing?{filingReceipt:rfqFilingProof(rfq),replayed:false}:{})},{status:201})
    }
    const { title, description, categorySlug, quantity, unit, targetPrice, deliveryCity, deadline, items } = body

    if (!title || !description) {
      return NextResponse.json({ error: 'title and description are required' }, { status: 400 })
    }

    // Optional product link (Task 55-b) — Zod type check, then a REAL
    // active+approved existence check. Truthful 400s; nothing else changes.
    const parsedProductId = productIdSchema.safeParse(body.productId)
    if (!parsedProductId.success) {
      return NextResponse.json({ error: 'productId must be a non-empty string' }, { status: 400 })
    }
    const parsedVariantId = productIdSchema.safeParse(body.variantId)
    if (!parsedVariantId.success || (parsedVariantId.data && !parsedProductId.data)) return NextResponse.json({error:'Choose a valid variant of the linked product'},{status:400})
    const reviewed=parseRfqReview(body.expectedItem,submitted.reviewedItemBundleSize)
    if(reviewed&&!parsedProductId.data)return NextResponse.json({error:'Choose a linked product before supplying reviewed catalog terms.'},{status:400})
    let safeProductId: string | null = null
    let requestedVariantId: string | null = null
    let requestedSkuSnapshot: string | null = null
    if (parsedProductId.data&&!reviewed) {
      const linked = await db.products.findUnique({ where: { id: parsedProductId.data } })
      if (!linked) {
        return NextResponse.json({ error: 'The linked product does not exist' }, { status: 400 })
      }
      if (!linked.isActive || !linked.isApproved) {
        return NextResponse.json(
          { error: 'The linked product is not an active, approved marketplace product' },
          { status: 400 }
        )
      }
      const variant = parsedVariantId.data ? await db.productVariants.findFirst({where:{id:parsedVariantId.data,productId:linked.id}}) : null
      if (parsedVariantId.data && !variant) return NextResponse.json({error:'The variant does not belong to the linked product'},{status:400})
      const snapshot = rfqSku(linked,variant)
      if (!snapshot) return NextResponse.json({error:'The linked product has no valid purchase unit'},{status:400})
      // Old clients may still create product-level sourcing inquiries without
      // a variant; only an explicit SKU offer may make those orderable later.
      if (variant && unit!==snapshot.unit) return NextResponse.json({error:'Use the linked variant’s actual purchase unit'},{status:400})
      safeProductId = linked.id
      requestedVariantId = variant?.id ?? null
      requestedSkuSnapshot = JSON.stringify(snapshot)
    }

    // Do not normalize a missing/invalid line quantity into an invented unit.
    // New single-line requests may derive the request total from that one
    // explicitly supplied line; mixed requests remain inquiry-only.
    const normalizeQty=exactRfqPurchaseQuantity
    if(quantity!=null && normalizeQty(submitted.quantity??quantity)===null)return NextResponse.json({error:'Enter a positive request quantity exactly representable to two decimal places.'},{status:400})
    if(!explicitRfqDeadlineCalendarValid(deadline))return NextResponse.json({error:'Enter a valid quoting deadline.'},{status:400})
    const due=deadline?new Date(deadline):null
    if(due&&!Number.isFinite(due.getTime()))return NextResponse.json({error:'Enter a valid quoting deadline.'},{status:400})
    if(items!=null&&!Array.isArray(items))return NextResponse.json({error:'RFQ items must be an array'},{status:400})
    const allowedUnit=(u:unknown)=>typeof u==='string'&&u.length<=100&&!!u.trim()
    if(unit!=null&&!allowedUnit(unit))return NextResponse.json({error:'Choose a supported purchase unit'},{status:400})
    if(Array.isArray(items)&&items.some((i,index)=>!i||typeof i.productName!=='string'||!i.productName.trim()||normalizeQty(submitted.itemQuantities[index]??i.quantity)===null||(i.unit!=null&&!allowedUnit(i.unit))))return NextResponse.json({error:'Each RFQ line needs a real product description, positive quantity and supported unit'},{status:400})
    // The original buyer-facing form promises positive BDT hundredths per
    // requested purchasing unit. These are nonbinding targets, not quotes.
    const safeTarget=targetPrice==null?null:exactPurchaseQuantity(submitted.alertTargetPrice??targetPrice)
    if(targetPrice!=null&&safeTarget===null)return NextResponse.json({error:'Enter a positive target price in exact BDT hundredths.'},{status:400})
    const targets=Array.isArray(items)?items.map((item,index)=>item.targetPrice==null?null:exactPurchaseQuantity(submitted.rfqItemTargetPrices[index]??item.targetPrice)):[]
    if(Array.isArray(items)&&items.some((item,index)=>item.targetPrice!=null&&targets[index]===null))
      return NextResponse.json({error:'Enter each optional item target in positive, exact BDT hundredths.'},{status:400})
    const safeItems=Array.isArray(items)?items.map((item:{productName:string;specifications?:string;quantity:number;unit?:string;targetPrice?:number},index:number)=>({...item,targetPrice:targets[index],quantity:normalizeQty(submitted.itemQuantities[index]??item.quantity)!,unit:item.unit||unit||'pcs'})):undefined
    const safeQuantity=normalizeQty(submitted.quantity??quantity)??(safeItems?.length===1?safeItems[0].quantity:null)
    const safeUnit=unit||(safeItems?.length===1?safeItems[0].unit:'pcs')

    const insert=(client:Prisma.TransactionClient,linked:{productId:string|null;requestedVariantId:string|null;requestedSkuSnapshot:string|null})=>client.rfqRequests.create({
      data: {
        buyerId,
        ...newRfqFilingRecord(filing),
        title,
        description,
        categorySlug: categorySlug || null,
        ...linked,
        quantity: safeQuantity,
        unit: safeUnit,
        targetPrice: safeTarget,
        deliveryCity: deliveryCity || null,
        deadline: due,
        items: safeItems
          ? { create: safeItems.map((item: { productName: string; specifications?: string; quantity: number; unit?: string; targetPrice?: number|null }) => ({
              productName: item.productName,
              specifications: item.specifications || null,
              quantity: item.quantity,
              unit: item.unit || 'pcs',
              targetPrice: item.targetPrice || null,
            })) }
          : undefined,
      },
      include: { items: true },
    })

    // Compare the reviewed live SKU inside the same transaction that writes
    // the request, immutable snapshot and optional filing receipt.
    const rfq=reviewed&&parsedProductId.data?await checkoutTransaction(Boolean(filing),async tx=>{
      const sku=await reviewedLinkedRfqSku(tx,parsedProductId.data!,parsedVariantId.data??null,safeUnit,reviewed)
      return insert(tx,{productId:sku.productId,requestedVariantId:sku.variantId,requestedSkuSnapshot:JSON.stringify(sku)})
    }):await insert(db,{productId:safeProductId,requestedVariantId,requestedSkuSnapshot})
    return NextResponse.json({ success:true,data:rfq,...(filing?{filingReceipt:rfqFilingProof(rfq),replayed:false}:{}) }, { status:201 })
  } catch (error) {
    if(filing&&(isCheckoutBusy(error)||(error&&typeof error==='object'&&'code'in error&&error.code==='P2002'))){
      const earlier=await previousRfqFiling(filing);if(earlier)return earlier
    }
    const known=rfqErrorResponse(error);if(known)return known
    console.error('RFQ POST error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  } finally {release?.()}
}
