import { NextResponse } from 'next/server'
import { BUNDLE_IDENTITY } from '@/generated/bundle-identity'
export const dynamic = 'force-dynamic'
/** Liveness only: answering means this web process can serve this request. */
export async function GET() {
  return NextResponse.json({ status: 'live', checkedAt: new Date().toISOString(), bundle: BUNDLE_IDENTITY },
    { headers: { 'Cache-Control': 'no-store' } })
}
