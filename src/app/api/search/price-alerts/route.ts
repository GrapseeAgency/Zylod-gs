import { watchBasis } from '@/lib/price-watch-basis'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { exactPurchaseQuantity } from '@/lib/purchase-quantity'
import { readPurchaseInputJson } from '@/lib/purchase-input-json'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'

/**
 * GET /api/search/price-alerts
 * Lists price alerts for the user, calculating currentBestPrice from matching products in DB.
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request)
    const userId = auth.authenticated && auth.user ? auth.user.id : null

    // Get search filters saved with alert config
    const alerts = await db.searchFilters.findMany({
      where: userId ? {
        userId,
        name: { startsWith: '[ALERT]' }
      } : {
        name: { startsWith: '[ALERT]' },
        isDefault: true
      },
      orderBy: { createdAt: 'desc' }
    })

    const data = await Promise.all(
      alerts.map(async (alert) => {
        let config: Record<string,unknown> = {}
        try { const parsed=JSON.parse(alert.filterConfig);if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))config=parsed } catch {}
        const query = typeof config.query==='string' && config.query.trim() ? config.query.trim() : alert.name.slice('[ALERT]'.length).trim()
        const targetPrice = exactPurchaseQuantity(config.targetPrice)
        // A search watch is a saved BDT listing-price comparison, not a confirmed
        // stock, variant, tier, delivery or dispatched-notice guarantee. Return the
        // purchasing basis of the first actual match; never price an empty result.
        const where={isActive:true,isApproved:true,currency:'BDT',OR:[
          {name:{contains:query}},{description:{contains:query}},{brand:{contains:query}},
        ]}
        const [match,matchCount]=query?await db.$transaction([
          db.products.findFirst({where,orderBy:[{basePrice:'asc'},{id:'asc'}],
            select:{id:true,name:true,basePrice:true,unit:true,bundleSize:true,moq:true}}),
          db.products.count({where}),
        ]):[null,0] as const
        const basis=watchBasis(match)
        const currentBestPrice=match?.basePrice??null
        return {
          id: alert.id, query,targetPrice,currentBestPrice,
          bestListing:match?{id:match.id,name:match.name,unit:basis?.unit??null,
            baseUnit:basis?.baseUnit??null,bundleSize:basis?.bundleSize??null,moq:match.moq}:null,
          targetReached:currentBestPrice!==null&&targetPrice!==null?currentBestPrice<=targetPrice:null,
          currency:'BDT',isActive:config.isActive!==false,matchCount,
          createdAt: alert.createdAt.toISOString()
        }
      })
    )

    return NextResponse.json({
      success: true,
      data
    })
  } catch (error) {
    console.error('Price alerts GET error:', error)
    return NextResponse.json({ error: 'Failed to load price alerts' }, { status: 500 })
  }
}

/**
 * POST /api/search/price-alerts
 * Creates a price alert backed by searchFilters table
 */
export async function POST(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request)
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    }

    const rl = checkRateLimit(request, 'search-price-alerts-create', 10, 60000)

    if (!rl.ok) return rateLimitResponse(rl)


    const raw=await readPurchaseInputJson(request).catch(()=>null)
    const query=typeof raw?.body?.query==='string'?raw.body.query.trim():''
    const targetPrice=exactPurchaseQuantity(raw?.alertTargetPrice)
    if (!query || targetPrice===null) {
      return NextResponse.json({error:'Enter a search term and a positive BDT target with up to two decimal places.'},{status:400})
    }

    const alert = await db.searchFilters.create({
      data: {
        userId: auth.user.id,
        name: `[ALERT] ${query.trim()}`,
        filterConfig: JSON.stringify({
          query: query.trim(),
          targetPrice,
          isActive: true
        }),
        isDefault: false
      }
    })

    return NextResponse.json({
      success: true,
      data: alert
    })
  } catch (error) {
    console.error('Price alerts POST error:', error)
    return NextResponse.json({ error: 'Failed to create price alert' }, { status: 500 })
  }
}
