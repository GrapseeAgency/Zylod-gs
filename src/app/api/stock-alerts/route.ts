import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { sendNotification } from '@/lib/notifications'
import { stockWatchAvailability, stockWatchProductSelect, stockWatchVariantSelect } from '@/lib/stock-watch-availability'
import { enrollStockWatch } from '@/lib/stock-watch-enrollment'
import { broadcastToRoom } from '@/lib/realtime-broadcast'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'

/**
 * GET /api/stock-alerts
 * List user's back-in-stock alerts.
 * Query: status (active|notified|cancelled), page, limit
 *
 * POST /api/stock-alerts
 * Create a new back-in-stock alert.
 * Body: { productId: string }
 */

export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request)
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    }


    const { searchParams } = request.nextUrl
    const status = searchParams.get('status') || ''
    const page = Math.max(1, Number(searchParams.get('page') || 1))
    const limit = Math.min(50, Math.max(1, Number(searchParams.get('limit') || 20)))
    const skip = (page - 1) * limit

    const where: Record<string, unknown> = { userId: auth.user.id }
    if (status) where.status = status

    const [alerts, total] = await Promise.all([
      db.stockAlerts.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      db.stockAlerts.count({ where }),
    ])

    const productIds = [...new Set(alerts.map(a => a.productId))]
    const products = productIds.length > 0
      ? await db.products.findMany({
          where: { id: { in: productIds } },
          select: stockWatchProductSelect,
        })
      : []
    const prodMap = new Map(products.map(p => [p.id, p]))

    // Task 65: variant watches report THEIR variant's real stock — a product
    // may have come back in some other variant while the watched one is still
    // at zero, and the row must not claim otherwise.
    const variantIds = [...new Set(alerts.map(a => a.variantId).filter((v): v is string => Boolean(v)))]
    const variants = variantIds.length > 0
      ? await db.productVariants.findMany({
          where: { id: { in: variantIds } },
          select: stockWatchVariantSelect,
        })
      : []
    const variantMap = new Map(variants.map(v => [v.id, v]))

    const data = alerts.map(a => {
      const prod = prodMap.get(a.productId)
      const variant = a.variantId ? variantMap.get(a.variantId) : undefined
      const availability=stockWatchAvailability(a,prod,variant)
      return {
        id:a.id,
        productId:a.productId,
        productName:a.productName,
        variantId:a.variantId,
        ...availability,
        status:a.status,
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
    console.error('Stock alerts GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request)
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    }
    const rl = checkRateLimit(request, 'stock-alerts-create', 10, 60_000)
    if (!rl.ok) return rateLimitResponse(rl)


    const body = await request.json()
    const productId: unknown = body.productId
    const variantId: unknown = body.variantId

    if (!productId || typeof productId !== 'string') {
      return NextResponse.json({ error: 'productId is required' }, { status: 400 })
    }
    if (variantId !== undefined && variantId !== null && typeof variantId !== 'string') {
      return NextResponse.json({ error: 'variantId must be a string' }, { status: 400 })
    }

    const enrolled=await enrollStockWatch(auth.user.id,productId,typeof variantId==='string'?variantId:null)
    if(enrolled.status!==201)return NextResponse.json({error:enrolled.error,...('code' in enrolled?{code:enrolled.code}:{})},{status:enrolled.status})
    const {alert,product,variant:variantRow,variantLabel}=enrolled

    // Dispatch real in-app restock watch confirmation notification
    await sendNotification({
      userId: auth.user.id,
      type: 'back_in_stock',
      title: variantLabel
        ? `Restock Watch Activated: ${product.name} — ${variantLabel}`
        : `Restock Watch Activated: ${product.name}`,
      body: variantLabel
        ? `Your restock watch is active for ${variantLabel} of ${product.name}. A recorded stock increase can create an in-app notice according to your notification settings.`
        : `Your restock watch is active for ${product.name}. A recorded stock increase can create an in-app notice according to your notification settings.`,
      relatedEntityId: productId,
    })

    // Task 62: the seller's demand signal — a buyer is waiting for THIS
    // product. Push the REAL active-watcher count into the seller room so a
    // live dashboard tick is backed by the same number a GET returns.
    // Task 65: the payload carries the variant so the demand queue can show
    // exactly what is being waited on.
    if (product.supplierId) {
      const watchers = await db.stockAlerts.count({
        where: { productId, status: 'active' },
      })
      void broadcastToRoom(`seller:${product.supplierId}`, 'stock:watch', {
        productId,
        productName: product.name,
        ...(variantRow ? { variantId: variantRow.id, variantLabel } : {}),
        watchers,
      })
    }

    return NextResponse.json({ success: true, data: alert }, { status: 201 })
  } catch (error) {
    console.error('Stock alerts POST error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
