import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { createHash } from 'node:crypto'
import { checkoutTransaction, isCheckoutBusy } from '@/lib/checkout-write'
import { rfqSku, type RfqSku } from '@/lib/rfq-offer'
import { parseFiledQueryContext, queryReplyHistory, replyHistoryInclude, replyWindow } from '@/lib/private-query-history'
import { privateInquiryPage } from '@/lib/private-inquiry-page'
import { positivePageParam } from '@/lib/procurement-history-page'
import { PrivateQueryError, privateQueryError, recordQueryNotice, publishQueryNotice } from '@/lib/private-query-write'
import { broadcastToRoom } from '@/lib/realtime-broadcast'

/**
 * THE BUYER→SELLER QUERY RAIL (Task 146) — the writer half the queries
 * inbox always lacked. The reader (/api/supplier/queries) and the reply
 * (/api/supplier/queries/[id]) existed since Tasks 121/133, but NO buyer
 * path ever created a row: the seller's Queries inbox was a permanently
 * empty surface. This rail closes the circuit.
 *
 * POST /api/queries — a signed-in BUYER files pre_order / custom_request /
 * complaint questions to a real store. 'product_question' is refused with
 * a pointer to the product's own Q&A rail (Task 93) — one question, one
 * home. The target supplier is resolved SERVER-SIDE: by productId (the
 * product's OWN store, the id-space rule — products.supplierId IS the
 * supplierProfiles id) or by supplierId directly; when both are sent they
 * must agree. The supplier is told (durable notification + live
 * seller:<id> tap) and the filing is audited.
 *
 * GET /api/queries — the buyer's OWN filings newest-first, replies included,
 * so the buyer can actually read the answer they were notified about.
 */

const QueryCreateSchema = z
  .object({
    productId: z.string().trim().min(1).max(64).optional(),
    supplierId: z.string().trim().min(1).max(64).optional(),
    queryType: z.enum(['pre_order', 'custom_request', 'complaint']),
    subject: z.string().trim().min(3).max(160),
    message: z.string().trim().min(5).max(2000),
  })
  .strict()
  .refine((v) => v.productId || v.supplierId, { message: 'A store or a product is required' })

export async function POST(request: NextRequest) {
  const auth = await requireUserType(request, ['buyer'])
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
  }

  const rl = checkRateLimit(request, 'buyer-query-create', 5, 60 * 1000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const parsed = QueryCreateSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      const flat = parsed.error.issues[0]
      return NextResponse.json({ error: flat?.message || 'Invalid query' }, { status: 400 })
    }
    const { productId, supplierId, queryType, subject, message } = parsed.data

    const buyerId = auth.user.id
    const requestKey = request.headers.get('Idempotency-Key') || null
    if (requestKey && !/^[A-Za-z0-9_-]{16,100}$/.test(requestKey)) return NextResponse.json({ error: 'Invalid inquiry retry key.' }, { status: 400 })
    const requestHash = requestKey ? createHash('sha256').update(JSON.stringify(parsed.data)).digest('hex') : null
    const known = async () => requestKey ? db.sellerCustomerQueries.findUnique({
      where: { buyerId_requestKey: { buyerId, requestKey } }, select: { id: true, status: true, requestHash: true },
    }) : null
    const response = (row: { id: string; status: string }, replayed: boolean) =>
      NextResponse.json({ success: true, data: { id: row.id, status: row.status }, message: replayed ? 'Existing query retrieved.' : 'Query filed — the seller has been notified.' },
        { status: replayed ? 200 : 201 })
    const earlier = await known()
    if (earlier) {
      if (earlier.requestHash !== requestHash) throw new PrivateQueryError('This inquiry retry key belongs to a different question.')
      return response(earlier, true)
    }
    try {
      const result = await checkoutTransaction(true, async tx => {
        const existing = requestKey ? await tx.sellerCustomerQueries.findUnique({
          where: { buyerId_requestKey: { buyerId, requestKey } }, select: { id: true, status: true, requestHash: true },
        }) : null
        if (existing) {
          if (existing.requestHash !== requestHash) throw new PrivateQueryError('This inquiry retry key belongs to a different question.')
          return { row: existing, notice: null, targetSupplierId: null, replayed: true }
        }
        let targetSupplierId = supplierId, filedProduct: RfqSku | null = null
        if (productId) {
          const product = await tx.products.findUnique({ where: { id: productId },
            select: { id: true, supplierId: true, isActive: true, isApproved: true, name: true, sku: true, unit: true, bundleSize: true } })
          if (!product || !product.isActive || !product.isApproved) throw new PrivateQueryError('Product not found', 404)
          if (supplierId && supplierId !== product.supplierId) throw new PrivateQueryError("That store does not own this product — the question goes to the product's own seller", 400)
          targetSupplierId = product.supplierId
          filedProduct = rfqSku(product)
          if (!filedProduct) throw new PrivateQueryError('The product purchase basis must be clarified before linking this inquiry.')
        }
        if (!targetSupplierId) throw new PrivateQueryError('A store or a product is required', 400)
        const supplier = await tx.supplierProfiles.findUnique({ where: { id: targetSupplierId }, select: { id: true, companyName: true, userId: true } })
        if (!supplier) throw new PrivateQueryError('Store not found', 404)
        const requestSnapshot = JSON.stringify({ version: 1, product: filedProduct, supplierName: supplier.companyName })
        const row = await tx.sellerCustomerQueries.create({ data: {
          supplierId: targetSupplierId, buyerId, productId: productId ?? null, queryType, subject, message, status: 'open',
          requestKey, requestHash, requestSnapshot,
        } })
        await tx.auditLogs.create({ data: { actorId: buyerId, action: 'buyer_query_created', entityType: 'sellerCustomerQueries', entityId: row.id,
          metadata: JSON.stringify({ supplierId: targetSupplierId, queryType, subject, productId: productId ?? null, filedProduct }) } })
        const notice = await recordQueryNotice(tx, { userId: supplier.userId, title: `New ${queryType.replace('_', ' ')} from a buyer`,
          body: `"${subject}" — open your Queries inbox to reply.`, relatedEntityId: row.id })
        return { row, notice, targetSupplierId, replayed: false }
      })
      if (result.notice && result.targetSupplierId) {
        publishQueryNotice(result.notice)
        void broadcastToRoom(`seller:${result.targetSupplierId}`, 'query:new', { queryId: result.row.id, queryType })
      }
      return response(result.row, result.replayed)
    } catch (error) {
      if (requestKey && (isCheckoutBusy(error) || (typeof error === 'object' && error && 'code' in error && error.code === 'P2002'))) {
        const committed = await known()
        if (committed) {
          if (committed.requestHash !== requestHash) throw new PrivateQueryError('This inquiry retry key belongs to a different question.')
          return response(committed, true)
        }
      }
      throw error
    }
  } catch (error) {
    const known = privateQueryError(error)
    if (known) return known
    console.error('Buyer query POST error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function GET(request: NextRequest) {
  const auth = await requireUserType(request, ['buyer'])
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
  }

  const rl = checkRateLimit(request, 'buyer-query-list', 60, 60 * 1000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const queryId = request.nextUrl.searchParams.get('queryId')
    const replyPage = queryId ? positivePageParam(request.nextUrl.searchParams.get('replyPage'), 1, 40_000_000) : 1
    const buyerId = auth.user.id
    const found = await db.$transaction(async tx => {
      const window = queryId ? null : await privateInquiryPage(tx, request.nextUrl.searchParams, { buyerId })
      if (!queryId && !window) return null
      const rows = await tx.sellerCustomerQueries.findMany({
        where: { buyerId, ...(queryId ? { id: queryId } : { id: { in: window!.ids } }) },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        include: {
          supplier: { select: { companyName: true } },
          replies: { ...replyHistoryInclude, skip: (replyPage - 1) * replyWindow },
          _count: { select: { replies: true } },
        },
      })
      return { rows, pagination: window?.pagination }
    }, { maxWait: 5000, timeout: 10000 })
    if (!found) return NextResponse.json({ error: 'This inquiry history position no longer matches. Restart from the first page.' }, { status: 400 })
    const { rows } = found
    const productIds = rows.map((r) => r.productId).filter(Boolean) as string[]
    const productRows = productIds.length
      ? await db.products.findMany({ where: { id: { in: productIds } }, select: { id: true, name: true } })
      : []
    const productMap = new Map(productRows.map((p) => [p.id, p]))

    return NextResponse.json({
      success: true,
      ...(found.pagination ? { pagination: found.pagination } : {}),
      data: {
        queries: rows.map((r) => {
          const filed = parseFiledQueryContext(r.requestSnapshot)
          return {
          id: r.id,
          queryType: r.queryType,
          subject: r.subject,
          message: r.message,
          status: r.status,
          replyMessage: r.replyMessage,
          repliedAt: r.repliedAt,
          createdAt: r.createdAt,
          supplierName: filed?.supplierName ?? r.supplier?.companyName ?? null,
          product: filed?.product ? { id: filed.product.productId, name: filed.product.productName } : r.productId ? productMap.get(r.productId) ?? null : null,
          filedProduct: filed?.product ?? null,
          productEvidence: filed ? filed.product ? 'filing_snapshot' : 'store_only' : r.productId ? 'legacy_live_unverified' : 'legacy_unknown',
          ...queryReplyHistory(r, replyPage),
        } }),
      },
    })
  } catch (error) {
    console.error('Buyer queries GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
