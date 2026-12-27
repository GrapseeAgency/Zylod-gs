import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'

/**
 * GET /api/warehouses — PUBLIC ship-from directory (audit unit 21). The
 * warehouse-locator page used to render three hard-coded fictional
 * facilities ("85% Utilized", invented distances) while the REAL
 * warehouseLocations rows — which suppliers manage through the Task 98 rail
 * and GET /api/suppliers/[id] already exposes per-store — had no public
 * directory read at all. This endpoint serves the real rows of ACTIVE
 * suppliers only, joined with the company name. Read-only, rate-limited,
 * no auth by design (a warehouse directory is pre-order public information).
 */
export async function GET(request: NextRequest) {
  const rl = checkRateLimit(request, 'warehouses-public', 60, 60_000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const { searchParams } = new URL(request.url)
    const q = (searchParams.get('q') || '').trim().toLowerCase().slice(0,120)
    const district=(searchParams.get('district')||'').trim().slice(0,60)

    const eligible={isActive:true,supplier:{verificationStatus:'approved',user:{accountStatus:'active'}}}
    const where={...eligible,...(district?{district}:{}),...(q?{OR:[
      {name:{contains:q}},{city:{contains:q}},{district:{contains:q}},{addressLine1:{contains:q}},{supplier:{companyName:{contains:q}}}
    ]}:{})}
    const rows = await db.warehouseLocations.findMany({
      where,
      select: {
        id: true,
        name: true,
        addressLine1: true,
        addressLine2: true,
        city: true,
        district: true,
        createdAt: true,
        supplier: {
          select: { id: true, companyName: true, ratingAvg: true, ratingCount: true, verificationStatus: true },
        },
      },
      orderBy: [{ district: 'asc' }, { createdAt: 'asc' }],
      take: 100,
    })

    const shaped = rows.map((r) => ({
      id: r.id,
      name: r.name,
      city: r.city,
      district: r.district,
      addressLine1: r.addressLine1,
      addressLine2: r.addressLine2,
      supplierId: r.supplier.id,
      companyName: r.supplier.companyName,
      ratingAvg: r.supplier.ratingAvg,
      ratingCount: r.supplier.ratingCount,
      verificationStatus: r.supplier.verificationStatus,
    }))

    const matched=await db.warehouseLocations.count({where})
    const districtRows=await db.warehouseLocations.findMany({where:eligible,select:{district:true},distinct:['district'],orderBy:{district:'asc'}})
    const districts=districtRows.map(r=>r.district)

    return NextResponse.json({
      success: true,
      data: shaped,
      districts,
      count: shaped.length,
      total: matched,
      // Historical public flag: still no live location-specific sellable
      // stock or pickup reservation is offered. Supplier counts are private.
      locationInventoryTracked: false,
      locationInventoryMode: 'private_reconciled_snapshot',
      locationReservationsEnabled: false,
    })
  } catch (error) {
    console.error('Public warehouses GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
