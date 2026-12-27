import { NextRequest, NextResponse } from 'next/server'
import { requireUserType } from '@/lib/auth'
import { db } from '@/lib/db'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { SUPPLIER_PROFILE_REQUIRED } from '@/lib/supplier-scope'
import { positivePageParam } from '@/lib/procurement-history-page'
import { archiveOutcomes, type ArchiveOutcome, supplierQuoteArchive } from '@/lib/supplier-quote-archive'

/** The supplier's submitted offers, not the shared request/opportunity feed. */
export async function GET(request: NextRequest) {
  const auth = await requireUserType(request, ['supplier'])
  if (!auth.authenticated || !auth.user) return NextResponse.json({ error: auth.error ?? 'Supplier authentication required' }, { status: 401 })
  const rate = checkRateLimit(request, 'supplier-quote-archive', 60, 60_000)
  if (!rate.ok) return rateLimitResponse(rate)
  try {
    const userId = auth.user.id, profile = await db.supplierProfiles.findUnique({ where: { userId }, select: { id: true } })
    if (!profile) return NextResponse.json(SUPPLIER_PROFILE_REQUIRED, { status: 403 })
    const query = request.nextUrl.searchParams, outcome = query.get('outcome') || 'all'
    if (!archiveOutcomes.includes(outcome as ArchiveOutcome)) return NextResponse.json({ error: 'Choose a supported quote outcome.' }, { status: 400 })
    const result = await db.$transaction(tx => supplierQuoteArchive(tx, profile.id, userId, (query.get('q') ?? '').trim(),
      outcome as ArchiveOutcome, { page: positivePageParam(query.get('page'), 1, 40_000_000),
        limit: positivePageParam(query.get('limit'), 20, 50), cursor: query.get('cursor') }, new Date()), { maxWait: 5000, timeout: 10000 })
    if (!result) return NextResponse.json({ error: 'This archive position no longer matches. Restart from the first page.' }, { status: 400 })
    return NextResponse.json({ success: true, ...result })
  } catch (error) {
    console.error('Supplier quote archive GET error:', error)
    return NextResponse.json({ error: 'Could not load submitted quotes.' }, { status: 500 })
  }
}
