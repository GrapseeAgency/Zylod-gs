import { bankReference } from '@/lib/saved-bank-reference'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { financialAudit, maskAccount } from '@/lib/financial-audit'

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
    const body = await request.json()
    const { type, label, accountNumber } = body

    const WALLET_TYPES = ['bKash', 'Nagad', 'Upay', 'Rocket']
    const CARD_TYPES = ['debit', 'credit']

    if (WALLET_TYPES.includes(type)) {
      // Validate Bangladeshi mobile number: +8801XXXXXXXXX or 01XXXXXXXXX
      const phone = String(accountNumber || '').replace(/\s+/g, '')
      if (!/^(\+8801|8801|01)[3-9]\d{8}$/.test(phone)) {
        return NextResponse.json({ error: 'Enter a valid Bangladeshi mobile number (e.g. 01XXXXXXXXX)' }, { status: 400 })
      }
      if (!label) {
        return NextResponse.json({ error: 'A label is required (e.g. My bKash)' }, { status: 400 })
      }
    } else if (CARD_TYPES.includes(type) || type==='card') {
      return NextResponse.json({error:'Approved tokenized card enrollment is not configured.',code:'card_enrollment_unavailable'},{status:503})
    } else {
      return NextResponse.json({ error: 'Unsupported payment method type' }, { status: 400 })
    }

    const isFirst = (await db.paymentMethods.count({ where: { userId: auth.user.id } })) === 0

    const method = await db.paymentMethods.create({
      data: {
        userId: auth.user.id,
        type,
        label: label || type,
        accountNumber: String(accountNumber),
        holderName: null,
        expiry: null,
        cardNetwork: null,
        isDefault: isFirst,
      },
    })

    await financialAudit({
      actorId: auth.user.id,
      action: 'financial_method_added',
      methodId: method.id,
      summary: { method: method.type, label: method.label, accountMasked: maskAccount(method.accountNumber), isDefault: method.isDefault },
    })

    return NextResponse.json({ success: true, data: method }, { status: 201 })
  } catch (error) {
    console.error('Payment methods POST error:', error)
    return NextResponse.json({ error: 'Failed to save payment method' }, { status: 500 })
  }
}