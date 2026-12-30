import { watchBasis, compareWatchBases, reviewedWatchBasis, watchBasisConflict } from '@/lib/price-watch-basis'
import { positivePageParam } from '@/lib/procurement-history-page'
import { NextRequest, NextResponse } from 'next/server'
import { priceWatchProjection, priceWatchProductSelect } from '@/lib/price-watch-projection'
import { exactPurchaseQuantity } from '@/lib/purchase-quantity'
import { readPurchaseInputJson } from '@/lib/purchase-input-json'
import { db } from '@/lib/db'
import { checkoutTransaction } from '@/lib/checkout-write'
import { authenticateRequest } from '@/lib/auth'
import { sendNotification } from '@/lib/notifications'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'

/**
 * GET /api/price-alerts
 * List user's price drop alerts.
 * Query: status (active|triggered|expired|cancelled), page, limit
 *
 * POST /api/price-alerts
 * Create a new price alert.
 * Body: { productId: string, targetPrice: number }
 */

export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request)
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    }


    const { searchParams } = request.nextUrl
    const status = searchParams.get('status') || ''
    const page = positivePageParam(searchParams.get('page'),1,10_000_000)
    const limit = positivePageParam(searchParams.get('limit'),20,50)
    const skip = (page - 1) * limit

    const where: Record<string, unknown> = { userId: auth.user.id }
    if (status) where.status = status

    const [alerts, total] = await Promise.all([
      db.priceAlerts.findMany({
        where,
        orderBy: [{ createdAt: 'desc' },{id:'asc'}],
        skip,
        take: limit,
      }),
      db.priceAlerts.count({ where }),
    ])

    // Fetch current prices for active alerts
    const productIds = [...new Set(alerts.map(a => a.productId))]
    const products = productIds.length > 0
      ? await db.products.findMany({
          where: { id: { in: productIds }, isActive:true,isApproved:true,currency:'BDT' },
          select: priceWatchProductSelect,
        })
      : []
    const prodMap = new Map(products.map(p => [p.id, p]))

    const data = alerts.map(a => {
      const prod = prodMap.get(a.productId)
      const projection=priceWatchProjection(a,prod)
      const comparable=projection.comparisonEvidence==='same_basis'&&!!prod
      return {
        id: a.id,
        productId: a.productId,
        productName: a.productName,
        ...projection,
        targetPrice: a.targetPrice,
        status: a.status,
        amountAboveTargetBDT: comparable ? Math.max(0,prod!.basePrice-a.targetPrice) : null,
        savings: comparable && prod ? Math.max(0, prod.basePrice - a.targetPrice) : 0,
        savingsPercent: comparable && prod && prod.basePrice > 0
          ? Math.max(0,Math.round(((prod.basePrice - a.targetPrice) / prod.basePrice) * 100))
          : 0,
        lastNotifiedAt: a.lastNotifiedAt?.toISOString() ?? null,
        createdAt: a.createdAt.toISOString(),
      }
    })

    return NextResponse.json({
      success: true,
      data,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    })
  } catch (error) {
    console.error('Price alerts GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request)
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    }
    const rl = checkRateLimit(request, 'price-alerts-create', 10, 60_000)
    if (!rl.ok) return rateLimitResponse(rl)


    const raw = await readPurchaseInputJson(request).catch(()=>null)
    const productId=raw?.body?.productId
    const targetPrice=exactPurchaseQuantity(raw?.alertTargetPrice)

    if (typeof productId!=='string' || !productId || targetPrice===null) {
      return NextResponse.json({ error: 'A product and a positive BDT target with up to two decimal places are required.' }, { status: 400 })
    }

    const supplied=raw?.body?.expectedBasis!==undefined
    const expected=reviewedWatchBasis(raw?.body?.expectedBasis,raw?.watchExpectedBundleSize)
    if(supplied&&!expected)return NextResponse.json({error:'Enter the exact reviewed unit and pack.'},{status:400})
    const userId=auth.user.id
    // Check the live listing and existing active threshold in one write transaction.
    const created=await checkoutTransaction(false,async tx=>{
      const product=await tx.products.findFirst({where:{id:productId,isActive:true,isApproved:true},
        select:{id:true,name:true,thumbnailUrl:true,basePrice:true,currency:true,unit:true,bundleSize:true}})
      if(!product)return {status:404,error:'Product not found'} as const
      if(product.currency!=='BDT')return {status:422,error:'This price watch requires a BDT listing.'} as const
      const basis=watchBasis(product)
      if(!basis||(expected&&compareWatchBases(expected,basis)!=='same_basis'))return {status:409,...watchBasisConflict} as const
      const existing=await tx.priceAlerts.findFirst({where:{userId,productId,status:'active'},select:{id:true}})
      if(existing)return {status:409,error:'Active price alert already exists for this product'} as const
      const alert=await tx.priceAlerts.create({data:{userId,productId,productName:product.name,
        productImage:product.thumbnailUrl,targetBaseUnit:basis.baseUnit,targetBundleSize:basis.bundleSize,currentPrice:product.basePrice,targetPrice,status:'active'}})
      return {status:201,product,alert} as const
    })
    if(created.status!==201)return NextResponse.json({error:created.error,...('code' in created?{code:created.code}:{})},{status:created.status})
    const {product,alert}=created

    // Dispatch real in-app price watch confirmation notification
    await sendNotification({
      userId: auth.user.id,
      type: 'price_drop',
      title: `Price Watch Activated: ${product.name}`,
      body: `We are monitoring ${product.name}. Current wholesale rate is ৳${product.basePrice.toLocaleString()}. Your in-app price watch targets ৳${targetPrice.toLocaleString()} or lower, subject to your notification settings.`,
      relatedEntityId: productId,
    })

    return NextResponse.json({ success: true, data: alert }, { status: 201 })
  } catch (error) {
    console.error('Price alerts POST error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
