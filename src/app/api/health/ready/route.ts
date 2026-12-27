import { NextResponse } from 'next/server'
import { getTechnicalReadiness } from '@/lib/readiness'
export const dynamic = 'force-dynamic'
/** Independent non-mutating technical readiness gate. Use HTTP 503 to alert
 * or drain the candidate; this never certifies the whole business.
 */
export async function GET() {
  const check = await getTechnicalReadiness()
  return NextResponse.json(check, { status: check.status === 'ready' ? 200 : 503, headers: { 'Cache-Control': 'no-store' } })
}
