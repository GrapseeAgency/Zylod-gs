import { NextResponse } from 'next/server'
import { getTechnicalReadiness } from '@/lib/readiness'

export const dynamic = 'force-dynamic'

/** Customer-facing observation, not a load-balancer health contract.
 * The independent /api/health/ready endpoint uses status 503 for not-ready.
 */
export async function GET() {
  const check = await getTechnicalReadiness()
  const dbStatus = check.database.status === 'reachable' && check.database.schema === 'compatible' ? 'operational' : 'degraded'
  return NextResponse.json({
    success: true,
    data: {
      overallStatus: check.status === 'ready' ? 'Technical readiness confirmed; external services unverified' : 'Technical readiness not confirmed; external services unverified',
      lastChecked: check.checkedAt,
      technicalReadiness: check.status,
      services: [
        { name: 'Marketplace database', status: dbStatus, latencyMs: check.database.latencyMs, uptimePercent: null },
        ...['Payment providers', 'Courier partners', 'SMS and email delivery'].map(name =>
          ({ name, status: 'not_monitored', latencyMs: null, uptimePercent: null })),
      ],
    },
  }, { headers: { 'Cache-Control': 'no-store' } })
}
