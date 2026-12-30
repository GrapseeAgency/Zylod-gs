import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import {publicCategoryBranch,CategoryFilterMismatch} from '@/lib/public-category-directory'
import { withApiCache } from '@/lib/api-cache'
import {normalizeWholesaleNumber} from '@/lib/wholesale-search-query'
import {exactOptionSkuMatch,exactOptionSkuSpellings} from '@/lib/public-option-sku'
import {catalogSearchTerms} from '@/lib/catalog-search-aliases'

/* ─── Allowed sort fields (must exist in Prisma schema) ─── */
const ALLOWED_SORT_FIELDS = new Set([
  'createdAt', 'basePrice', 'name', 'soldCount', 'ratingAvg', 'reviewCount',
  'stockQuantity', 'moq', 'updatedAt',
])

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams
    const rawCategory=searchParams.get('category')?.trim()
    const category=rawCategory&&rawCategory!=='all'?rawCategory:null
    const categoryId=searchParams.get('categoryId')?.trim()??null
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
    const load=async()=>{
        const where: Record<string, unknown> = {
          isActive: true,
          isApproved: true,
        }

        if(category || categoryId!==null) {
          where.categoryId={in:await publicCategoryBranch(category,categoryId)}
        }

        if (search) {
          const terms=catalogSearchTerms(search)
          const spellings=await exactOptionSkuSpellings(search)
          if(terms.length)where.OR=[...terms.flatMap(term=>[
            {name:{contains:term}},{description:{contains:term}},
            {brand:{contains:term}},{sku:{contains:term}},
          ]),...(spellings.length?[{variants:{some:{sku:{in:spellings}}}}]:[])]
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
          const now=new Date()
          where.AND = certifications.map(certName => ({
            certifications: {some:{certName:{contains:certName},issuedAt:{lte:now},OR:[{expiresAt:null},{expiresAt:{gt:now}}]}}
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
          data: search ? products.map(p=>({...p,optionSkuMatch:exactOptionSkuMatch(search,p)})) : products,
          pagination: {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit),
          },
        }
      }
    // A selected category is resolved against the current active ancestry, not a stale
    // directory snapshot or an old slug that has been reassigned to a different ID.
    const result=category||categoryId!==null||certifications.length ? await load() :
      (await withApiCache(`products:list:${request.nextUrl.search}`,{ttlMs:60_000,staleMs:30*60_000},load)).data

    return NextResponse.json({ success: true, ...result })
  } catch (error) {
    if(error instanceof CategoryFilterMismatch)return NextResponse.json({error:'Invalid category ID or mismatched category slug and ID.'},{status:400})
    console.error('Products list error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
