import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { broadcastToRoom } from '@/lib/realtime-broadcast'
import { createShippingRate, ShippingBookError } from '@/lib/shipping-book-write'
import { isExactBdtAmount } from '@/lib/shipping-admin-input'

/**
 * Admin shipping rates (Task 94) — the price book itself. A rate says:
 * moving weight in [weightMin, weightMax] to zone Z by method M costs
 * `price`, and is FREE once the order subtotal crosses `freeAbove`.
 *
 * POST/PATCH refuse two rates of the SAME zone+method fighting over the
 * same kilogram (409 with the conflicting rate's band) — a buyer must
 * never be shown two prices for one weight. Zone and method must exist
 * (404 with the missing side named). GET serves the full book with zone +
 * method names resolved.
 */

const RateCreateSchema = z
  .object({
    zoneId: z.string().trim().min(1).max(64),
    methodId: z.string().trim().min(1).max(64),
    weightMin: z.number().min(0).max(100_000),
    weightMax: z.number().min(0).max(100_000).nullable().optional(),
    price: z.number().min(0).max(1_000_000).refine(isExactBdtAmount, 'Price must have at most two decimal places'),
    freeAbove: z.number().min(0).max(10_000_000).refine(isExactBdtAmount, 'Free-above threshold must have at most two decimal places').nullable().optional(),
  })
  .strict()
  .refine((v) => v.weightMax === undefined || v.weightMax === null || v.weightMax > v.weightMin, {
    message: 'weightMax must be greater than weightMin',
    path: ['weightMax'],
  })

async function tapAllAdmins(event: string, payload: unknown): Promise<void> {
  try {
    const admins = await db.users.findMany({ where: { userType: 'admin' }, select: { id: true } })
    await Promise.all(admins.map((a) => broadcastToRoom(`admin:${a.id}`, event, payload)))
  } catch {}
}

function shape(r: {
  id: string
  zoneId: string
  methodId: string
  weightMin: number
  weightMax: number | null
  price: number
  freeAbove: number | null
  zone?: { name: string } | null
  method?: { name: string } | null
}) {
  return {
    id: r.id,
    zoneId: r.zoneId,
    methodId: r.methodId,
    zoneName: r.zone?.name ?? null,
    methodName: r.method?.name ?? null,
    weightMin: r.weightMin,
    weightMax: r.weightMax,
    price: r.price,
    freeAbove: r.freeAbove,
  }
}


export async function GET(request: NextRequest) {
  const auth = await requireUserType(request, ['admin'])
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: auth.error || 'Admin authentication required' }, { status: 401 })
  }
  const rl = checkRateLimit(request, 'admin-shipping', 60, 60 * 1000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const rates = await db.shippingRates.findMany({
      orderBy: [{ zoneId: 'asc' }, { methodId: 'asc' }, { weightMin: 'asc' }],
      include: { zone: { select: { name: true } }, method: { select: { name: true } } },
    })
    return NextResponse.json({ success: true, data: rates.map(shape), count: rates.length })
  } catch (err) {
    console.error('Admin shipping rates GET failed:', err)
    return NextResponse.json({ error: 'Failed to load shipping rates' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireUserType(request, ['admin'])
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: auth.error || 'Admin authentication required' }, { status: 401 })
  }
  const rl = checkRateLimit(request, 'admin-shipping', 30, 60 * 1000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const parsed = RateCreateSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid rate payload', issues: parsed.error.flatten().fieldErrors },
        { status: 400 }
      )
    }

    const rate = await createShippingRate(auth.user.id, parsed.data)
    await tapAllAdmins('shipping:changed', { kind: 'rate', id: rate.id, action: 'created' })

    return NextResponse.json({ success: true, data: shape(rate) }, { status: 201 })
  } catch (err) {
    if (err instanceof ShippingBookError) return NextResponse.json({ error: err.message, ...(err.conflictId?{conflictId:err.conflictId}:{}) }, { status: err.status })
    console.error('Admin shipping rates POST failed:', err)
    return NextResponse.json({ error: 'Failed to create shipping rate' }, { status: 500 })
  }
}
