import {verifiedRecordedContact} from '@/lib/account-contact-evidence'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import bcrypt from 'bcryptjs'
import { randomBytes } from 'node:crypto'
import { credentialHash } from '@/lib/auth-challenge'
import { createSession, getClientIP, setAuthCookie } from '@/lib/auth'

/* ─── Rate limiting (in-memory) ─── */
const loginAttempts = new Map<string, { count: number; lastAttempt: number; lockedUntil: number | null }>()
const MAX_ATTEMPTS = 10
const LOCKOUT_DURATION = 15 * 60 * 1000 // 15 minutes
const ATTEMPT_WINDOW = 5 * 60 * 1000 // 5 minutes

function checkRateLimit(ip: string): { allowed: boolean; lockedUntil?: number; attemptsRemaining: number } {
  const state = loginAttempts.get(ip)
  if (!state) return { allowed: true, attemptsRemaining: MAX_ATTEMPTS }

  const now = Date.now()

  if (state.lockedUntil && now < state.lockedUntil) {
    return { allowed: false, lockedUntil: state.lockedUntil, attemptsRemaining: 0 }
  }

  if (now - state.lastAttempt > ATTEMPT_WINDOW) {
    loginAttempts.delete(ip)
    return { allowed: true, attemptsRemaining: MAX_ATTEMPTS }
  }

  if (state.lockedUntil && now >= state.lockedUntil) {
    loginAttempts.delete(ip)
    return { allowed: true, attemptsRemaining: MAX_ATTEMPTS }
  }

  return { allowed: true, attemptsRemaining: MAX_ATTEMPTS - state.count }
}

function recordAttempt(ip: string, success: boolean): void {
  const state = loginAttempts.get(ip) || { count: 0, lastAttempt: 0, lockedUntil: null }
  const now = Date.now()

  if (success) {
    loginAttempts.delete(ip)
    return
  }

  if (now - state.lastAttempt > ATTEMPT_WINDOW) {
    state.count = 1
  } else {
    state.count++
  }

  state.lastAttempt = now
  state.lockedUntil = state.count >= MAX_ATTEMPTS ? now + LOCKOUT_DURATION : null
  loginAttempts.set(ip, state)
}

/* ─── Security audit logging ─── */
function auditLog(event: string, userId: string | null, ip: string, details: Record<string, unknown>) {
  console.log(`[AUTH_AUDIT] ${new Date().toISOString()} | ${event} | user=${userId || 'anonymous'} | ip=${ip} | ${JSON.stringify(details)}`)
}

export async function POST(request: NextRequest) {
  const ip = getClientIP(request)

  try {
    // Check rate limit
    const rateLimit = checkRateLimit(ip)
    if (!rateLimit.allowed) {
      auditLog('LOGIN_RATE_LIMITED', null, ip, { lockedUntil: rateLimit.lockedUntil })
      return NextResponse.json({
        error: 'Too many failed attempts. Please try again later.',
        lockedUntil: rateLimit.lockedUntil,
        code: 'RATE_LIMITED',
      }, { status: 429 })
    }

    const body = await request.json()
    const { email, phone, password } = body

    if (!email && !phone) {
      return NextResponse.json({ error: 'Email or phone is required' }, { status: 400 })
    }

    if (!password) {
      return NextResponse.json({ error: 'Password is required' }, { status: 400 })
    }

    // Find user by email or phone
    const user = await db.users.findFirst({
      where: {
        OR: [
          { email: email?.toLowerCase() || undefined },
          { phone: phone || undefined },
        ],
      },
    })

    if (!user) {
      recordAttempt(ip, false)
      auditLog('LOGIN_USER_NOT_FOUND', null, ip, { email, phone })
      return NextResponse.json({
        error: 'Invalid credentials',
        code: 'INVALID_CREDENTIALS',
        attemptsRemaining: checkRateLimit(ip).attemptsRemaining,
      }, { status: 401 })
    }

    // Verify password with bcrypt
    if (!user.passwordHash) {
      recordAttempt(ip, false)
      auditLog('LOGIN_NO_PASSWORD', user.id, ip, { authProvider: user.authProvider })
      return NextResponse.json({
        error: 'This account uses a different login method',
        code: 'WRONG_AUTH_METHOD',
      }, { status: 401 })
    }

    const passwordMatch = await bcrypt.compare(password, user.passwordHash)
    if (!passwordMatch) {
      recordAttempt(ip, false)
      auditLog('LOGIN_WRONG_PASSWORD', user.id, ip, { email: user.email })
      const remaining = checkRateLimit(ip).attemptsRemaining
      return NextResponse.json({
        error: 'Invalid credentials',
        code: 'INVALID_CREDENTIALS',
        attemptsRemaining: remaining,
        accountLocked: remaining === 0,
      }, { status: 401 })
    }

    if (user.accountStatus !== 'active') {
      auditLog('LOGIN_SUSPENDED_ACCOUNT', user.id, ip, { status: user.accountStatus })
      return NextResponse.json({
        error: user.accountStatus === 'banned' ? 'Account is permanently banned' : 'Account is suspended',
        code: 'ACCOUNT_SUSPENDED',
        accountStatus: user.accountStatus,
        suspension: {
          reason: user.isTwoFactorEnabled?null:user.suspensionReason||null,
          reference:user.isTwoFactorEnabled?null:user.suspensionRef||null,
          suspendedAt:user.isTwoFactorEnabled?null:user.suspendedAt,
        },
      }, { status: 403 })
    }

    if (user.isTwoFactorEnabled && !user.twoFactorSecret) {
      return NextResponse.json({error:'Your account requires security recovery before signing in. Contact support.',code:'SECURITY_RECOVERY_REQUIRED'}, {status:503})
    }

    // Two-factor challenge — do not create a session until the code is verified
    if (user.isTwoFactorEnabled && user.twoFactorSecret) {
      auditLog('LOGIN_2FA_CHALLENGE', user.id, ip, {})
      const challengeToken=randomBytes(32).toString('hex')
      const expiresAt=new Date(Date.now()+5*60*1000)
      await db.otpCodes.create({data:{userId:user.id,phoneOrEmail:user.email||user.phone||user.id,codeHash:credentialHash(challengeToken),purpose:'2fa_login',expiresAt}})
      const response=NextResponse.json({
        success: true, requires2FA: true,userId:user.id,challengeToken,methods:['authenticator'],
        hasPhone:Boolean(user.phone),maskedPhone:user.phone?user.phone.replace(/.(?=.{4})/g,'•'):null,
      })
      response.cookies.set({name:'zylod-2fa-challenge',value:challengeToken,httpOnly:true,sameSite:'strict',secure:process.env.NODE_ENV==='production',path:'/api/auth/2fa/verify',maxAge:300})
      return response
    }

    // Create real session with token stored in DB
    const token = await createSession(user.id, ip, request.headers.get('user-agent') || undefined, new Date())

    // Success - reset rate limit
    recordAttempt(ip, true)
    auditLog('LOGIN_SUCCESS', user.id, ip, {
      userType: user.userType,
      isEmailVerified: verifiedRecordedContact(user.email,user.isEmailVerified),
      isPhoneVerified: verifiedRecordedContact(user.phone,user.isPhoneVerified),
    })

    const response = NextResponse.json({
      success: true,
      token,
      requires2FA: false,
      user: {
        id: user.id,
        userType: user.userType,
        email: user.email,
        phone: user.phone,
        authProvider: user.authProvider,
        accountStatus: user.accountStatus,
        isEmailVerified: verifiedRecordedContact(user.email,user.isEmailVerified),
        isPhoneVerified: verifiedRecordedContact(user.phone,user.isPhoneVerified),
        requires2FA: false,
      },
    })
    // Set the session cookie so credentials:'include' UI fetches authenticate
    // (browsers cannot send the Bearer token stored in localStorage).
    setAuthCookie(response, token)
    return response
  } catch (error) {
    console.error('Login error:', error)
    auditLog('LOGIN_ERROR', null, ip, { error: String(error) })
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
