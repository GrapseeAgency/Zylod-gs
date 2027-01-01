import {orderedSpecs} from '@/lib/structured-listing-specifications'
import { listingVideoCountAllowed, PRODUCT_VIDEO_LIMIT_MESSAGE } from '@/lib/product-media-contract'
import {listingReview,ListingReviewIssue,requireOwnReviewedMedia} from '@/lib/approved-listing-review'
import { roundQty } from '@/lib/product-contract'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { productPayloadSchema, legacyProductPayloadSchema, slugifyProductName } from '@/lib/product-contract'
import { readCatalogInputJson, catalogIssueMap } from '@/lib/catalog-precision'
import crypto from 'crypto'
import type { Prisma, sellerProductCreateReceipts } from '@prisma/client'
import { acquireSellerUpload } from '@/lib/seller-upload-intent'

/**
 * GET  /api/supplier/products — list the SESSION supplier's own products.
 *      Admins may pass ?all=true to list every product on the marketplace.
 * POST /api/supplier/products — create a product (canonical contract, Zod-validated).
 * Optional explicit Idempotency-Key records one creation with its exact listing
 * and child identities; a different intentional creation is still possible.
 *
 * Auth-first (401 for anonymous / non-supplier callers), rate-limited, Zod-validated.
 * The old POST auto-fabricated a dummy-KYC supplierProfile ('Wholesale Supplier',
 * NID 0000000000) — that is GONE: a session user without a real supplierProfiles
 * row gets an honest 403 and NO rows are ever invented (de-fake mandate).
 *
 * New products are created with isApproved=false (schema default) so they land
 * in the admin moderation queue — creation never self-approves.
 */

const WRITE_LIMIT = { limit: 30, windowMs: 5 * 60_000 }
const LIST_LIMIT = { limit: 60, windowMs: 60_000 }

/** Resolve the session user's REAL supplierProfiles row (userId is @unique). */
function resolveSupplierProfile(userId: string) {
  return db.supplierProfiles.findUnique({ where: { userId } })
}

/** Generate a collision-safe slug: products.slug is indexed but not unique in the schema. */
async function buildUniqueSlug(name: string, reader:Pick<Prisma.TransactionClient,'products'>=db): Promise<string> {
  const base = slugifyProductName(name)
  for (let attempt = 0; attempt < 5; attempt++) {
    const candidate = `${base}-${crypto.randomBytes(4).toString('hex')}`
    const existing = await reader.products.findFirst({ where: { slug: candidate }, select: { id: true } })
    if (!existing) return candidate
  }
  // Practically unreachable (random 32-bit suffix) — honest fallback still unique enough.
  return `${base}-${crypto.randomBytes(8).toString('hex')}`
}

export async function GET(request: NextRequest) {
  const auth = await requireUserType(request, ['supplier', 'admin'])
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json(
      { error: auth.error || 'Authentication required' },
      { status: 401 }
    )
  }

  const rl = checkRateLimit(request, 'supplier-products-list', LIST_LIMIT.limit, LIST_LIMIT.windowMs)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const { searchParams } = new URL(request.url)
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1)
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') || '20', 10) || 20))
    const status = searchParams.get('status')
    const search = searchParams.get('search')?.trim()
    const categoryId = searchParams.get('categoryId')?.trim()
    const all = searchParams.get('all') === 'true' && auth.user.userType === 'admin'

    const where: {
      supplierId?: string
      isActive?: boolean
      isApproved?: boolean
      stockQuantity?: Record<string, number>
      name?: Record<string, string>
      categoryId?: string
    } = {}

    if (all) {
      // Admin bulk view — every supplier's products.
    } else {
      const profile = await resolveSupplierProfile(auth.user.id)
      if (!profile) {
        // Honest empty result: without a supplier profile this user owns zero products.
        return NextResponse.json({
          success: true,
          data: { items: [], total: 0, page, limit, totalPages: 0 },
        })
      }
      where.supplierId = profile.id
    }

    // Real moderation/listing states derived from isApproved + isActive only.
    if (status === 'active') where.isActive = true
    else if (status === 'inactive') where.isActive = false
    else if (status === 'pending') {
      where.isApproved = false
      where.isActive = true
    } else if (status === 'approved') {
      where.isApproved = true
      where.isActive = true
    } else if (status === 'out_of_stock') where.stockQuantity = { lte: 0 }

    if (search) where.name = { contains: search }
    if (categoryId) where.categoryId = categoryId

    const [items, total] = await Promise.all([
      db.products.findMany({
        where,
        include: {
          specifications:orderedSpecs,
          category: { select: { id: true, name: true, slug: true } },
          priceTiers: { orderBy: { minQty: 'asc' } },
          images: { orderBy: { sortOrder: 'asc' } },
          videos: { orderBy: { sortOrder: 'asc' } },
          variants: { orderBy: { variantName: 'asc' } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      db.products.count({ where }),
    ])

    return NextResponse.json({
      success: true,
      data: {
        items,
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    })
  } catch (error) {
    console.error('Supplier products GET error:', error)
    return NextResponse.json({ error: 'Failed to load products' }, { status: 500 })
  }
}

type CreateAttempt = {supplierId:string;key:string;legacyHash:string;strictHash:string|null}
const strictPrefix='catalog-v1:'
class CatalogCreateConflict extends Error {}
function changedIntent(){return NextResponse.json({error:'This listing creation intent belongs to a different product request. Recover the recorded listing before starting another.',code:'PRODUCT_CREATE_INTENT_CONFLICT'},{status:409})}
function replayCreation(row:sellerProductCreateReceipts,attempt:CreateAttempt){
  // Historical receipts retain their prior normalized fingerprint; only a
  // prior receipt can use it. Fresh writes use exact validated terms.
  const hash=row.requestHash.startsWith(strictPrefix)?attempt.strictHash:attempt.legacyHash
  if(!hash||row.requestHash!==hash)return changedIntent()
  const recorded=JSON.parse(row.responseJson)
  return NextResponse.json({...recorded,replayed:true,message:'Recovered the recorded listing creation. Open your listings for its current product and moderation state.'})
}
async function recoverCreation(attempt:CreateAttempt){
  const row=await db.sellerProductCreateReceipts.findUnique({where:{supplierId_requestKey:{supplierId:attempt.supplierId,requestKey:attempt.key}}})
  return row?replayCreation(row,attempt):null
}

export async function POST(request: NextRequest) {
  const auth = await requireUserType(request, ['supplier', 'admin'])
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json(
      { error: auth.error || 'Authentication required' },
      { status: 401 }
    )
  }

  const reviewed=request.nextUrl.pathname.replace(/\/$/,'').endsWith('/products/file'),revision=request.headers.get('X-Listing-Review'),key=request.headers.get('Idempotency-Key'),actorId=auth.user.id
  if(reviewed&&auth.user.userType!=='supplier')return NextResponse.json({code:'SUPPLIER_ROLE_REQUIRED'},{status:403})
  if(reviewed&&(!key||!revision||!/^[0-9a-f]{64}$/.test(revision)))return NextResponse.json({code:'REVIEW_REQUIRED'},{status:428})
  if(key!==null&&!/^[A-Za-z0-9_-]{16,100}$/.test(key))return NextResponse.json({error:'Invalid listing creation intent key'},{status:400})
  // Receipt reads get a separate bounded budget. A new keyed or legacy
  // creation still counts against the existing seller-product write limit.
  const rl=checkRateLimit(request,key?'supplier-products-create-recovery':'supplier-products-write',key?60:WRITE_LIMIT.limit,key?60_000:WRITE_LIMIT.windowMs)
  if(!rl.ok)return rateLimitResponse(rl)
  let attempt:CreateAttempt|null=null
  let release=()=>{}

  try {
    const {body,issues:rawIssues}=await readCatalogInputJson(request)
    const legacy=legacyProductPayloadSchema.safeParse(body)
    if(!legacy.success){
      const flattened=legacy.error.flatten()
      return NextResponse.json({error:flattened.formErrors[0]??Object.values(flattened.fieldErrors)[0]?.[0]??'Invalid product payload',issues:flattened.fieldErrors},{status:400})
    }
    const parsed=productPayloadSchema.safeParse(body)
    const payload=parsed.success&&rawIssues.length===0?parsed.data:null
    const exactError=()=>{
      if(rawIssues.length)return NextResponse.json({error:rawIssues[0].message,issues:catalogIssueMap(rawIssues),code:'PRODUCT_TERMS_PRECISION'},{status:400})
      if(!parsed.success){const flattened=parsed.error.flatten();return NextResponse.json({error:flattened.formErrors[0]??Object.values(flattened.fieldErrors)[0]?.[0]??'Invalid exact product terms',issues:flattened.fieldErrors,code:'PRODUCT_TERMS_PRECISION'},{status:400})}
      return NextResponse.json({error:'Invalid exact product terms',code:'PRODUCT_TERMS_PRECISION'},{status:400})
    }
    if(!key&&!payload)return exactError()

    // REAL supplier resolution — never fabricate a profile (de-fake mandate).
    const profile = await resolveSupplierProfile(auth.user.id)
    if (!profile) {
      return NextResponse.json(
        { error: 'Complete seller registration before creating products' },
        { status: 403 }
      )
    }

    if(key){
      attempt={supplierId:profile.id,key,legacyHash:crypto.createHash('sha256').update(JSON.stringify(legacy.data)).digest('hex'),strictHash:payload?strictPrefix+crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex'):null}
      release=await acquireSellerUpload('listing:'+profile.id,key)
      const previous=await recoverCreation(attempt)
      if(previous)return previous
      if(!payload)return exactError()
      const newLimit=checkRateLimit(request,'supplier-products-write',WRITE_LIMIT.limit,WRITE_LIMIT.windowMs)
      if(!newLimit.ok)return rateLimitResponse(newLimit)
    }

    if(!payload)return exactError()
    // Receipt recovery above retains the exact original response, including older catalog data.
    if(!reviewed&&payload.specifications!==undefined)throw new ListingReviewIssue(428,'REVIEW_STRUCTURED_SPECIFICATIONS')
    if (!listingVideoCountAllowed(payload.videos)) {
      return NextResponse.json({error:PRODUCT_VIDEO_LIMIT_MESSAGE,issues:{videos:[PRODUCT_VIDEO_LIMIT_MESSAGE]},code:'PRODUCT_VIDEO_LIMIT'}, {status:400})
    }
    const thumbnailUrl =
      payload.thumbnailUrl?.trim() || (payload.images.length > 0 ? payload.images[0].imageUrl : null)

    const currentAttempt=attempt
    const created=await db.$transaction(async tx=>{
      if(currentAttempt){
        const prior=await tx.sellerProductCreateReceipts.findUnique({where:{supplierId_requestKey:{supplierId:profile.id,requestKey:currentAttempt.key}}})
        if(prior)return {replayed:true as const,prior}
      }
      if(!reviewed)await requireOwnReviewedMedia(tx,actorId,profile.id,payload)
      if(reviewed){const latest=await listingReview(tx,actorId,payload);if(revision!==latest.reviewRevision||latest.supplier.id!==profile.id)throw new ListingReviewIssue(409,'LISTING_REVIEW_CHANGED')}
      const currentSupplier=await tx.supplierProfiles.findUnique({where:{userId:actorId},select:{id:true}})
      if(!currentSupplier||currentSupplier.id!==profile.id)throw new CatalogCreateConflict('Your seller profile changed. Reload your supplier account before creating a listing.')
      const category=await tx.categories.findUnique({where:{id:payload.categoryId},select:{id:true}})
      if(!category)throw new CatalogCreateConflict('Selected category does not exist')
      const slug=await buildUniqueSlug(payload.name,tx)
      const product = await tx.products.create({
        data: {
          supplierId: profile.id,
          categoryId: payload.categoryId,
          name: payload.name,
          slug,
          description: payload.description,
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
          stockQuantity: payload.variants?.length ? roundQty(payload.variants.reduce((sum,v)=>sum+roundQty(v.stockQuantity),0)) : roundQty(payload.stockQuantity),
          // Task 57-b: seller-tuned PDP low-stock threshold (null = platform default 5).
          stockAlertThreshold: payload.stockAlertThreshold ?? null,
          isApproved: false, // moderation queue decides visibility — creation never self-approves
          isActive: true,
          isCustomizable: payload.isCustomizable ?? false,
          thumbnailUrl,
          specifications:payload.specifications?.length?{create:payload.specifications.map((s,sortOrder)=>({specName:s.specName,specValue:s.specValue,sortOrder}))}:undefined,
          priceTiers:
            payload.priceTiers.length > 0
              ? {
                  create: payload.priceTiers.map((t) => ({
                    minQty: t.minQty,
                    maxQty: t.maxQty ?? null,
                    pricePerUnit: t.pricePerUnit,
                  })),
                }
              : undefined,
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
          variants:
            payload.variants && payload.variants.length > 0
              ? {
                  create: payload.variants.map((v) => ({
                    variantName: v.variantName,
                    variantValue: v.variantValue,
                    sku: v.sku || null,
                    stockQuantity: roundQty(v.stockQuantity),
                    priceOverride: v.priceOverride ?? null,
                  })),
                }
              : undefined,
        },
        include: {
          specifications:orderedSpecs,
          category: { select: { id: true, name: true, slug: true } },
          priceTiers: { orderBy: { minQty: 'asc' } },
          images: { orderBy: { sortOrder: 'asc' } },
          videos: { orderBy: { sortOrder: 'asc' } },
          variants: { orderBy: { variantName: 'asc' } },
        },
      })

      await tx.auditLogs.create({
        data: {
          actorId,
          action: 'product_created',
          entityType: 'products',
          entityId: product.id,
          metadata: JSON.stringify({
            supplierId: profile.id,
            name: product.name,
            basePrice: product.basePrice,
            currency: product.currency,
            stockQuantity: product.stockQuantity,
            unit: product.unit,
            bundleSize: product.bundleSize,
            tierCount: payload.priceTiers.length,
            imageCount: payload.images.length,
            variantCount: payload.variants?.length ?? 0,
            isApproved: false,
          }),
        },
      })

      const response={success:true,data:product,replayed:false,message:'Product created — it is pending admin review before buyers can see it'}
      if(currentAttempt)await tx.sellerProductCreateReceipts.create({data:{supplierId:profile.id,actorId,requestKey:currentAttempt.key,requestHash:currentAttempt.strictHash!,productId:product.id,responseJson:JSON.stringify(response)}})
      return {replayed:false as const,response}
    },{maxWait:8_000,timeout:30_000})
    if(created.replayed)return replayCreation(created.prior,currentAttempt!)
    return NextResponse.json(created.response,{status:201})
  } catch (error) {
    if(attempt){try{const previous=await recoverCreation(attempt);if(previous)return previous}catch{}}
    if(error instanceof ListingReviewIssue)return NextResponse.json({code:error.code,error:error.message},{status:error.status})
    if(error instanceof CatalogCreateConflict)return NextResponse.json({error:error.message},{status:400})
    if(attempt){
      console.warn('Listing creation outcome not confirmed; retry explicit intent')
      return NextResponse.json({error:'Listing creation outcome is not confirmed. Recover the original creation before starting another listing.',code:'PRODUCT_CREATE_OUTCOME_UNKNOWN'},{status:503})
    }
    console.error('Supplier products POST error:', error)
    return NextResponse.json({ error: 'Failed to create product' }, { status: 500 })
  } finally {release()}
}
