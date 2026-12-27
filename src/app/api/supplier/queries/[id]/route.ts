import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'
import { resolveSupplierProfile, SUPPLIER_PROFILE_REQUIRED } from '@/lib/supplier-scope'
import { checkoutTransaction } from '@/lib/checkout-write'
import { appendQueryReply, queryReplyHistory, replyHistoryInclude, replyWindow, publicPrivateQuery } from '@/lib/private-query-history'
import { positivePageParam } from '@/lib/procurement-history-page'
import { PrivateQueryError, privateQueryError, recordQueryNotice, publishQueryNotice } from '@/lib/private-query-write'

/* Ownership scoping (Task 50-b): every method resolves the session's
 * supplierProfile and only touches rows where supplierId matches. A foreign
 * or unknown id gets the same 404 — no existence leak. */

const QUERY_STATUSES = ['open', 'replied', 'resolved', 'closed'] as const

const patchQuerySchema = z.object({
  replyMessage: z.string().trim().min(1, 'Reply message cannot be empty').max(2000).optional(),
  status: z.enum(QUERY_STATUSES).optional(),
})

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireUserType(request, ['supplier', 'admin'])
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
    }
    const profile = await resolveSupplierProfile(auth.user)
    if (!profile) {
      return NextResponse.json(SUPPLIER_PROFILE_REQUIRED, { status: 403 })
    }

    const { id } = await params
    // NOTE: sellerCustomerQueries has NO Prisma relation to users/products
    // (only plain FK strings) — buyer + product names resolved explicitly.
    const replyPage = positivePageParam(request.nextUrl.searchParams.get('replyPage'), 1, 40_000_000)
    const query = await db.sellerCustomerQueries.findFirst({
      where: { id, supplierId: profile.id },
      include: { replies: { ...replyHistoryInclude, skip: (replyPage - 1) * replyWindow }, _count: { select: { replies: true } } },
    })
    if (!query) {
      return NextResponse.json({ error: 'Query not found' }, { status: 404 })
    }

    const [buyer, product] = await Promise.all([
      db.users.findUnique({
        where: { id: query.buyerId },
        select: { buyerProfile: { select: { fullName: true, businessName: true } } },
      }),
      query.productId
        ? db.products.findUnique({ where: { id: query.productId }, select: { id: true, name: true } })
        : Promise.resolve(null),
    ])

    return NextResponse.json({
      success: true,
      data: {
        ...publicPrivateQuery(query),
        ...queryReplyHistory(query, replyPage),
        buyerName:
          buyer?.buyerProfile?.businessName ||
          buyer?.buyerProfile?.fullName ||
          'Anonymous buyer',
        productName: publicPrivateQuery(query).filedProduct?.productName ?? product?.name ?? null,
      },
    })
  } catch (error) {
    console.error('Customer query GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireUserType(request, ['supplier', 'admin'])
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
    }
    const rl = checkRateLimit(request, 'supplier-queries-patch', 30, 60000)
    if (!rl.ok) return rateLimitResponse(rl)

    const profile = await resolveSupplierProfile(auth.user)
    if (!profile) {
      return NextResponse.json(SUPPLIER_PROFILE_REQUIRED, { status: 403 })
    }

    const parsed = patchQuerySchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid payload' },
        { status: 400 }
      )
    }
    const body = parsed.data

    // Task 133: an empty PATCH is refused — a no-op that used to 200 AND
    // write an auditLogs row claiming an update happened (a fake event).
    if (body.replyMessage === undefined && body.status === undefined) {
      return NextResponse.json(
        { error: 'Nothing to update — send replyMessage and/or status.' },
        { status: 400 }
      )
    }

    const { id } = await params
    const actorId = auth.user.id
    const result = await checkoutTransaction(true, async tx => {
      const existing = await tx.sellerCustomerQueries.findFirst({ where: { id, supplierId: profile.id } })
      if (!existing) throw new PrivateQueryError('Query not found', 404)
      const nextStatus = body.status ?? (body.replyMessage !== undefined ? 'replied' : existing.status)
      const newMessage = body.replyMessage ?? existing.replyMessage
      if (nextStatus === 'replied' && !newMessage?.trim()) throw new PrivateQueryError('Record an actual reply before marking the query replied.', 400)
      const changedReply = body.replyMessage !== undefined && body.replyMessage !== existing.replyMessage
      const changedStatus = nextStatus !== existing.status
      if (!changedReply && !changedStatus) return { updated: existing, notice: null }
      const sentAt = changedReply ? new Date() : null
      const changed = await tx.sellerCustomerQueries.updateMany({ where: { id, supplierId: profile.id, updatedAt: existing.updatedAt,
        status: existing.status, replyMessage: existing.replyMessage, repliedAt: existing.repliedAt }, data: {
        status: nextStatus, ...(changedReply ? { replyMessage: body.replyMessage, repliedAt: sentAt } : {}),
      } })
      if (changed.count !== 1) throw new PrivateQueryError('This inquiry just changed. Reload and try again.')
      const sequence = changedReply ? await appendQueryReply(tx, existing, body.replyMessage!, sentAt!) : null
      const updated = await tx.sellerCustomerQueries.findUniqueOrThrow({ where: { id } })
      await tx.auditLogs.create({ data: { actorId, action: 'seller_query_updated', entityType: 'sellerCustomerQueries', entityId: id,
        metadata: JSON.stringify({ supplierId: profile.id, beforeStatus: existing.status, status: updated.status,
          replied: changedReply, replySequence: sequence }) } })
      const notice = changedReply ? await recordQueryNotice(tx, { userId: existing.buyerId,
        title: 'The seller replied to your question', body: `"${existing.subject}" — ${body.replyMessage!.slice(0, 140)}${body.replyMessage!.length > 140 ? '…' : ''}`,
        relatedEntityId: id }) : null
      return { updated, notice }
    })
    if (result.notice) publishQueryNotice(result.notice)
    return NextResponse.json({ success: true, data: publicPrivateQuery(result.updated), message: 'Query updated' })
  } catch (error) {
    const known = privateQueryError(error)
    if (known) return known
    console.error('Customer query PATCH error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
