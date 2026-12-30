import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { dmcaReportInput, recordDmcaIntake } from '@/lib/dmca-intake'

/**
 * POST /api/legal/dmca
 * Submit a new DMCA takedown report.
 * Body: { complainantName, complainantEmail, complainantPhone?, infringingUrl, originalWorkUrl?, copyrightOwner, copyrightWorkDesc, declarationSigned }
 *
 * GET /api/legal/dmca (admin only)
 * Lists all DMCA reports with pagination.
 */
export async function POST(request: NextRequest) {
  const rl = checkRateLimit(request, 'legal-dmca', 5, 60000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const parsed = dmcaReportInput.safeParse(await request.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'Check the required contact, work, URL and signed declaration fields.' }, { status: 400 })
    const data = await db.$transaction(tx => recordDmcaIntake(tx, parsed.data))
    return NextResponse.json({ success: true, message: 'Copyright report recorded for review.', data }, { status: 201 })
  } catch {
    // Report text and contact details must not be logged.
    console.error('DMCA intake transaction failed.')
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request)
    if (!auth.authenticated || !auth.user || auth.user.userType !== 'admin') {
      return NextResponse.json({ error: 'Admin access required' }, { status: 403 })
    }

    const { searchParams } = new URL(request.url)
    const status = searchParams.get('status') || undefined
    const page = parseInt(searchParams.get('page') || '1')
    const limit = 20

    const [reports, total] = await Promise.all([
      db.dmcaReports.findMany({
        where: status ? { status } : {},
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      db.dmcaReports.count({ where: status ? { status } : {} }),
    ])

    return NextResponse.json({
      success: true,
      data: reports,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    })
  } catch (error) {
    console.error('DMCA GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
