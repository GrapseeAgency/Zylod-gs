import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { broadcastToRoom } from '@/lib/realtime-broadcast'
import { updateShippingZone, deleteShippingZone, ShippingBookError } from '@/lib/shipping-book-write'
import { parseDistricts } from '@/lib/shipping'

/**
 * PATCH /api/admin/shipping/zones/[id] — rename / edit districts / toggle.
 * District edits re-run the cross-zone conflict check (409 with the owning
 * zone named). DELETE removes the zone — its rates go with it (Cascade),
 * and that is exactly what the response reports so no admin deletes a
 * price book by accident without seeing the cost.
 */

const ZonePatchSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    districts: z.array(z.string().trim().min(1).max(60)).min(1).max(64).optional(),
    isActive: z.boolean().optional(),
  })
  .strict()

async function tapAllAdmins(event: string, payload: unknown): Promise<void> {
  try {
    const admins = await db.users.findMany({ where: { userType: 'admin' }, select: { id: true } })
    await Promise.all(admins.map((a) => broadcastToRoom(`admin:${a.id}`, event, payload)))
  } catch {}
}

async function guard(request: NextRequest) {
  const auth = await requireUserType(request, ['admin'])
  if (!auth.authenticated || !auth.user) {
    return { auth: null, rl: null, early: NextResponse.json({ error: auth.error || 'Admin authentication required' }, { status: 401 }) }
  }
  const rl = checkRateLimit(request, 'admin-shipping', 30, 60 * 1000)
  if (!rl.ok) return { auth: null, rl: null, early: rateLimitResponse(rl) }
  return { auth, rl, early: null }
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
    const parsed = ZonePatchSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid zone payload', issues: parsed.error.flatten().fieldErrors },
        { status: 400 }
      )
    }

    const zone = await updateShippingZone(g.auth!.user!.id, id, parsed.data)
    await tapAllAdmins('shipping:changed', { kind: 'zone', id: zone.id, action: 'updated' })

    return NextResponse.json({ success: true, data: { id: zone.id, name: zone.name, districts: parseDistricts(zone.districts), isActive: zone.isActive } })
  } catch (err) {
    if (err instanceof ShippingBookError) return NextResponse.json({ error: err.message, ...(err.conflictId?{conflictId:err.conflictId}:{}) }, { status: err.status })
    console.error('Admin shipping zone PATCH failed:', err)
    return NextResponse.json({ error: 'Failed to update shipping zone' }, { status: 500 })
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
    const deleted = await deleteShippingZone(g.auth!.user!.id, id)
    await tapAllAdmins('shipping:changed', { kind: 'zone', id, action: 'deleted' })

    return NextResponse.json({ success: true, data: deleted })
  } catch (err) {
    if (err instanceof ShippingBookError) return NextResponse.json({ error: err.message, ...(err.conflictId?{conflictId:err.conflictId}:{}) }, { status: err.status })
    console.error('Admin shipping zone DELETE failed:', err)
    return NextResponse.json({ error: 'Failed to delete shipping zone' }, { status: 500 })
  }
}
