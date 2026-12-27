import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { broadcastToRoom } from '@/lib/realtime-broadcast'
import { updateShippingMethod, deleteShippingMethod, ShippingBookError } from '@/lib/shipping-book-write'

/**
 * PATCH /api/admin/shipping/methods/[id] — rename / describe / toggle.
 * DELETE removes the method and its rates (Cascade), reporting how many
 * prices went with it.
 */

const MethodPatchSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    description: z.string().trim().max(200).optional(),
    estimatedDays: z.string().trim().max(60).optional(),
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
    const parsed = MethodPatchSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid method payload', issues: parsed.error.flatten().fieldErrors },
        { status: 400 }
      )
    }

    const method = await updateShippingMethod(g.auth!.user!.id, id, parsed.data)
    await tapAllAdmins('shipping:changed', { kind: 'method', id: method.id, action: 'updated' })

    return NextResponse.json({ success: true, data: { id: method.id, name: method.name, isActive: method.isActive } })
  } catch (err) {
    if (err instanceof ShippingBookError) return NextResponse.json({ error: err.message, ...(err.conflictId?{conflictId:err.conflictId}:{}) }, { status: err.status })
    console.error('Admin shipping method PATCH failed:', err)
    return NextResponse.json({ error: 'Failed to update shipping method' }, { status: 500 })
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
    const deleted = await deleteShippingMethod(g.auth!.user!.id, id)
    await tapAllAdmins('shipping:changed', { kind: 'method', id, action: 'deleted' })

    return NextResponse.json({ success: true, data: deleted })
  } catch (err) {
    if (err instanceof ShippingBookError) return NextResponse.json({ error: err.message, ...(err.conflictId?{conflictId:err.conflictId}:{}) }, { status: err.status })
    console.error('Admin shipping method DELETE failed:', err)
    return NextResponse.json({ error: 'Failed to delete shipping method' }, { status: 500 })
  }
}
