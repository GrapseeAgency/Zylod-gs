import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { resolveSupplierProfile, SUPPLIER_PROFILE_REQUIRED } from '@/lib/supplier-scope'
import {commercialReportWindow} from '@/lib/commercial-report-window'
import {supplierPaidCommercialLines,summarizeSupplierCommercialLines,supplierCommercialLineScope} from '@/lib/supplier-commercial-report'

/** Recorded commercial activity, not recognized revenue. Optional explicit
 * placement-date report period; old omitted range keeps all-time overview. */
export async function GET(request: NextRequest) {
  try {
    const auth = await requireUserType(request, ['supplier', 'admin'])
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
    }

    const rl = checkRateLimit(request, 'supplier-analytics', 60, 60_000)
    if (!rl.ok) return rateLimitResponse(rl)

    const profile = await resolveSupplierProfile(auth.user)
    if (!profile) {
      return NextResponse.json(SUPPLIER_PROFILE_REQUIRED, { status: 403 })
    }

    if(profile.verificationStatus!=='approved')return NextResponse.json({code:'APPROVED_SUPPLIER_REQUIRED'},{status:403,headers:{'Cache-Control':'private, no-store'}})
    let window:ReturnType<typeof commercialReportWindow>
    try{window=commercialReportWindow(new URL(request.url).searchParams)}catch(e){return NextResponse.json({error:e instanceof Error?e.message:'Invalid report range'},{status:400})}
    const lines=await supplierPaidCommercialLines([profile.id],window.start,window.end)
    const report=summarizeSupplierCommercialLines(lines,window.chartDays)
    // ─── Restock-watch demand (Task 66): REAL active stockAlerts rows on this
    // supplier's products — the buyers explicitly waiting for goods to come
    // back. Variant watches (Task 65) count toward their product and their
    // pinned labels are listed. Products nobody waits on are not rows.
    // (stockAlerts carries no products relation — scope by product ids.)
    const supplierProducts = await db.products.findMany({
      where: { supplierId: profile.id },
      select: { id: true, name: true, stockQuantity: true, unit: true,bundleSize:true, isActive: true },
    })
    const demandProductMeta = new Map(supplierProducts.map((p) => [p.id, p]))
    const activeWatches = await db.stockAlerts.findMany({
      where: { status: 'active', productId: { in: supplierProducts.map((p) => p.id) } },
      select: { productId: true, variantId: true, variantLabel: true },
    })
    const demandMap = new Map<string, {
      productId: string; productName: string; stockQuantity: number; unit: string;bundleSize:number|null
      isActive: boolean; watchers: number; variantLabels: Set<string>
    }>()
    for (const w of activeWatches) {
      const meta = demandProductMeta.get(w.productId)
      if (!meta) continue
      const entry = demandMap.get(w.productId) || {
        productId: w.productId,
        productName: meta.name,
        stockQuantity: meta.stockQuantity,
        unit: meta.unit,bundleSize:meta.bundleSize,
        isActive: meta.isActive,
        watchers: 0,
        variantLabels: new Set<string>(),
      }
      entry.watchers += 1
      if (w.variantLabel) entry.variantLabels.add(w.variantLabel)
      demandMap.set(w.productId, entry)
    }
    const restockDemand = {
      totalWatchers: activeWatches.length,
      products: Array.from(demandMap.values())
        .sort((a, b) => b.watchers - a.watchers)
        .map((d) => ({
          productId: d.productId,
          productName: d.productName,
          stockQuantity: d.stockQuantity,
          unit: d.unit,bundleSize:d.bundleSize,
          isActive: d.isActive,
          watchers: d.watchers,
          variantLabels: Array.from(d.variantLabels),
        })),
    }

    return NextResponse.json({
      success: true,
      data: {
        ownerId:auth.user.id,supplierProfileId:profile.id,overview:report.overview,
        period:window.period,
        metricNotes:[supplierCommercialLineScope,'Quantities combine only equal immutable purchase bases. Legacy mixed unitsSold is a compatibility field, not a physical quantity. Unknown historical basis is not guessed. Restock watches describe current state, not the selected historical period.'],
        salesPerformance:report.salesPerformance,
        // No real traffic-attribution source exists.
        trafficSources: [],
        topProducts:report.products.slice(0,5),
        restockDemand,
      },
    },{headers:{'Cache-Control':'private, no-store'}})
  } catch (error) {
    console.error('Supplier analytics GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
