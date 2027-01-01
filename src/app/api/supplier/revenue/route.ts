import { NextRequest, NextResponse } from 'next/server'
import { supplierBookedLineLedger } from '@/lib/supplier-booked-line-ledger'
import { positivePageParam } from '@/lib/procurement-history-page'
import { requireUserType } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { resolveSupplierProfile, SUPPLIER_PROFILE_REQUIRED } from '@/lib/supplier-scope'

/** Recorded shipment line activity; not a cash, payout or revenue-recognition ledger. */
export async function GET(request: NextRequest) {
  try {
    const auth = await requireUserType(request, ['supplier', 'admin'])
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
    }

    const rl = checkRateLimit(request, 'supplier-revenue', 60, 60_000)
    if (!rl.ok) return rateLimitResponse(rl)

    const profile = await resolveSupplierProfile(auth.user)
    if (!profile) {
      return NextResponse.json(SUPPLIER_PROFILE_REQUIRED, { status: 403 })
    }

    if(profile.verificationStatus!=='approved')return NextResponse.json({code:'APPROVED_SUPPLIER_REQUIRED'},{status:403})
    const q=request.nextUrl.searchParams
    const data=await supplierBookedLineLedger(profile.id,positivePageParam(q.get('page'),1,10_000_000),positivePageParam(q.get('limit'),500,500))
    return NextResponse.json({success:true,data:{...data,ownerId:auth.user.id,supplierProfileId:profile.id}},{headers:{'Cache-Control':'private, no-store'}})
  } catch (error) {
    console.error('Supplier revenue GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
