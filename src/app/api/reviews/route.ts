import { NextRequest, NextResponse } from 'next/server'
import {Prisma} from '@prisma/client'
import {existingRootReceipt,respondRoot,rootHash,rootReceipt,RootFilingChanged,validRootKey} from '@/lib/root-review-filing'
import { db } from '@/lib/db'
import { authenticateRequest, requireUserType } from '@/lib/auth'
import { mayReadProductReviews, reviewPublicationHeaders } from '@/lib/product-review-publication'
import { storedReviewMediaReferences } from '@/lib/review-media-references'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { checkoutTransaction, isCheckoutBusy } from '@/lib/checkout-write'
import { buyerHasDeliveredProduct, requireNewRootReview, refreshRootReviewRating, RootReviewAlreadyExists } from '@/lib/review-purchase-evidence'

/**
 * REAL reviews API — every review is persisted in the `reviews` table.
 * - POST requires buyer auth, a real productId, rating 1–5.
 * - verifiedPurchase is computed from the buyer's real DELIVERED order lines.
 * - Product ratingAvg/reviewCount are recomputed from actual rows.
 * - Failures return the real error; success is never simulated.
 */
export async function GET(request: NextRequest) {
  try {
    const productId = request.nextUrl.searchParams.get('productId')
    if (!productId) {
      return NextResponse.json({ error: 'productId query parameter is required' }, { status: 400 })
    }

    if(request.nextUrl.searchParams.get('view')==='mine'){
      const auth=await requireUserType(request,['buyer'])
      if(!auth.authenticated||!auth.user)return NextResponse.json({error:'Buyer sign-in required.'},{status:401})
      const rows=await db.reviews.findMany({where:{buyerId:auth.user.id,productId,replyToId:null},
        orderBy:[{createdAt:'asc'},{id:'asc'}],take:2,select:{id:true,productId:true,rating:true,comment:true,images:true,verifiedPurchase:true,createdAt:true}})
      if(rows.length>1)return NextResponse.json({error:'Your historical root review is ambiguous.',code:'ambiguous_root'},{status:409,headers:{'Cache-Control':'no-store'}})
      const r=rows[0]
      return NextResponse.json({success:true,data:r?{...r,images:storedReviewMediaReferences(r.images),createdAt:r.createdAt.toISOString()}:null},{headers:{'Cache-Control':'no-store'}})
    }

    const auth = await authenticateRequest(request)
    const reviews = await db.$transaction(async tx => {
      if (!await mayReadProductReviews(tx, productId, auth.authenticated ? auth.user : null)) return null
      return tx.reviews.findMany({
      where: { productId, replyToId: null },
      include: {
        buyer: { select: { buyerProfile: { select: { fullName: true, businessName: true } } } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
      })
    })
    if (!reviews) return NextResponse.json({ error: 'Product not found' }, {status:404,headers:reviewPublicationHeaders})

    return NextResponse.json({
      success: true,
      data: reviews.map((r) => ({
        id: r.id,
        productId: r.productId,
        rating: r.rating,
        comment: r.comment,
        images: storedReviewMediaReferences(r.images),
        verifiedPurchase: r.verifiedPurchase,
        createdAt: r.createdAt.toISOString(),
        buyerName: r.buyer?.buyerProfile?.businessName || r.buyer?.buyerProfile?.fullName || 'Buyer',
      })),
    }, {headers:reviewPublicationHeaders})
  } catch (error) {
    console.error('Reviews GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireUserType(request, ['buyer'])
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: auth.error || 'You must be signed in as a buyer to write a review' }, { status: 401 })
    }

    const buyerId = auth.user.id

    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
    }

    const productId = typeof body.productId === 'string' ? body.productId.trim() : ''
    const rating = typeof body.rating==='number'||typeof body.rating==='string' ? Number(body.rating) : NaN
    const title = typeof body.title === 'string' ? body.title.trim() : ''
    const comment = typeof body.comment === 'string' ? body.comment.trim() : ''
    const durability = typeof body.durability === 'string' ? body.durability.trim() : ''

    // Preserve the existing allowed review-media reference contract. A stored
    // reference is not a guarantee of continued availability of the upload.
    let imagesJson: string | null = null
    if (Array.isArray(body.images) && body.images.length > 0) {
      const urls = body.images
        .filter((u: unknown): u is string => typeof u === 'string')
        .map((u: string) => u.trim())
        .filter((u: string) => u.startsWith('/uploads/review-media/'))
        .slice(0, 5)
      if (urls.length !== body.images.length) {
        return NextResponse.json(
          { error: 'Review images must be uploaded through the media upload endpoint first' },
          { status: 400 }
        )
      }
      imagesJson = JSON.stringify(urls)
    }

    if (!productId || productId === 'sample-product-id') {
      return NextResponse.json({ error: 'A real productId is required to review' }, { status: 400 })
    }
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return NextResponse.json({ error: 'Rating must be an integer between 1 and 5' }, { status: 400 })
    }
    if (!comment && !title) {
      return NextResponse.json({ error: 'Review text is required' }, { status: 400 })
    }

    const key=request.headers.get('Idempotency-Key'),recover=body.recoverOnly===true
    if(key!==null&&!validRootKey(key)||('recoverOnly' in body&&typeof body.recoverOnly!=='boolean')||recover&&!key)
      return NextResponse.json({error:'A valid request key is required for receipt recovery.'},{status:400})
    if(key&&(body.images!=null&&!Array.isArray(body.images)||[body.title,body.comment,body.durability].some(x=>x!=null&&typeof x!=='string')))
      return NextResponse.json({error:'Invalid review text or media list.'},{status:400})
    const draft={productId,rating,title,comment,durability,images:storedReviewMediaReferences(imagesJson)},hash=rootHash(draft)
    if(key){
      const readLimit=checkRateLimit(request,'reviews-root-receipt',120,60_000);if(!readLimit.ok)return rateLimitResponse(readLimit)
      const saved=await existingRootReceipt(buyerId,key,draft,hash)
      if(saved)return respondRoot(saved,true)
    }
    if(recover)return NextResponse.json({error:'No receipt exists for this filing.',code:'filing_not_found'},{status:409,headers:{'Cache-Control':'no-store'}})
    const rl=checkRateLimit(request,'reviews-create',5,60_000);if(!rl.ok)return rateLimitResponse(rl)
    const product=await db.products.findUnique({where:{id:productId},select:{id:true}})
    if(!product)return NextResponse.json({error:'Product not found — you can only review real catalog products'},{status:404})

    // Store title (and durability context) inside comment — the schema keeps
    // one text field, and no user-provided text is silently dropped.
    const storedComment = [title, comment, durability ? `(Durability: ${durability})` : '']
      .filter(Boolean)
      .join('\n\n')

    const file=async()=>checkoutTransaction(true,async tx=>{
      if(key){const existing=await existingRootReceipt(buyerId,key,draft,hash,tx);if(existing)return respondRoot(existing,true)}

      await requireNewRootReview(tx, buyerId, productId)
      const purchased = await buyerHasDeliveredProduct(tx, buyerId, productId)
      const created = await tx.reviews.create({
        data: {
          productId,
          buyerId,
          rating,
          comment: storedComment,
          images: imagesJson,
          verifiedPurchase: Boolean(purchased),
        },
      })

      await refreshRootReviewRating(tx, productId)

      if(!key)return NextResponse.json({success:true,data:{id:created.id,verifiedPurchase:created.verifiedPurchase}},{status:201})
      const fact=await tx.rootReviewFilingReceipts.create({data:{buyerId,requestKey:key,productId,reviewId:created.id,fingerprint:hash,
        verifiedPurchase:created.verifiedPurchase,filedAt:created.createdAt}})
      return respondRoot(rootReceipt(fact,draft),false)
    })
    try{return await file()}catch(error){
      if(key&&(error instanceof RootReviewAlreadyExists||error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2002'||isCheckoutBusy(error))){
        const saved=await existingRootReceipt(buyerId,key,draft,hash)
        if(saved)return respondRoot(saved,true)
      }
      throw error
    }
  } catch (error) {
    if(error instanceof RootFilingChanged)return NextResponse.json({error:'That key already records a different review intent.',code:'filing_changed'},{status:409,headers:{'Cache-Control':'no-store'}})
    if (error instanceof RootReviewAlreadyExists) return NextResponse.json({ code:'review_exists',error: 'You have already reviewed this product — one review per buyer per product.', existingReviewId: error.reviewId }, { status: 409 })
    if (isCheckoutBusy(error)) return NextResponse.json({ error: 'Review submission is temporarily busy. Reload the product reviews and retry if needed.' }, { status: 503, headers: { 'Retry-After': '2' } })
    console.error('Reviews POST error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
