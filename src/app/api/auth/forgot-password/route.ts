import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import crypto from 'crypto'
import { AuthDeliveryError, assertDeliveryAvailable, normalizeRecipient } from '@/lib/auth-delivery'
import { issueAuthChallenge } from '@/lib/auth-challenge'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'

export async function POST(req: NextRequest) {
  // Anti-abuse: password reset spamming is limited per IP
  const rl = checkRateLimit(req, 'forgot-password', 5, 60_000)
  if (!rl.ok) return rateLimitResponse(rl)
  try {
    const email = normalizeRecipient((await req.json()).email)
    if (!email.includes('@')) return NextResponse.json({error:'Email is required'}, {status:400})
    assertDeliveryAvailable('email', req.url)

    if (!email) {
      return NextResponse.json({ error: 'Email is required' }, { status: 400 })
    }

    // Find user by email
    const user = await db.users.findFirst({
      where: { email: email.toLowerCase() }
    })

    if (!user) {
      // Don't reveal whether user exists
      return NextResponse.json({ 
        success: true, 
        message: 'If an account exists, reset instructions have been requested.'
      })
    }

    const resetToken = crypto.randomBytes(32).toString('hex')
    const mode = await issueAuthChallenge({recipient:email, userId:user.id, purpose:'reset_password_token', credential:resetToken, expiresAt:new Date(Date.now()+3600000)},req.url)
    return NextResponse.json({
      success: true,
      message: mode === 'fixture' ? 'Development fixture token generated; no message sent' : 'If an account exists, reset instructions have been requested.',
      ...(mode === 'fixture' ? { devToken: resetToken } : {}),
    })
  } catch (error) {
    if (error instanceof AuthDeliveryError) return NextResponse.json({error:error.message, code:error.code}, {status:error.code === 'INVALID_RECIPIENT' ? 400 : 503})
    console.error('Reset challenge creation failed')
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
