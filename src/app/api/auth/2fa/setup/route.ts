import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { generateTOTPSecret, buildOTPAuthURI } from '@/lib/totp'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { userId, method } = body

    if (!userId || !method) {
      return NextResponse.json({ error: 'User ID and method are required' }, { status: 400 })
    }
    if (!['authenticator', 'sms'].includes(method)) {
      return NextResponse.json({ error: 'Invalid 2FA method' }, { status: 400 })
    }

    const auth = await authenticateRequest(request)
    if (!auth.authenticated || !auth.user || auth.user.id !== userId) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 })
    }

    const rl = checkRateLimit(request, 'auth-2fa-setup', 10, 60000)

    if (!rl.ok) return rateLimitResponse(rl)


    const user = await db.users.findUnique({ where: { id: userId } })
    if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 })

    if (user.isTwoFactorEnabled) return NextResponse.json({error:'Authenticator already enabled. Use the approved recovery process to change it.',code:'TWO_FACTOR_ALREADY_ENABLED'}, {status:409})

    if (method === 'authenticator') {
      const secret = generateTOTPSecret()
      const accountName = user.email || user.phone || user.id
      const otpauthUrl = buildOTPAuthURI(secret, accountName)

      await db.users.update({
        where: { id: userId },
        data: { twoFactorSecret: secret },
      })

      return NextResponse.json({
        success: true,
        method,
        secret,
        otpauth: otpauthUrl,
        accountName,
        message: 'Scan the QR code with your authenticator app',
      })
    }

    // The login challenge does not yet support an authenticated SMS second
    // factor. Never claim a configured second factor that login can bypass.
    return NextResponse.json({error:'SMS two-factor authentication is unavailable. Use an authenticator app.',code:'SMS_2FA_UNAVAILABLE'},{status:503})
  } catch (error) {
    console.error('2FA setup error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}