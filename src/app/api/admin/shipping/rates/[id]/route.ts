import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { broadcastToRoom } from '@/lib/realtime-broadcast'
import { updateShippingRate, deleteShippingRate, ShippingBookError } from '@/lib/shipping-book-write'
import { isExactBdtAmount } from '@/lib/shipping-admin-input'

/**
 * PATCH /api/admin/shipping/rates/[id] — reband / reprice / set the free
 * threshold. Every edit re-runs the same-zone+method weight-window overlap
 * check (409 with the conflicting band), because a reband can silently
 * start fighting a sibling rate. DELETE removes the rate.
 */

const RatePatchSchema = z
  .object({
    weightMin: z.number().min(0).max(100_000).optional(),
    weightMax: z.number().min(0).max(100_000).nullable().optional(),
    price: z.number().min(0).max(1_000_000).refine(isExactBdtAmount, 'Price must have at most two decimal places').optional(),
    freeAbove: z.number().min(0).max(10_000_000).refine(isExactBdtAmount, 'Free-above threshold must have at most two decimal places').nullable().optional(),
  })
  .strict()
  .refine((v) => {
    const min = v.weightMin
    const max = v.weightMax
    if (min === undefined || max === undefined || max === null) return true
    return max > min
  }, {
    message: 'weightMax must be greater than weightMin',
    path: ['weightMax'],
  })

async function tapAllAdmins(event: string, payload: unknown): Promise<void> {
  try {
    const admins = await db.users.findMany({ where: { userType: 'admin' }, select: { id: true } })
    await Promise.all(admins.map((a) => broadcastToRoom(`admin:${a.id}`, event, payload)))
  } catch {}
}

async function guard(request: NextRequest) {
  const auth = await requireUserType(request, ['admin'])
  if (!auth.authenticated || !auth.user) {
    return { auth: null, early: NextResponse.json({ error: auth.error || 'Admin authentication required' }, { status: 401 }) }
  }
  const rl = checkRateLimit(request, 'admin-shipping', 30, 60 * 1000)
  if (!rl.ok) return { auth: null, early: rateLimitResponse(rl) }
  return { auth, early: null }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const g = await guard(request)
  if (g.early) return g.early

  const rl = checkRateLimit(request, 'admin-shipping-item-write', 30, 60000)

  if (!rl.ok) return rateLimitResponse(rl)


  try {
    const { id } = await params
    const parsed = RatePatchSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid rate payload', issues: parsed.error.flatten().fieldErrors },
        { status: 400 }
      )
    }

    const rate = await updateShippingRate(g.auth!.user!.id, id, parsed.data)
    await tapAllAdmins('shipping:changed', { kind: 'rate', id: rate.id, action: 'updated' })

    return NextResponse.json({ success: true, data: { id: rate.id, weightMin: rate.weightMin, weightMax: rate.weightMax, price: rate.price, freeAbove: rate.freeAbove } })
  } catch (err) {
    if (err instanceof ShippingBookError) return NextResponse.json({ error: err.message, ...(err.conflictId?{conflictId:err.conflictId}:{}) }, { status: err.status })
    console.error('Admin shipping rate PATCH failed:', err)
    return NextResponse.json({ error: 'Failed to update shipping rate' }, { status: 500 })
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const g = await guard(request)
  if (g.early) return g.early

  const rl = checkRateLimit(request, 'admin-shipping-item-write', 30, 60000)

  if (!rl.ok) return rateLimitResponse(rl)


  try {
    const { id } = await params
    const deleted = await deleteShippingRate(g.auth!.user!.id, id)
    await tapAllAdmins('shipping:changed', { kind: 'rate', id, action: 'deleted' })

    return NextResponse.json({ success: true, data: deleted })
  } catch (err) {
    if (err instanceof ShippingBookError) return NextResponse.json({ error: err.message, ...(err.conflictId?{conflictId:err.conflictId}:{}) }, { status: err.status })
    console.error('Admin shipping rate DELETE failed:', err)
    return NextResponse.json({ error: 'Failed to delete shipping rate' }, { status: 500 })
  }
}
