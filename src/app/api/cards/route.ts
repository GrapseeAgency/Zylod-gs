import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'

export async function GET(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  try {
    const userId = auth.user.id
    const cards = await db.paymentMethods.findMany({
      where: {
        userId,
        type: { in: ['card', 'debit', 'credit'] },
      },
      orderBy: { createdAt: 'desc' },
    })

    return NextResponse.json({
      success: true,
      enrollment:{available:false,reason:'approved_tokenized_setup_not_configured'},
      data: cards.map((c) => ({
        id: c.id,
        cardType: c.type === 'debit' ? 'Debit Card' : c.type === 'credit' ? 'Credit Card':'Card',
        brand: c.cardNetwork?.trim() || null,
        last4: /^[0-9]{4}$/.test(c.accountNumber?.slice(-4)||'')?c.accountNumber.slice(-4):null,
        holderName: c.holderName?.trim() || null,
        expiry: c.expiry && /^(0[1-9]|1[0-2])\/\d{2}$/.test(c.expiry) ? c.expiry : null,
        verification:'not_recorded',usableForCheckout:false,
        isDefault: c.isDefault,
        createdAt: c.createdAt.toISOString(),
      })),
    },{headers:{'Cache-Control':'private, no-store'}})
  } catch (error) {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  // No provider token or issuer authorization exists on this route. Do not
  // even open a request body that might contain financial credentials.
  return NextResponse.json({error:'Approved tokenized card enrollment is not configured.',code:'card_enrollment_unavailable'},
    {status:503,headers:{'Cache-Control':'private, no-store'}})
}
