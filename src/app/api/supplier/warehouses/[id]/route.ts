import { NextRequest, NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { resolveSupplierProfile } from '@/lib/supplier-scope'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { warehouseSchema, shapeOwner, tapAllAdmins } from '@/lib/warehouses'

/**
 * Task 98: owner-only mutations on one warehouse row. A foreign id is the
 * SAME 404 as a phantom id — a supplier learns nothing about another
 * supplier's locations. Every transition audits and taps the admin rooms.
 */

const patchSchema = warehouseSchema.partial()

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }
  const rl = checkRateLimit(request, 'warehouses-write', 20, 60_000)
  if (!rl.ok) return rateLimitResponse(rl)
  try {
    const { id } = await params
    const profile = await resolveSupplierProfile(auth.user)
    if (!profile) {
      return NextResponse.json({ error: 'Supplier profile required', code: 'SUPPLIER_PROFILE_REQUIRED' }, { status: 403 })
    }
    const parsed = patchSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid request body' },
        { status: 400 }
      )
    }
    const d = parsed.data
    const actorId = auth.user.id
    const result = await db.$transaction(async tx => {
      // Serialize a location edit with the stock reconciliation writer. Do
      // not silently rename a physical address under positive SKU counts.
      const locked = await tx.$executeRaw`UPDATE "warehouseLocations" SET "id"="id" WHERE "id"=${id} AND "supplierId"=${profile.id}`
      if (locked !== 1) return { kind: 'not_found' as const }
      const existing = await tx.warehouseLocations.findUniqueOrThrow({ where: { id } })
      const changesPhysicalLocation =
        (d.isActive === false && existing.isActive) ||
        (d.addressLine1 !== undefined && d.addressLine1 !== existing.addressLine1) ||
        (d.addressLine2 !== undefined && (d.addressLine2 || null) !== existing.addressLine2) ||
        (d.city !== undefined && d.city !== existing.city) ||
        (d.district !== undefined && d.district !== existing.district) ||
        (d.lat !== undefined && d.lat !== existing.lat) ||
        (d.lng !== undefined && d.lng !== existing.lng)
      if (changesPhysicalLocation && await tx.warehouseSkuLocationStocks.count({ where: { warehouseId: id, quantity: { gt: 0 } } })) {
        return { kind: 'allocated' as const }
      }
      const row = await tx.warehouseLocations.update({
        where: { id },
        data: {
          ...(changesPhysicalLocation || (d.isActive === true && !existing.isActive) ? { locationRevision: { increment: 1 } } : {}),
          ...(d.name !== undefined && { name: d.name }),
          ...(d.addressLine1 !== undefined && { addressLine1: d.addressLine1 }),
          ...(d.addressLine2 !== undefined && { addressLine2: d.addressLine2 || null }),
          ...(d.city !== undefined && { city: d.city }),
          ...(d.district !== undefined && { district: d.district }),
          ...(d.lat !== undefined && { lat: d.lat }),
          ...(d.lng !== undefined && { lng: d.lng }),
          ...(d.isActive !== undefined && { isActive: d.isActive }),
        },
      })
      await tx.auditLogs.create({
        data: {
          actorId, action: 'warehouse_updated', entityType: 'warehouseLocations', entityId: row.id,
          metadata: JSON.stringify({ before: shapeOwner(existing), after: shapeOwner(row) }),
        },
      })
      return { kind: 'updated' as const, row }
    })
    if (result.kind === 'not_found') return NextResponse.json({ error: 'Warehouse location not found' }, { status: 404 })
    if (result.kind === 'allocated') return NextResponse.json({
      error: 'Reconcile and explicitly move or unallocate all recorded SKU counts before deactivating or changing this physical location.',
      code: 'WAREHOUSE_HAS_RECORDED_STOCK',
    }, { status: 409 })
    const row = result.row
    await tapAllAdmins('warehouse:changed', {
      action: 'updated',
      supplierId: profile.id,
      companyName: profile.companyName,
      warehouseId: row.id,
      name: row.name,
      district: row.district,
    })
    return NextResponse.json({ success: true, data: shapeOwner(row), message: 'Warehouse location updated' })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ['P1008', 'P2028', 'P2034', 'P2003'].includes(error.code)) {
      return NextResponse.json({ error: 'Warehouse stock or location changed. Reload before editing.' }, { status: 409 })
    }
    console.error('Warehouse PATCH error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }
  const rl = checkRateLimit(request, 'warehouses-write', 20, 60_000)
  if (!rl.ok) return rateLimitResponse(rl)
  try {
    const { id } = await params
    const profile = await resolveSupplierProfile(auth.user)
    if (!profile) {
      return NextResponse.json({ error: 'Supplier profile required', code: 'SUPPLIER_PROFILE_REQUIRED' }, { status: 403 })
    }
    const actorId = auth.user.id
    const result = await db.$transaction(async tx => {
      const locked = await tx.$executeRaw`UPDATE "warehouseLocations" SET "id"="id" WHERE "id"=${id} AND "supplierId"=${profile.id}`
      if (locked !== 1) return 'not_found' as const
      if (await tx.warehouseSkuLocationStocks.count({ where: { warehouseId: id, quantity: { gt: 0 } } })) return 'allocated' as const
      // Empty/zero declarations do not carry physical stock; remove any
      // legacy zero rows before the restricted foreign-key deletion.
      await tx.warehouseSkuLocationStocks.deleteMany({ where: { warehouseId: id, quantity: 0 } })
      await tx.warehouseLocations.delete({ where: { id } })
      await tx.auditLogs.create({
        data: { actorId, action: 'warehouse_removed', entityType: 'warehouseLocations', entityId: id, metadata: JSON.stringify({}) },
      })
      return 'removed' as const
    })
    if (result === 'not_found') return NextResponse.json({ error: 'Warehouse location not found' }, { status: 404 })
    if (result === 'allocated') return NextResponse.json({
      error: 'Reconcile and explicitly move or unallocate all recorded SKU counts before removing this location.',
      code: 'WAREHOUSE_HAS_RECORDED_STOCK',
    }, { status: 409 })
    await tapAllAdmins('warehouse:changed', {
      action: 'removed',
      supplierId: profile.id,
      companyName: profile.companyName,
      warehouseId: id,
    })
    return NextResponse.json({ success: true, message: 'Warehouse location removed' })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ['P1008', 'P2028', 'P2034', 'P2003'].includes(error.code)) {
      return NextResponse.json({ error: 'Warehouse stock or location changed. Reload before removing.' }, { status: 409 })
    }
    console.error('Warehouse DELETE error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
