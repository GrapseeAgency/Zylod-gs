import {rfqSku} from '@/lib/rfq-offer'
import {sampleItem} from '@/lib/sample-request-terms'
import { catalogCardTerms } from '@/lib/search-listing-terms'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'

export async function GET(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  try {
    const userId = auth.user.id
    const { searchParams } = new URL(request.url)
    const cursor = searchParams.get('cursor')
    const itemId=searchParams.get('itemId')
    const includeOptions = searchParams.get('buyingOptions') === '1'
    const requested = Number(searchParams.get('limit') || '20')
    const limit = Number.isSafeInteger(requested) && requested > 0 ? Math.min(requested,50) : 20
    // Keep id-only cursors for previous clients. The timestamp+id form survives
    // deletion of the anchor while a buyer manages a long shortlist.
    const rawBefore = searchParams.get('before')
    const before = rawBefore ? new Date(rawBefore) : null
    if(before && (!cursor || !Number.isFinite(before.getTime())))return NextResponse.json({error:'Invalid position'},{status:400})

    const items = await db.wishlists.findMany({
      where: { buyerId: userId, ...(itemId?{id:itemId}:{}), ...(before && cursor ? {OR:[{createdAt:{lt:before}},{createdAt:before,id:{lt:cursor}}]}:{}) },
      include: {
        product: {
          select: {
            id: true,
            name: true,
            slug: true,
            basePrice: true,
            currency: true, sku:true, supplierId:true,
            unit: true,
            moq: true,
            stockQuantity: true,
            ratingAvg: true,
            reviewCount: true,
            thumbnailUrl: true,
            isActive: true, isApproved: true, bundleSize: true, maxOrderQty: true, weightKg: true,
            variants: { orderBy:[{variantName:'asc'},{variantValue:'asc'},{id:'asc'}], select: {id:true,variantName:true,variantValue:true,sku:true,stockQuantity:true,priceOverride:true} },
            supplier: {
              select: {
                id:true, companyName: true,
                
                verificationStatus: true,
              },
            },
            priceTiers: {
              orderBy: { minQty: 'asc' },
            },
          },
        },
      },
      orderBy: [{createdAt:'desc'},{id:'desc'}],
      take: limit + 1,
      ...(cursor && !before ? { cursor: { id: cursor }, skip: 1 } : {}),
    })

    const hasMore = items.length > limit
    if (hasMore) items.pop()

    return NextResponse.json({
      success: true,
      data: items.map(row=>{
        const {variants,...p}=row.product
        const reviewed=(option?:typeof variants[number])=>{
          const sku=rfqSku(p,option);return sku?sampleItem(sku,variants.length>0):null
        }
        return {...row,product:{...p,requiresVariant:variants.length>0,
          ...(includeOptions ? {reviewedItem:p.isActive&&p.isApproved&&!variants.length?reviewed():null,buyingOptions:p.isActive && p.isApproved ? variants.map(v=>({...v,reviewedItem:reviewed(v)})) : []} : {}),
          purchaseTerms:p.isActive && p.isApproved ? catalogCardTerms(row.product) : null}}
      }),
      meta: {
        count: items.length,
        hasMore,
        nextCursor: hasMore ? items[items.length - 1]?.id : null,
        nextBefore: hasMore ? items[items.length - 1]?.createdAt.toISOString() : null,
      },
    })
  } catch (error) {
    console.error('Wishlist GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  const rl = checkRateLimit(request, 'wishlist-write', 30, 60000)

  if (!rl.ok) return rateLimitResponse(rl)


  try {
    const userId = auth.user.id
    const body = await request.json()
    const { productId, note } = body

    if (!productId) {
      return NextResponse.json({ error: 'productId is required' }, { status: 400 })
    }

    // Check product exists
    const product = await db.products.findUnique({ where: { id: productId } })
    if (!product) {
      return NextResponse.json({ error: 'Product not found' }, { status: 404 })
    }

    const item = await db.wishlists.upsert({
      where: { buyerId_productId: { buyerId: userId, productId } },
      create: { buyerId: userId, productId, note },
      update: { note },
    })

    return NextResponse.json({
      success: true,
      data: item,
      message: 'Product added to wishlist',
    })
  } catch (error) {
    console.error('Wishlist POST error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  const rl = checkRateLimit(request, 'wishlist-write', 30, 60000)

  if (!rl.ok) return rateLimitResponse(rl)


  try {
    const userId = auth.user.id
    const { searchParams } = new URL(request.url)
    const productId = searchParams.get('productId')

    if (!productId) {
      return NextResponse.json({ error: 'productId is required' }, { status: 400 })
    }

    await db.wishlists.deleteMany({
      where: { buyerId: userId, productId },
    })

    return NextResponse.json({
      success: true,
      message: 'Product removed from wishlist',
    })
  } catch (error) {
    console.error('Wishlist DELETE error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
