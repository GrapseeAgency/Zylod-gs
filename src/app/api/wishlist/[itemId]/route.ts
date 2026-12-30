import { catalogCardTerms } from '@/lib/search-listing-terms'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ itemId: string }> }
) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }
  try {
    const { itemId } = await params
    const item = await db.wishlists.findFirst({
      where: { id: itemId, buyerId: auth.user.id },
      include: {
        product: {
          include: {
            supplier: { select: { id: true, companyName: true, verificationStatus: true, ratingAvg: true } },
            priceTiers: { orderBy: { minQty: 'asc' } },
            images: { take: 5, orderBy:{sortOrder:"asc"} },
            variants:{select:{stockQuantity:true,priceOverride:true}},
          }
        }
      }
    })
    if (!item) return NextResponse.json({ error: 'Wishlist item not found' }, { status: 404 })
    const {variants,...p}=item.product
    return NextResponse.json({success:true,data:{...item,product:{...p,requiresVariant:variants.length>0,purchaseTerms:p.isActive&&p.isApproved?catalogCardTerms(item.product):null}}})
  } catch (error) {
    console.error('WishlistItem GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ itemId: string }> }
) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }
  const rl = checkRateLimit(request, 'wishlist-item-write', 30, 60000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const { itemId } = await params
    const body = await request.json()
    const { note } = body
    if(note!==null && typeof note!=='string')return NextResponse.json({error:'Enter a text note or clear it.'},{status:400})
    const item = await db.wishlists.updateMany({
      where: { id: itemId, buyerId: auth.user.id },
      data: { note }
    })
    if(!item.count)return NextResponse.json({error:"Wishlist item no longer exists"},{status:404})
    return NextResponse.json({ success: true, data: item })
  } catch (error) {
    console.error('WishlistItem PATCH error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ itemId: string }> }
) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }
  const rl = checkRateLimit(request, 'wishlist-item-write', 30, 60000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const { itemId } = await params
    await db.wishlists.deleteMany({ where: { id: itemId, buyerId: auth.user.id } })
    return NextResponse.json({ success: true, message: 'Removed from wishlist' })
  } catch (error) {
    console.error('WishlistItem DELETE error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
