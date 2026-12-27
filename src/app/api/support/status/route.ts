import { NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

/** Report only observations from real probes. No invented uptime or partner SLAs. */
export async function GET() {
  let dbStatus = 'operational'
  let latencyMs: number | null = null
  try {
    const start = Date.now()
    await db.$queryRaw`SELECT 1`
    latencyMs = Date.now() - start
  } catch {
    dbStatus = 'degraded'
  }
  return NextResponse.json({
    success: true,
    data: {
      overallStatus: dbStatus === 'operational' ? 'Database reachable; external services unverified' : 'Database degraded',
      lastChecked: new Date().toISOString(),
      services: [
        { name: 'Marketplace database', status: dbStatus, latencyMs, uptimePercent: null },
        ...['Payment providers', 'Courier partners', 'SMS and email delivery'].map(name =>
          ({ name, status: 'not_monitored', latencyMs: null, uptimePercent: null })),
      ],
    },
  }, { headers: { 'Cache-Control': 'no-store' } })
}
