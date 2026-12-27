import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getTechnicalReadiness } from '@/lib/readiness'
import { shapePublicDiagnostic } from '@/lib/app-status'

export const dynamic = 'force-dynamic'

/** Current local process observations and dated manual service reports.
 * No fake microservice telemetry, partner uptime or live launch guarantee.
 */
export async function GET() {
  const started = performance.now()
  const check = await getTechnicalReadiness()
  if (check.database.status !== 'reachable' || check.database.schema !== 'compatible') {
    return NextResponse.json({ success: false, status: 'degraded', technicalReadiness: check, services: [],
      error: 'Database or current schema unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
  }
  try {
    const [activeProductRecords, publishedProductRecords, observations] = await db.$transaction([
      db.products.count({ where: { isActive: true } }),
      db.products.count({ where: { isActive: true, isApproved: true } }),
      db.appDiagnostics.findMany({ orderBy: [{ checkedAt: 'desc' }, { id: 'desc' }], take: 50 }),
    ])
    const latest = new Map<string, typeof observations[number]>()
    for (const row of observations) if (!latest.has(row.serviceName)) latest.set(row.serviceName, row)
    return NextResponse.json({
      success: true, status: 'database_reachable', timestamp: new Date().toISOString(),
      latencyMs: Math.max(0, Math.round(performance.now() - started)), technicalReadiness: check,
      metrics: {
        serverUptimeHours: Math.floor(process.uptime() / 3600),
        databaseLatencyMs: check.database.latencyMs, activeProductRecords, publishedProductRecords,
        memoryUsageMB: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
        metricScope: 'this_process_and_local_database',
      },
      services: [...latest.values()].slice(0, 10).map(row => shapePublicDiagnostic(row)),
    }, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return NextResponse.json({ success: false, status: 'degraded', technicalReadiness: check, services: [],
      error: 'Database or observations unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
  }
}
