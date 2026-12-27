import { Prisma } from '@prisma/client'
import { rfqOpportunityPage } from '@/lib/rfq-opportunity-page'
import { rfqSubmissionWindow } from '@/lib/rfq-submission-window'
import { basketItemView } from '@/lib/rfq-basket'
import { NextRequest, NextResponse } from 'next/server'
import { parseRequestedSku, parseRfqOffer } from '@/lib/rfq-offer'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { resolveSupplierProfile, SUPPLIER_PROFILE_REQUIRED } from '@/lib/supplier-scope'

/**
 * Seller RFQ inbox — list API (Task 51-d, the severed chain's read side).
 *
 * Buyers create requests via POST /api/rfq (rfqRequests + rfqItems rows).
 * Sellers until now had NO way to see them.
 *
 * LINKAGE DECISION (schema evidence): the rfqRequests model has NO supplierId
 * column and no targeting table (its only relation edges are buyer→users,
 * items→rfqItems, quotes→rfqQuotes). RFQs are therefore MARKETPLACE-OPEN:
 * any supplier may see open requests and quote on them. The categorySlug
 * column exists but is a buyer-supplied free-text-ish slug, not supplier
 * targeting — it is returned on each row so sellers can self-filter.
 *
 * Contract:
 *  - requireUserType(['supplier','admin']) → 401 FIRST, then 60/min rate limit.
 *  - Suppliers resolve their real profile via resolveSupplierProfile — none →
 *    403 SUPPLIER_PROFILE_REQUIRED (the lib's documented convention). Admin
 *    bypasses as trusted role.
 *  - Supplier default: accepting submissions (open or quoted, within the
 *    deadline and seller/own-quote scope). Explicit stored status views remain.
 *    ?status=<value|all> filters; ?all=true (ADMIN ONLY) ignores the status
 *    filter and returns everything.
 *  - ?q= title search (contains — SQLite LIKE, ASCII case-insensitive).
 *  - ?page/?limit pagination (limit clamped 1..100) + real total.
 *  - Buyer identity is LIMITED to buyerProfiles.fullName (privacy rule from
 *    Task 50) — never email/phone/address. buyerId cuids are not exposed.
 */

const READ_LIMIT = { limit: 60, windowMs: 60_000 }

/** The exact status values the rfqRequests schema documents. */
const RFQ_STATUSES = ['open', 'quoted', 'awarded', 'closed', 'expired'] as const

export async function GET(request: NextRequest) {
  // AUTH FIRST — 401 before any rate limiting or param validation.
  const auth = await requireUserType(request, ['supplier', 'admin'])
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: auth.error || 'Supplier authentication required' }, { status: 401 })
  }

  // Rate limit AFTER auth — 60 reads per minute per client.
  const rl = checkRateLimit(request, 'supplier-rfq-list', READ_LIMIT.limit, READ_LIMIT.windowMs)
  if (!rl.ok) return rateLimitResponse(rl)

  const isAdmin = auth.user.userType === 'admin'
  let supplierScope:string|null=null
  if (!isAdmin) {
    const profile = await resolveSupplierProfile(auth.user)
    supplierScope=profile?.id??null
    if (!profile) {
      return NextResponse.json(SUPPLIER_PROFILE_REQUIRED, { status: 403 })
    }
  }

  try {
    const { searchParams } = request.nextUrl

    const page = Math.max(1, Math.floor(Number(searchParams.get('page') || 1)) || 1)
    const limit = Math.min(100, Math.max(1, Math.floor(Number(searchParams.get('limit') || 20)) || 20))
    const skip = (page - 1) * limit

    // Status filter — validated against the REAL schema values.
    const allParam = searchParams.get('all') === 'true' && isAdmin
    const statusParam = searchParams.get('status') || ''
    const accepting=!isAdmin&&(!statusParam||statusParam==='accepting')
    let statusFilter: string | null = 'open'
    if (allParam) {
      statusFilter = null // admin ?all=true sees everything
    } else if (statusParam) {
      if (statusParam === 'all' || (statusParam==='accepting'&&accepting)) {
        statusFilter = null
      } else if (!(RFQ_STATUSES as readonly string[]).includes(statusParam)) {
        return NextResponse.json(
          { error: `Invalid status. Allowed values: ${RFQ_STATUSES.join(' | ')} | all | accepting (supplier)` },
          { status: 400 }
        )
      } else {
        statusFilter = statusParam
      }
    }

    const q = (searchParams.get('q') || '').trim()

    const where: Record<string, unknown> = {}
    const needsRevision=searchParams.get('needsRevision')==='true'
    if(needsRevision && !supplierScope)return NextResponse.json({error:'This work queue is for a quoting supplier.'},{status:400})
    if(needsRevision){
      where.status='quoted'
      where.quotes={some:{supplierId:supplierScope,status:'pending',revisionRequests:{some:{status:'pending'}}}}
    }else if (statusFilter) where.status = statusFilter
    if (q) where.title = { contains: q }

    const now=new Date()
    const include={items:true,_count:{select:{quotes:true}},buyer:{select:{buyerProfile:{select:{fullName:true}}}}} as const
    const orderBy=[{createdAt:'desc'},{id:'desc'}] satisfies Prisma.rfqRequestsOrderByWithRelationInput[]
    const [rfqs,total]=accepting&&!needsRevision&&supplierScope
      ? await db.$transaction(async tx=>{
          const page=await rfqOpportunityPage(tx,supplierScope,q,limit,skip,now)
          const rows=await tx.rfqRequests.findMany({where:{id:{in:page.ids}},orderBy,include})
          return [rows,page.total] as const
        },{maxWait:5000,timeout:10000})
      : await Promise.all([
          db.rfqRequests.findMany({where,orderBy,skip,take:limit,include}),
          db.rfqRequests.count({where}),
        ])

    const data = rfqs.map((r) => ({
      id: r.id,
      title: r.title,
      description: r.description,
      categorySlug: r.categorySlug,
      productId:r.productId,
      requestedVariantId:r.requestedVariantId,
      requestedSku:parseRequestedSku(r.requestedSkuSnapshot),
      quantity: r.quantity,
      unit: r.unit,
      targetPrice: r.targetPrice,
      deliveryCity: r.deliveryCity,
      deadline: r.deadline,
      status: r.status,
      submissionWindow:rfqSubmissionWindow(r.status,r.deadline,now),
      itemCount: r.items.length,
      quoteCount: r._count.quotes,
      // PRIVACY: display name only — the users row's email/phone never cross this boundary.
      buyer: { displayName: r.buyer?.buyerProfile?.fullName ?? null },
      requestMode:r.requestMode,items:r.items.map(basketItemView),
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }))

    return NextResponse.json({
      success: true,
      data,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    })
  } catch (error) {
    console.error('Supplier RFQ list error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
