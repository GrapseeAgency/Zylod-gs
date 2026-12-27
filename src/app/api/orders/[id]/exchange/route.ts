import { NextRequest, NextResponse } from 'next/server'
import { authenticateRequest } from '@/lib/auth'

/** A replacement order, stock reservation and price reconciliation are not
 * implemented. This endpoint must not mark an entire shipment returned. */
export async function POST(request:NextRequest) {
  const auth=await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) return NextResponse.json({error:'Authentication required'},{status:401})
  return NextResponse.json({error:'Automatic exchanges are unavailable. Contact support about an existing order or start an eligible return.',code:'EXCHANGE_UNAVAILABLE'},{status:503})
}
