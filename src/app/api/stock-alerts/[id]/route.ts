import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { stockWatchAvailability, stockWatchProductSelect, stockWatchVariantSelect } from '@/lib/stock-watch-availability'
import { authenticateRequest } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await authenticateRequest(request)
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    }
    const { id } = await params

    const alert = await db.stockAlerts.findFirst({ where: { id, userId: auth.user.id } })
    if (!alert) return NextResponse.json({ error: 'Alert not found' }, { status: 404 })

    const [product,variant]=await Promise.all([
      db.products.findUnique({where:{id:alert.productId},select:stockWatchProductSelect}),
      alert.variantId?db.productVariants.findUnique({where:{id:alert.variantId},select:stockWatchVariantSelect}):null,
    ])
    return NextResponse.json({
      success:true,
      data:{...alert,...stockWatchAvailability(alert,product,variant)},
    })
  } catch (error) {
    console.error('Stock alert GET [id] error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await authenticateRequest(request)
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    }
    const rl = checkRateLimit(request, 'stock-alerts-item-write', 20, 60_000)
    if (!rl.ok) return rateLimitResponse(rl)
    const { id } = await params

    const existing = await db.stockAlerts.findFirst({ where: { id, userId: auth.user.id } })
    if (!existing) return NextResponse.json({ error: 'Alert not found' }, { status: 404 })

    await db.stockAlerts.update({ where: { id }, data: { status: 'cancelled' } })

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Stock alert DELETE [id] error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
