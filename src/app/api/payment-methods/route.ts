import { bankReference } from '@/lib/saved-bank-reference'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import {mobileProjection,parseMobileReference,providerName,saveMobileReference} from '@/lib/mobile-reference'

/**
 * GET /api/payment-methods — list the user's saved payment methods.
 * POST /api/payment-methods — add an unverified mobile reference only.
 * Body (mobile wallet): { type: 'bKash'|'Nagad'|'Upay'|'Rocket', label, accountNumber }
 * A card suffix is not a token. New card enrollment is unavailable.
 */
export async function GET(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }
  try {
    const methods = await db.paymentMethods.findMany({
      where: { userId: auth.user.id },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    })
    // Legacy card references are user-entered metadata, not a provider token.
    // Some earlier labels can contain unstructured financial text; reconstruct
    // the display label from the safe suffix rather than forwarding it.
    const data=methods.map(m=>{
      if(providerName(m.type))return mobileProjection(m)
      if(m.type==='bank'){
        const b=bankReference(m)
        return {id:m.id,type:'bank',label:b.bankName,accountNumber:b.accountNumber,holderName:b.accountHolderName,
          isDefault:b.isDefault,createdAt:b.createdAt,verified:false,verification:b.verification,settlementAuthorized:false,usableForCheckout:false}
      }
      if(!['card','debit','credit'].includes(m.type))return m
      const last4=/^[0-9]{4}$/.test(m.accountNumber?.slice(-4)||'')?m.accountNumber.slice(-4):null
      return {...m,accountNumber:last4,label:last4?`Saved card •••• ${last4}`:'Saved card reference',verification:'not_recorded',usableForCheckout:false}
    })
    return NextResponse.json({success:true,data},{headers:{'Cache-Control':'private, no-store'}})
  } catch (error) {
    console.error('Payment methods GET error:', error)
    return NextResponse.json({ error: 'Failed to load payment methods' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }
  const rl = checkRateLimit(request, 'payment-methods-create', 10, 60000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const body=await request.json().catch(()=>null)
    if(['debit','credit','card'].includes(body?.type))return NextResponse.json({error:'Approved tokenized card enrollment is not configured.',code:'card_enrollment_unavailable'},{status:503})
    const parsed=parseMobileReference(body,true)
    if(!parsed)return NextResponse.json({error:'Enter a label, supported provider and valid Bangladeshi mobile number.'},{status:400})
    const result=await saveMobileReference(auth.user.id,parsed)
    return NextResponse.json({success:true,...result},{status:result.created?201:200,headers:{'Cache-Control':'private, no-store'}})
  } catch (error) {
    console.error('Payment methods POST error:', error)
    return NextResponse.json({ error: 'Failed to save payment method' }, { status: 500 })
  }
}