import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { withApiCache } from '@/lib/api-cache'
import {normalizeWholesaleNumber} from '@/lib/wholesale-search-query'
import {catalogSearchTerms} from '@/lib/catalog-search-aliases'

/* ─── Allowed sort fields (must exist in Prisma schema) ─── */
const ALLOWED_SORT_FIELDS = new Set([
  'createdAt', 'basePrice', 'name', 'soldCount', 'ratingAvg', 'reviewCount',
  'stockQuantity', 'moq', 'updatedAt',
])

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams
    const category = searchParams.get('category')
    const search = searchParams.get('search')
    const minRaw=searchParams.get('minPrice'),maxRaw=searchParams.get('maxPrice'),moqRaw=searchParams.get('moq')??searchParams.get('maxMoq')
    const minPrice=minRaw?.trim()?normalizeWholesaleNumber(minRaw):undefined
    const maxPrice=maxRaw?.trim()?normalizeWholesaleNumber(maxRaw):undefined
    const moq=moqRaw?.trim()?normalizeWholesaleNumber(moqRaw):undefined
    const certifications = searchParams.getAll('certification').map(s=>s.trim()).filter(Boolean).slice(0,10)
    const supplier = searchParams.get('supplier')
    const supplierId = searchParams.get('supplierId')
    const brand = searchParams.get('brand')
    const clearance = searchParams.get('clearance')
    const seasonal = searchParams.get('seasonal')
    const page = Math.max(1, parseInt(searchParams.get('page') || '1'))
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') || '20')))
    const sortBy = searchParams.get('sortBy') || 'createdAt'
    const sortOrder = searchParams.get('sortOrder') === 'asc' ? 'asc' : 'desc'

    // Validate sort field
    const safeSortBy = ALLOWED_SORT_FIELDS.has(sortBy) ? sortBy : 'createdAt'
    if ([[minRaw,minPrice],[maxRaw,maxPrice],[moqRaw,moq]].some(([raw,v])=>typeof raw==='string'&&!!raw.trim()&&v===undefined)) {
      return NextResponse.json({error:'Invalid price or minimum quantity filter'},{status:400})
    }

    // Results are not personalized in this handler, so the cache key is the
    // raw query string — identical listing requests hit memory instead of the DB.
    const { data: result } = await withApiCache(
      `products:list:${request.nextUrl.search}`,
      { ttlMs: 60_000, staleMs: 30 * 60_000 },
      async () => {
        const where: Record<string, unknown> = {
          isActive: true,
          isApproved: true,
        }

        if (category && category !== 'all') {
          const active = await db.categories.findMany({where:{isActive:true},select:{id:true,slug:true,parentId:true}})
          const root = active.find(c=>c.slug===category)
          const ids = new Set(root ? [root.id] : [])
          // Include real descendants, avoiding cycles in malformed category data.
          let changed = true
          while (changed) {
            changed = false
            for (const c of active) if(c.parentId && ids.has(c.parentId) && !ids.has(c.id)) { ids.add(c.id); changed=true }
          }
          where.categoryId = {in:[...ids]}
        }

        if (search) {
          const terms=catalogSearchTerms(search)
          if(terms.length)where.OR=terms.flatMap(term=>[
            {name:{contains:term}},{description:{contains:term}},
            {brand:{contains:term}},{sku:{contains:term}},
          ])
        }

        if (minPrice!==undefined || maxPrice!==undefined) {
          const priceFilter: Record<string, number> = {}
          if (minPrice!==undefined) priceFilter.gte = minPrice
          if (maxPrice!==undefined) priceFilter.lte = maxPrice
          where.basePrice = priceFilter
        }

        if (moq!==undefined) {
          where.moq = { lte: moq }
        }

        if (certifications.length) {
          where.AND = certifications.map(certName => ({
            certifications: {some:{certName:{contains:certName},OR:[{expiresAt:null},{expiresAt:{gte:new Date()}}]}}
          }))
        }
        if (supplier) {
          where.supplier = { companyName: { contains: supplier } }
        }

        if (supplierId) {
          where.supplierId = supplierId
        }

        if (brand) {
          where.brand = { equals: brand }
        }

        if (clearance === 'true') {
          where.isClearance = true
        }

        if (seasonal === 'true') {
          where.isSeasonal = true
        }

        const [total, products] = await Promise.all([
          db.products.count({ where }),
          db.products.findMany({
            where,
            include: {
              supplier: { select: { id: true, companyName: true, ratingAvg: true, verificationStatus: true } },
              category: { select: { id: true, name: true, slug: true } },
              images: { orderBy: { sortOrder: 'asc' } },
              priceTiers: { orderBy: { minQty: 'asc' } },
              variants: true,
            },
            orderBy: [{ [safeSortBy]: sortOrder }, { id: "asc" }],
            skip: (page - 1) * limit,
            take: limit,
          }),
        ])

        return {
          data: products,
          pagination: {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit),
          },
        }
      }
    )

    return NextResponse.json({ success: true, ...result })
  } catch (error) {
    console.error('Products list error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
