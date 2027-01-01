import {applySpecs,orderedSpecs,specPlan} from '@/lib/structured-listing-specifications'
import {ListingReviewIssue,requireOwnReviewedMedia} from '@/lib/approved-listing-review'
import {editOriginal,editReceiptId,editedBasis,validEditKey} from '@/lib/reviewed-seller-edit'
import {applyTierEdit,planTierEdit,tierIds} from '@/lib/listing-tier-edit'
import { listingVideoCountAllowed, PRODUCT_VIDEO_LIMIT_MESSAGE } from '@/lib/product-media-contract'
import { applySellerVariantEdit, planSellerProductEdit, SellerProductEditError } from '@/lib/seller-product-edit'
import { InventoryGridError } from '@/lib/inventory-quantity-grid'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { Prisma } from '@prisma/client'
import { requireUserType } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { productPayloadSchema } from '@/lib/product-contract'
import { readCatalogInputJson, catalogIssueMap } from '@/lib/catalog-precision'
import { broadcastToRoom } from '@/lib/realtime-broadcast'
import { notifyBackInStock, notifyVariantBackInStock } from '@/lib/stock-alerts'
import { notifyPriceDrop } from '@/lib/price-alerts'
import { invalidateCacheKeys } from '@/lib/api-cache'
import { z } from 'zod'

/**
 * GET    /api/supplier/products/[id] — owner-or-admin product detail (401 unauth,
 *        404 for strangers so unapproved products never leak existence).
 * PATCH  /api/supplier/products/[id] — full canonical-contract replace with
 *        stable existing variant identities and revision checks inside ONE transaction, plus an
 *        optional isActive-only quick toggle (schema-backed products.isActive).
 * DELETE /api/supplier/products/[id] — SOFT delete (isActive:false). Hard delete
 *        is forbidden: orderItems/cartItems/reviews reference products and
 *        order history must survive listing removal.
 *
 * All three are auth-first (401), rate-limited, and audit-logged on mutation.
 */

const WRITE_LIMIT = { limit: 30, windowMs: 5 * 60_000 }

const productInclude = {
  specifications:orderedSpecs,
  category: { select: { id: true, name: true, slug: true } },
  priceTiers: { orderBy: { minQty: 'asc' as const } },
  images: { orderBy: { sortOrder: 'asc' as const } },
  videos: { orderBy: { sortOrder: 'asc' as const } },
  variants: { orderBy: { variantName: 'asc' as const } },
} satisfies Prisma.productsInclude

/** Load the product; 404 when missing OR when the requester is not the owner/admin. */
async function loadOwnedProduct(id: string, userId: string, isAdmin: boolean) {
  const product = await db.products.findUnique({ where: { id }, include: productInclude })
  if (!product) return { product: null as null | typeof product, notFound: true }
  if (!isAdmin) {
    const profile = await db.supplierProfiles.findUnique({ where: { userId }, select: { id: true } })
    if (!profile || product.supplierId !== profile.id) {
      // Same 404 as a missing product — no existence leak for foreign products.
      return { product: null as null | typeof product, notFound: true }
    }
  }
  return { product, notFound: false }
}

function summarizeProduct(p: {
  name: string
  basePrice: number
  stockQuantity: number
  isActive: boolean
  isApproved: boolean
  priceTiers: unknown[]
  images: unknown[]
  variants: unknown[]
  videos: unknown[]
}) {
  return {
    name: p.name,
    basePrice: p.basePrice,
    stockQuantity: p.stockQuantity,
    isActive: p.isActive,
    isApproved: p.isApproved,
    tierCount: p.priceTiers.length,
    imageCount: p.images.length,
    variantCount: p.variants.length,
    videoCount: p.videos.length,
  }
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireUserType(request, ['supplier', 'admin'])
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json(
      { error: auth.error || 'Authentication required' },
      { status: 401 }
    )
  }

  try {
    const { id } = await params
    const { product, notFound } = await loadOwnedProduct(id, auth.user.id, auth.user.userType === 'admin')
    if (notFound || !product) {
      return NextResponse.json({ error: 'Product not found' }, { status: 404 })
    }

    return NextResponse.json({ success: true, data: product })
  } catch (error) {
    console.error('Supplier product GET error:', error)
    return NextResponse.json({ error: 'Failed to load product' }, { status: 500 })
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireUserType(request, ['supplier', 'admin'])
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json(
      { error: auth.error || 'Authentication required' },
      { status: 401 }
    )
  }

  const strict=request.nextUrl.pathname.replace(/\/$/,'').endsWith('/reviewed'),key=request.headers.get('Idempotency-Key'),revision=request.headers.get('X-Listing-Review'),owner=auth.user.id
  if(strict&&auth.user.userType!=='supplier')return NextResponse.json({code:'SUPPLIER_ROLE_REQUIRED'},{status:403})
  if(strict&&(!validEditKey(key)||!revision||!/^[0-9a-f]{64}$/.test(revision)))return NextResponse.json({code:'REVIEW_REQUIRED'},{status:428})
  const rl = checkRateLimit(request, 'supplier-products-write', WRITE_LIMIT.limit, WRITE_LIMIT.windowMs)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const { id } = await params
    if(strict&&key&&await editOriginal(owner,id,key))return NextResponse.json({code:'READ_EDIT_ORIGINAL'},{status:409})

    const { product: existing, notFound } = await loadOwnedProduct(id, auth.user.id, auth.user.userType === 'admin')
    if (notFound || !existing) {
      return NextResponse.json({ error: 'Product not found' }, { status: 404 })
    }

    const {body,issues:rawIssues}=await readCatalogInputJson(request)
    if (body === null || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
    }

    // Quick toggle mode: { isActive: boolean } alone — the real Hide/Show control
    // for the listings manager (products.isActive is schema-backed).
    const bodyKeys = Object.keys(body as Record<string, unknown>)
    if (bodyKeys.length === 1 && bodyKeys[0] === 'isActive') {
      const toggleSchema = z.object({ isActive: z.boolean() })
      const parsedToggle = toggleSchema.safeParse(body)
      if (!parsedToggle.success) {
        return NextResponse.json({ error: 'isActive must be a boolean' }, { status: 400 })
      }
      if(strict)return NextResponse.json({code:'FULL_REVIEW_REQUIRED'},{status:428})
      const updated = await db.products.update({
        where: { id },
        data: { isActive: parsedToggle.data.isActive },
        include: productInclude,
      })
      // Task 68: visibility flips change the public lists instantly.
      invalidateCacheKeys('products:list:', 'brands:list:', 'categories:tree')
      await db.auditLogs.create({
        data: {
          actorId: auth.user.id,
          action: 'product_visibility_changed',
          entityType: 'products',
          entityId: id,
          metadata: JSON.stringify({
            before: { isActive: existing.isActive },
            after: { isActive: updated.isActive },
          }),
        },
      })
      return NextResponse.json({ success: true, data: updated, message: 'Listing visibility updated' })
    }

    // Complete edit contract: tiers/media can be replaced, but exact SKU
    // identities and current stock are not disposable child rows.
    if(rawIssues.length)return NextResponse.json({error:rawIssues[0].message,issues:catalogIssueMap(rawIssues),code:'PRODUCT_TERMS_PRECISION'},{status:400})
    const parsed = productPayloadSchema.safeParse(body)
    if (!parsed.success) {
      const flattened = parsed.error.flatten()
      const firstFieldIssue = Object.values(flattened.fieldErrors)[0]?.[0]
      return NextResponse.json(
        {
          error: flattened.formErrors[0] ?? firstFieldIssue ?? 'Invalid product payload',
          issues: flattened.fieldErrors,
        },
        { status: 400 }
      )
    }
    const payload = parsed.data
    if(!strict&&payload.specifications!==undefined)return NextResponse.json({code:'REVIEW_STRUCTURED_SPECIFICATIONS'},{status:428})

    if (payload.categoryId !== existing.categoryId) {
      const category = await db.categories.findUnique({ where: { id: payload.categoryId }, select: { id: true } })
      if (!category) {
        return NextResponse.json({ error: 'Selected category does not exist' }, { status: 400 })
      }
    }

    const thumbnailUrl =
      payload.thumbnailUrl?.trim() || (payload.images.length > 0 ? payload.images[0].imageUrl : null)

    let updated:NonNullable<typeof existing>
    let before=existing
    try {
      const transaction = await db.$transaction(async (tx) => {
        const current=await tx.products.findUnique({where:{id},include:productInclude})
        if(!current||current.supplierId!==existing.supplierId)throw new SellerProductEditError('This listing changed. Reload before saving.','PRODUCT_EDIT_STALE')
        if (!listingVideoCountAllowed(payload.videos,current.videos)) {
          throw new SellerProductEditError(PRODUCT_VIDEO_LIMIT_MESSAGE,'PRODUCT_VIDEO_LIMIT')
        }
        if(!strict)await requireOwnReviewedMedia(tx,owner,current.supplierId,payload)
        if(strict&&key){if(await editOriginal(owner,id,key,tx))throw new ListingReviewIssue(409,'READ_EDIT_ORIGINAL');const review=await editedBasis(tx,owner,current,payload,tierIds(body,payload.priceTiers.length));if(review.reviewRevision!==revision)throw new ListingReviewIssue(409,'EDIT_REVIEW_CHANGED')}
        const plan=await planSellerProductEdit(tx,current,payload)
        const tierPlan=planTierEdit(current.priceTiers,payload.priceTiers,tierIds(body,payload.priceTiers.length),payload.expectedUpdatedAt!==undefined)
        await applySpecs(tx,id,specPlan(current.specifications,payload.specifications))
        await applyTierEdit(tx,id,tierPlan)
        await tx.productImages.deleteMany({where:{productId:id}})
        await tx.productVideos.deleteMany({where:{productId:id}})
        await applySellerVariantEdit(tx,id,plan)

        const updated = await tx.products.update({
          where: { id, inventoryRevision: current.inventoryRevision, updatedAt: current.updatedAt },
          data: {
            name: payload.name,
            description: payload.description,
            categoryId: payload.categoryId,
            brand: payload.brand || null,
            sku: payload.sku || null,
            unit: payload.unit,
            // Task 55-c: bundle semantics (null = plain single units).
            bundleSize: payload.bundleSize ?? null,
            // Task 95: per-unit weight for the checkout quote rail (null = un-quoted).
            weightKg: payload.weightKg ?? null,
            moq: payload.moq,
            maxOrderQty: payload.maxOrderQty ?? null,
            basePrice: payload.basePrice,
            currency: payload.currency,
            ...(plan.revisionChanged?{inventoryRevision:{increment:1}}:{}),
            stockQuantity: plan.total,
            // Task 57-b: seller-tuned PDP low-stock threshold (null = platform default 5).
            stockAlertThreshold: payload.stockAlertThreshold ?? null,
            isCustomizable: payload.isCustomizable ?? false,
            ...(payload.isActive!==undefined?{isActive:payload.isActive}:{}),
            thumbnailUrl,
            images:
              payload.images.length > 0
                ? {
                    create: payload.images.map((img) => ({
                      imageUrl: img.imageUrl,
                      sortOrder: img.sortOrder,
                    })),
                  }
                : undefined,
            videos:
              payload.videos && payload.videos.length > 0
                ? {
                    create: payload.videos.map((video, index) => ({
                      videoUrl: video.url,
                      title: video.title ?? null,
                      // Task 67-c: honor the form index when the form sends one;
                      // fall back to array order for legacy payloads.
                      sortOrder: video.sortOrder ?? index,
                    })),
                  }
                : undefined,
          },
          include: productInclude,
        })
        await tx.auditLogs.create({data:{
          ...(strict&&key?{id:editReceiptId(owner,key)}:{}),actorId:auth.user!.id,action:'product_updated',entityType:'products',entityId:id,
          metadata:JSON.stringify({supplierId:current.supplierId,...(strict?{reviewedOriginal:{ownerId:owner,productId:id,supplierProfileId:current.supplierId,reviewRevision:revision,recordedAt:updated.updatedAt,product:updated,historicalOrdersChanged:false}}:{}),before:summarizeProduct(current),after:summarizeProduct(updated),
            tierIdsBefore:current.priceTiers.map(t=>t.id),tierIdsAfter:updated.priceTiers.map(t=>t.id),variantIdsBefore:current.variants.map(v=>v.id),variantIdsAfter:updated.variants.map(v=>v.id),inventoryRevisionBefore:current.inventoryRevision,inventoryRevisionAfter:updated.inventoryRevision})
        }})
        return {updated,before:current}
      },{maxWait:8_000,timeout:30_000})
      updated=transaction.updated
      before=transaction.before
    } catch (txError) {
      if(txError instanceof ListingReviewIssue)return NextResponse.json({code:txError.code},{status:txError.status})
      if(strict&&key&&await editOriginal(owner,id,key))return NextResponse.json({code:'READ_EDIT_ORIGINAL'},{status:409})
      if(txError instanceof SellerProductEditError)return NextResponse.json({error:txError.message,code:txError.code},{status:409})
      if(txError instanceof InventoryGridError)return NextResponse.json({error:'Enter exact stock quantities with up to two decimal places; reconcile any historical off-grid count before editing.',code:'PRODUCT_INVENTORY_OFF_GRID'},{status:422})
      if(txError instanceof Prisma.PrismaClientKnownRequestError&&['P2003','P2025','P2028','P2034'].includes(txError.code)){
        return NextResponse.json({error:'The listing or its stock changed during this edit. No update was confirmed; reload and review before saving.',code:'PRODUCT_EDIT_STALE'},{status:409})
      }
      throw txError
    }

    // The committed complete edit and its audit record agree. Revalidate
    // cached catalog identities only after the transaction succeeds.
    invalidateCacheKeys('products:list:', 'brands:list:', 'categories:tree')

    // Real-time (Task 56-c): when the full-replace edit actually CHANGED the
    // product-level stock, push the canonical `product:stock` availability
    // event into the public product room from the REAL persisted after-row.
    // Identical before/after stock (or a stock-less isActive toggle) is a
    // no-op — nothing is broadcast. soldCount is not written by this route.
    if (before.stockQuantity !== updated.stockQuantity) {
      void broadcastToRoom(`product:${id}`, 'product:stock', {
        productId: id,
        stockQuantity: updated.stockQuantity,
        unit: updated.unit,
        bundleSize: updated.bundleSize,
        inStock: updated.stockQuantity > 0,
      })
      // Task 61: only a genuine RESTOCK (increase) completes back-in-stock
      // watches. Decreases and no-ops never notify.
      if (updated.stockQuantity > before.stockQuantity) {
        notifyBackInStock(id)
      }
    }

    // An exact existing option can restock without changing aggregate
    // stock (another option may decrease). Preserve its committed identity.
    const previousVariants=new Map(before.variants.map(v=>[v.id,v.stockQuantity]))
    for(const variant of updated.variants){
      const prior=previousVariants.get(variant.id)
      if(prior!==undefined&&variant.stockQuantity>prior)notifyVariantBackInStock(id,variant.id)
    }

    // Task 138: the PRICE mirror of the back-in-stock rail — the only real
    // price-change writer is this full-replace edit (bulk-upload only
    // creates), so THIS is where a watched price actually drops. Only a
    // genuine decrease completes price watches; increases and no-ops never
    // notify. The evaluator re-reads committed state and race-guards the
    // flip, and is fire-and-forget like every post-commit courtesy rail.
    if (updated.basePrice < before.basePrice) {
      notifyPriceDrop(id, before.basePrice, updated.basePrice)
    }

    return NextResponse.json({
      success: true,
      data: updated,
      message: 'Product updated successfully',
    })
  } catch (error) {
    if(error instanceof ListingReviewIssue)return NextResponse.json({code:error.code},{status:error.status})
    console.error('Supplier product PATCH error:', error)
    return NextResponse.json({ error: 'Failed to update product' }, { status: 500 })
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireUserType(request, ['supplier', 'admin'])
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json(
      { error: auth.error || 'Authentication required' },
      { status: 401 }
    )
  }

  const rl = checkRateLimit(request, 'supplier-products-write', WRITE_LIMIT.limit, WRITE_LIMIT.windowMs)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const { id } = await params
    const { product: existing, notFound } = await loadOwnedProduct(id, auth.user.id, auth.user.userType === 'admin')
    if (notFound || !existing) {
      return NextResponse.json({ error: 'Product not found' }, { status: 404 })
    }

    // SOFT delete only — order history, carts and reviews must survive.
    const updated = await db.products.update({
      where: { id },
      data: { isActive: false },
      include: productInclude,
    })

    // Task 68: the listing just left the public storefront — drop cached lists.
    invalidateCacheKeys('products:list:', 'brands:list:', 'categories:tree')

    await db.auditLogs.create({
      data: {
        actorId: auth.user.id,
        action: 'product_deleted',
        entityType: 'products',
        entityId: id,
        metadata: JSON.stringify({
          supplierId: existing.supplierId,
          softDelete: true,
          before: { isActive: existing.isActive, name: existing.name },
          after: { isActive: updated.isActive },
        }),
      },
    })

    return NextResponse.json({
      success: true,
      data: { id: updated.id, isActive: updated.isActive },
      message: 'Listing removed from the storefront (soft delete — order history preserved)',
    })
  } catch (error) {
    console.error('Supplier product DELETE error:', error)
    return NextResponse.json({ error: 'Failed to remove product' }, { status: 500 })
  }
}
