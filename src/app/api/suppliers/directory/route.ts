import { NextRequest, NextResponse } from 'next/server'
import type { Prisma } from '@prisma/client'
import { db } from '@/lib/db'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'

const pageSize = 20
function position(raw: string | null, query: string) {
  if (!raw) return null
  try {
    if (raw.length > 5000 || !/^[A-Za-z0-9_-]+$/.test(raw)) return false
    const [version, search, name, id] = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'))
    if (version !== 1 || search !== query || typeof name !== 'string' || typeof id !== 'string' || !id || id.length > 200) return false
    return { name, id }
  } catch { return false }
}

export async function GET(request: NextRequest) {
  const gate = checkRateLimit(request, 'public-verified-supplier-directory', 150, 60_000)
  if (!gate.ok) return rateLimitResponse(gate)
  const params = request.nextUrl.searchParams
  const q = (params.get('q') || '').trim()
  if (q.length > 160) return NextResponse.json({ error: 'Query too long.' }, { status: 400 })
  const after = position(params.get('after'), q)
  if (after === false) return NextResponse.json({ error: 'This position does not match the search.' }, { status: 400 })
  const scope: Prisma.supplierProfilesWhereInput = {
    verificationStatus: 'approved', user: { accountStatus: 'active' },
    ...(q ? { OR: [{ companyName: { contains: q } }, { warehouseAddress: { is: { OR: [
      { city: { contains: q } }, { district: { contains: q } },
    ] } } }] } : {}),
  }
  const keyset: Prisma.supplierProfilesWhereInput = after ? { OR: [
    { companyName: { gt: after.name } }, { companyName: after.name, id: { gt: after.id } },
  ] } : {}
  try {
    const data = await db.$transaction(async tx => {
      const total = await tx.supplierProfiles.count({ where: scope })
      const batch = await tx.supplierProfiles.findMany({
        where: { AND: [scope, keyset] }, orderBy: [{ companyName: 'asc' }, { id: 'asc' }], take: pageSize+1,
        select: { id: true, companyName: true, warehouseAddress: { select: { city: true, district: true } },
          _count: { select: { products: { where: { isActive: true, isApproved: true } } } } },
      })
      const page = batch.slice(0, pageSize), last = page.at(-1)
      // Review records, not legacy profile caches. Aggregate only this page's sellers.
      const stats = page.length ? await tx.supplierReviews.groupBy({ by: ['supplierId'],
        where: { supplierId: { in: page.map(s => s.id) } }, _avg: { rating: true }, _count: { _all: true } }) : []
      const ratings = new Map(stats.map(s => [s.supplierId, s]))
      return { total, nextCursor: last && batch.length > pageSize
        ? Buffer.from(JSON.stringify([1, q, last.companyName, last.id])).toString('base64url') : null,
        items: page.map(s => ({ id: s.id, companyName: s.companyName, city: s.warehouseAddress?.city || '',
          district: s.warehouseAddress?.district || '', productCount: s._count.products,
          rating: ratings.get(s.id)?._avg.rating ?? null, reviewCount: ratings.get(s.id)?._count._all ?? 0 })) }
    })
    return NextResponse.json({ success: true, data }, { headers: { 'Cache-Control': 'no-store' } })
  } catch { return NextResponse.json({ error: 'Supplier directory unavailable.' }, { status: 503 }) }
}
