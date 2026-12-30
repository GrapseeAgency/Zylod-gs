import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { catalogCardTerms } from '@/lib/search-listing-terms'
import {exactOptionSkuMatch,exactOptionSkuSpellings} from '@/lib/public-option-sku'
import {catalogSearchTerms} from '@/lib/catalog-search-aliases'

/**
 * GET /api/search/suggestions?q=...
 * Live typeahead suggestions from real DB entities:
 *   - products (name/brand/sku contains)
 *   - categories (name contains)
 *   - suppliers (company name contains)
 *   - fallbackSuggestions: popular/trending searches related to the query
 */
export async function GET(request: NextRequest) {
  try {
    const q = (request.nextUrl.searchParams.get('q') || '').trim().slice(0, 100)
    const requestedLimit=Number(request.nextUrl.searchParams.get('limit') || 8)
    const limit=Number.isSafeInteger(requestedLimit)?Math.min(8,Math.max(1,requestedLimit)):8

    if (!q) {
      return NextResponse.json({ success: true, data: { products: [], categories: [], suppliers: [], fallbackSuggestions: [] } })
    }

    const contains = { contains: q }
    const terms=catalogSearchTerms(q),spellings=await exactOptionSkuSpellings(q)

    const [products, categories, suppliers, popular] = await Promise.all([
      db.products.findMany({
        where: {
          isActive: true, isApproved: true,
          OR: [...terms.flatMap(term=>[{name:{contains:term}},{brand:{contains:term}},{sku:{contains:term}}]),...(spellings.length?[{variants:{some:{sku:{in:spellings}}}}]:[])],
        },
        select: {
          id: true, name: true, sku:true, basePrice: true, thumbnailUrl: true,
          currency:true,unit:true,bundleSize:true,moq:true,maxOrderQty:true,stockQuantity:true,
          priceTiers:{orderBy:{minQty:'desc'},select:{minQty:true,maxQty:true,pricePerUnit:true}},
          variants:{select:{id:true,sku:true,variantName:true,variantValue:true,stockQuantity:true,priceOverride:true}},
          category: { select: { name: true } },
        },
        orderBy: [{soldCount:'desc'},{id:'asc'}],
        take: limit,
      }),
      db.categories.findMany({
        where: { isActive:true, OR: terms.flatMap(term=>[{name:{contains:term}},{slug:{contains:term}}]) },
        select: { id: true, name: true, slug: true },
        take: 4,
      }),
      db.supplierProfiles.findMany({
        where: { companyName: contains },
        select: { id: true, companyName: true, ratingAvg: true },
        take: 4,
      }),
      db.popularSearches.findMany({
        where: { query: contains },
        orderBy: [{ trendingScore: 'desc' }, { searchCount: 'desc' }],
        select: { query: true },
        take: limit,
      }),
    ])

    // Top product-name completions when nothing else matches
    let fallbackSuggestions = popular.map(p => p.query)
    if (fallbackSuggestions.length === 0 && products.length === 0 && categories.length === 0 && suppliers.length === 0) {
      const anyProducts = await db.products.findMany({
        where: { isActive: true, isApproved: true },
        orderBy: [{soldCount:'desc'},{id:'asc'}],
        select: { name: true },
        take: limit,
      })
      fallbackSuggestions = anyProducts.map(p => p.name.split(' - ')[0])
    }

    return NextResponse.json({
      success: true,
      data: {
        products: products.map(p => {
          const optionSkuMatch=exactOptionSkuMatch(q,p)
          return {
          id: p.id,
          name: p.name,
          basePrice: p.basePrice, // existing listing metadata; not an eligible purchase quotation
          currency:p.currency,unit:p.unit,bundleSize:p.bundleSize,moq:p.moq,
          requiresVariant:p.variants.length>0,optionSkuMatch,purchaseTerms:optionSkuMatch ? optionSkuMatch.purchaseTerms : catalogCardTerms(p),
          thumbnailUrl: p.thumbnailUrl,
          category: p.category,
        }}),
        categories,
        suppliers,
        fallbackSuggestions,
      },
    })
  } catch (error) {
    console.error('Search suggestions error:', error)
    return NextResponse.json({ error: 'Failed to load suggestions' }, { status: 500 })
  }
}
