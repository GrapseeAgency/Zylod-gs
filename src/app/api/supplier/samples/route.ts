import type { Prisma } from '@prisma/client'
import { serviceHistoryRequested, serviceRequestHistoryPage, serviceHistoryRows, type ServiceHistoryWindow } from '@/lib/service-request-history'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { resolveSupplierProfile, SUPPLIER_PROFILE_REQUIRED } from '@/lib/supplier-scope'
import { parseSampleItem, sampleValueStatus, sampleValueEvidence } from '@/lib/sample-request-terms'
import { parseAddressSnapshot } from '@/lib/addresses'

/**
 * GET /api/supplier/samples — the SELLER side of the sample rail (Task 90):
 * every sample request for the signed-in supplier's products, newest first.
 *
 * 401-first (authenticateRequest), then the supplier-profile resolution
 * (403 SUPPLIER_PROFILE_REQUIRED — the same shape every seller rail uses),
 * then 'supplier-samples-list' 60/min. Scope comes from the REAL profile id
 * (sampleOrders.supplierId) — a supplier can never see another seller's
 * requests. Rows embed the product, the buyer's real display name, and the
 * shipping address from the immutable creation snapshot (honestly flagged
 * fromSnapshot:true whenever the original snapshot exists; there is no
 * live-address preference here because the address book
 * belongs to the buyer, not to the supplier reading it).
 */
export async function GET(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
  }

  const profile = await resolveSupplierProfile(auth.user)
  if (!profile) {
    return NextResponse.json(SUPPLIER_PROFILE_REQUIRED, { status: 403 })
  }

  const rl = checkRateLimit(request, 'supplier-samples-list', 60, 60 * 1000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const query=request.nextUrl.searchParams
    const read=async(client:Prisma.TransactionClient,window:ServiceHistoryWindow|null)=>{
      const loaded = await client.sampleOrders.findMany({
        where: { supplierId: profile.id,...(window?{id:{in:window.ids}}:{}) },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        include: {
          product: {
            select: { id: true, name: true, slug: true, thumbnailUrl: true, unit: true, basePrice: true },
          },
          buyer: {
            select: { buyerProfile: { select: { fullName: true } } },
          },
        },
      })

      const rows=serviceHistoryRows(window,loaded)
      const samples = rows.map((s) => {
        const snapshot = parseAddressSnapshot(s.shippingAddressSnapshot)
        const requestedItem = parseSampleItem(s.requestedItemSnapshot)
        return {
          id: s.id,
          quantity: s.quantity,
          status: s.status,
          samplePrice: s.samplePrice,
          declaredValueStatus: sampleValueStatus(s),
          valueDeclarationEvidence: sampleValueEvidence(s),
          valueDeclaredAt: s.valueDeclaredAt,
          requestedItem,
          itemEvidence: requestedItem ? 'request_snapshot' : 'legacy_unknown',
          createdAt: s.createdAt,
          updatedAt: s.updatedAt,
          product: s.product
            ? {
                id: s.product.id,
                name: requestedItem?.productName ?? s.product.name,
                slug: s.product.slug,
                thumbnail: s.product.thumbnailUrl,
                unit: requestedItem?.unit ?? s.product.unit,
                basePrice: s.product.basePrice,
              }
            : null,
          buyerName: s.buyer?.buyerProfile?.fullName ?? null,
          shippingAddress: snapshot,
          fromSnapshot: Boolean(snapshot),
          addressEvidence: snapshot ? 'request_snapshot' : 'not_recorded',
        }
      })

      // Bounded/filter results never masquerade as the full seller registry.
      const groups=window?await client.sampleOrders.groupBy({by:['status'],where:{supplierId:profile.id},_count:{id:true}}):null
      const count=(status:string)=>groups?(groups.find(g=>g.status===status)?._count.id??0):samples.filter(s=>s.status===status).length
      const stats={total:groups?groups.reduce((total,g)=>total+g._count.id,0):samples.length,
        requested:count('requested'),shipped:count('shipped'),delivered:count('delivered'),cancelled:count('cancelled')}

      return NextResponse.json({success:true,data:{samples,stats},...(window?{pagination:window.pagination}:{})})
    }
    if(!serviceHistoryRequested(query,'supplier_sample'))return await read(db,null)
    return await db.$transaction(async tx=>{
      const window=await serviceRequestHistoryPage(tx,'supplier_sample',profile.id,query)
      if(!window)return NextResponse.json({error:'Sample history position changed; start a new page.'},{status:400})
      return read(tx,window)
    })
  } catch (err) {
    console.error('GET /api/supplier/samples error:', err)
    return NextResponse.json({ error: 'Failed to load sample requests' }, { status: 500 })
  }
}
