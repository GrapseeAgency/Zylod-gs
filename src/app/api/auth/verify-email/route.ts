import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import crypto from 'crypto'
import { AuthDeliveryError, assertDeliveryAvailable, normalizeRecipient } from '@/lib/auth-delivery'
import { issueAuthChallenge } from '@/lib/auth-challenge'

/**
 * GET /api/auth/verify-email?email=... — poll whether the address is verified.
 * Used by the Email Verification page to detect when the user has clicked the link.
 */
export async function GET(request: NextRequest) {
  try {
    const email = request.nextUrl.searchParams.get('email')?.toLowerCase()

    if (!email) {
      return NextResponse.json({ error: 'email is required' }, { status: 400 })
    }

    const user = await db.users.findFirst({
      where: { email },
      select: { id: true, isEmailVerified: true },
    })

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 })
    }

    return NextResponse.json({
      success: true,
      email,
      isEmailVerified: user.isEmailVerified,
    })
  } catch (error) {
    console.error('Email verification status error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const rl = checkRateLimit(req, 'auth-verify-email', 10, 900000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const email = normalizeRecipient((await req.json()).email)
    if (!email.includes('@')) return NextResponse.json({error:'Email is required'}, {status:400})
    assertDeliveryAvailable('email', req.url)

    if (!email) {
      return NextResponse.json({ error: 'Email is required' }, { status: 400 })
    }

    const user = await db.users.findFirst({
      where: { email: email.toLowerCase() }
    })

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 })
    }

    if (user.isEmailVerified) {
      return NextResponse.json({ 
        success: true, 
        message: 'Email already verified' 
      })
    }

    const verifyToken = crypto.randomBytes(32).toString('hex')
    const mode = await issueAuthChallenge({recipient:email, userId:user.id, purpose:'email_verify', credential:verifyToken, expiresAt:new Date(Date.now()+86400000)},req.url)
    return NextResponse.json({
      success: true,
      message: mode === 'fixture' ? 'Development fixture token generated; no message sent' : 'Verification instructions accepted by the delivery service.',
      ...(mode === 'fixture' ? { devToken: verifyToken } : {}),
    })
  } catch (error) {
    if (error instanceof AuthDeliveryError) return NextResponse.json({error:error.message, code:error.code}, {status:error.code === 'INVALID_RECIPIENT' ? 400 : 503})
    console.error('Email verification challenge failed')
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// Verify email with token
export async function PUT(req: NextRequest) {
  const rl = checkRateLimit(req, 'auth-verify-email', 10, 900000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const { token } = await req.json()

    if (!token) {
      return NextResponse.json({ error: 'Token is required' }, { status: 400 })
    }

    const hashedToken = crypto.createHash('sha256').update(token).digest('hex')
    
    const otpRecord = await db.otpCodes.findFirst({
      where: {
        codeHash: hashedToken,
        purpose: 'email_verify',
        isUsed: false,
        expiresAt: { gt: new Date() }
      }
    })

    if (!otpRecord || !otpRecord.userId) {
      return NextResponse.json({ error: 'Invalid or expired verification token' }, { status: 400 })
    }

    await db.$transaction([
      db.users.update({
        where: { id: otpRecord.userId },
        data: { isEmailVerified: true }
      }),
      db.otpCodes.update({
        where: { id: otpRecord.id },
        data: { isUsed: true }
      })
    ])

    return NextResponse.json({ 
      success: true, 
      message: 'Email verified successfully' 
    })
  } catch (error) {
    console.error('Email verify error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
