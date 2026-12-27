import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { AuthDeliveryError, normalizeRecipient, generateCode } from '@/lib/auth-delivery'
import { issueAuthChallenge } from '@/lib/auth-challenge'

export async function POST(req: NextRequest) {
  const rl = checkRateLimit(req, 'auth-phone-verify', 5, 900000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const { phone, countryCode } = await req.json()

    if (!phone) {
      return NextResponse.json({ error: 'Phone number is required' }, { status: 400 })
    }

    const fullPhone = normalizeRecipient(String(phone).startsWith('+') ? phone : `${countryCode || '+880'}${phone}`)

    // Find user by phone
    const user = await db.users.findFirst({
      where: { phone: fullPhone }
    })

    const otp = generateCode()
    const mode = await issueAuthChallenge({recipient:fullPhone, userId:user?.id, purpose:'phone_verify', credential:otp, expiresAt:new Date(Date.now()+300000)},req.url)
    return NextResponse.json({
      success: true,
      message: mode === 'fixture' ? 'Development fixture code generated; no message sent' : 'Verification message accepted by the delivery service',
      ...(mode === 'fixture' ? { devOtp: otp } : {}),
    })
  } catch (error) {
    if (error instanceof AuthDeliveryError) return NextResponse.json({error:error.message, code:error.code}, {status:error.code === 'INVALID_RECIPIENT' ? 400 : 503})
    console.error('Phone challenge creation failed')
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
