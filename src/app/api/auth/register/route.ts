import { timingSafeEqual } from 'node:crypto'
import { parseRegistrationConsent, resolveRegistrationConsent, recordRegistrationConsent, RegistrationConsentError } from '@/lib/registration-consent'
import { credentialHash } from '@/lib/auth-challenge'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import bcrypt from 'bcryptjs'
import { createSession, getClientIP, setAuthCookie } from '@/lib/auth'
import { invalidateCacheKeys } from '@/lib/api-cache'

class RegistrationProofError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

/* ─── Rate limiting for registration ─── */
const registerAttempts = new Map<string, { count: number; lastAttempt: number }>()
const MAX_REGISTER_ATTEMPTS = 5
const REGISTER_WINDOW = 60 * 60 * 1000 // 1 hour

export async function POST(request: NextRequest) {
  const rl = checkRateLimit(request, 'auth-register', 8, 900000)
  if (!rl.ok) return rateLimitResponse(rl)

  const ip = getClientIP(request)

  try {
    // Rate limit registration attempts
    const state = registerAttempts.get(ip) || { count: 0, lastAttempt: 0 }
    const now = Date.now()

    if (now - state.lastAttempt > REGISTER_WINDOW) {
      state.count = 0
    }

    if (state.count >= MAX_REGISTER_ATTEMPTS) {
      console.log(`[AUTH_AUDIT] REGISTER_RATE_LIMITED | ip=${ip}`)
      return NextResponse.json({
        error: 'Too many registration attempts. Please try again later.',
        code: 'RATE_LIMITED',
      }, { status: 429 })
    }

    const body = await request.json()
    const { userType, email, phone, password, authProvider, fullName, businessName, businessType,
      nidNumber, nidFrontImageUrl, nidBackImageUrl, tradeLicenseNumber, tradeLicenseImageUrl,
      tinNumber, bankName, bankAccountName, bankAccountNumber, branch, city } = body

    if (!userType || !authProvider) {
      return NextResponse.json({ error: 'userType and authProvider are required' }, { status: 400 })
    }

    if (!['buyer', 'supplier', 'admin'].includes(userType)) {
      return NextResponse.json({ error: 'Invalid userType. Must be buyer, supplier, or admin' }, { status: 400 })
    }

    /* ─── Admin bootstrap gate (privilege-escalation guard) ───
     * Open registration must never mint administrators. An admin account can
     * only be created while the platform has ZERO admins (first-admin
     * bootstrap), or — after that — only by presenting ADMIN_BOOTSTRAP_SECRET
     * from the environment. Every denial is audit-logged. */
    if (userType === 'admin') {
      const adminCount = await db.users.count({ where: { userType: 'admin' } })
      const bootstrapSecret = process.env.ADMIN_BOOTSTRAP_SECRET
      const secretProvided =
        typeof body.adminBootstrapSecret === 'string' ? body.adminBootstrapSecret : undefined
      const secretValid =
        Boolean(bootstrapSecret && secretProvided && Buffer.byteLength(secretProvided)===Buffer.byteLength(bootstrapSecret) && timingSafeEqual(Buffer.from(secretProvided),Buffer.from(bootstrapSecret)))
      if ((process.env.NODE_ENV === 'production' || adminCount > 0 || bootstrapSecret) && !secretValid) {
        console.log(
          `[AUTH_AUDIT] ADMIN_REGISTER_DENIED | ip=${ip} | reason=${adminCount > 0 ? 'admins_exist' : 'no_secret_configured'}`
        )
        return NextResponse.json(
          {
            error:
              adminCount > 0
                ? 'Admin registration is closed. Ask an existing administrator to provision staff accounts.'
                : 'Admin bootstrap requires ADMIN_BOOTSTRAP_SECRET to be configured on the server.',
            code: 'ADMIN_REGISTRATION_CLOSED',
          },
          { status: 403 }
        )
      }
    }

    if (!['phone_otp', 'email'].includes(authProvider)) {
      return NextResponse.json({ error: 'Invalid authProvider. Must be phone_otp or email' }, { status: 400 })
    }

    // Password strength validation
    if (password) {
      if (password.length < 8) {
        return NextResponse.json({ error: 'Password must be at least 8 characters', code: 'WEAK_PASSWORD' }, { status: 400 })
      }

      const weakPasswords = ['password', '12345678', 'qwerty123', 'password123', 'admin123', 'letmein123']
      if (weakPasswords.includes(password.toLowerCase())) {
        return NextResponse.json({ error: 'This password is too common. Choose a stronger one.', code: 'WEAK_PASSWORD' }, { status: 400 })
      }
    }

    // Check for duplicate email
    if (email) {
      const existing = await db.users.findUnique({ where: { email: email.toLowerCase() } })
      if (existing) {
        return NextResponse.json({ error: 'Email already registered', code: 'DUPLICATE_EMAIL' }, { status: 409 })
      }
    }

    // Check for duplicate phone
    if (phone) {
      const existing = await db.users.findUnique({ where: { phone } })
      if (existing) {
        return NextResponse.json({ error: 'Phone already registered', code: 'DUPLICATE_PHONE' }, { status: 409 })
      }
    }

    const submittedConsent = parseRegistrationConsent(body.registrationConsent)

    // Hash password with bcrypt (12 rounds)
    const passwordHash = password ? await bcrypt.hash(password, 12) : null

    const { user, registrationConsent } = await db.$transaction(async tx => {
      const consent = submittedConsent ? await resolveRegistrationConsent(tx, submittedConsent) : undefined
      // A client-declared authProvider or verified flag is not identity evidence.
      // Legacy clients may still create an unverified account; the signed-in
      // contact verification rail can complete them without trusting the flag.
      let verifiedContact: string | null = null
      if (typeof body.registrationProof === 'string' && /^[a-f0-9]{64}$/.test(body.registrationProof)) {
        const proof = await tx.otpCodes.findFirst({where:{
          codeHash:credentialHash(body.registrationProof),purpose:'registration_proof',isUsed:false,expiresAt:{gt:new Date()},
          phoneOrEmail:{in:[email?.toLowerCase(),phone].filter(Boolean)},
        }})
        if (!proof) throw new RegistrationProofError(400, 'Registration verification expired. Please verify the contact again.')
        const consumed = await tx.otpCodes.updateMany({where:{id:proof.id,isUsed:false},data:{isUsed:true}})
        if (consumed.count !== 1) throw new RegistrationProofError(409, 'Registration verification already used')
        verifiedContact = proof.phoneOrEmail
      }
      const user = await tx.users.create({
        data: {
          userType,
          email: email ? email.toLowerCase() : null,
          phone: phone || null,
          passwordHash,
          authProvider,
          accountStatus: 'active',
          isEmailVerified: Boolean(verifiedContact && verifiedContact === email?.toLowerCase()),
          isPhoneVerified: Boolean(verifiedContact && verifiedContact === phone),
        },
      })

      // Create buyer profile if userType is buyer
      if (userType === 'buyer') {
        await tx.buyerProfiles.create({
          data: {
            userId: user.id,
            fullName: fullName || '',
            businessName: businessName || null,
            businessType: businessType || 'individual',
            profileCompletionPct: 10,
            isProfileComplete: false,
          },
        })
      }

      // Create supplier profile if userType is supplier
      if (userType === 'supplier') {
        await tx.supplierProfiles.create({
          data: {
            userId: user.id,
            companyName: businessName || '',
            nidNumber: nidNumber || '',
            nidFrontImageUrl: '',
            nidBackImageUrl: '',
            tradeLicenseNumber: tradeLicenseNumber || '',
            tradeLicenseImageUrl: '',
            tinNumber: tinNumber || '',
            bankAccountName: bankAccountName || '',
            bankAccountNumber: bankAccountNumber || '',
            bankName: bankName || '',
            branch: branch || '',
            verificationStatus: 'pending',
          },
        })
      }

      const registrationConsent = consent ? await recordRegistrationConsent(tx, user.id, consent) : undefined
      return { user, registrationConsent }
    })
    if (userType === 'supplier') invalidateCacheKeys('suppliers:list:')

    // Create real session token stored in DB
    const token = await createSession(user.id, ip, request.headers.get('user-agent') || undefined)

    // Update rate limit
    state.count++
    state.lastAttempt = now
    registerAttempts.set(ip, state)

    console.log(`[AUTH_AUDIT] REGISTER_SUCCESS | user=${user.id} | ip=${ip} | type=${userType}`)

    const response = NextResponse.json({
      success: true,
      ...(registrationConsent ? { registrationConsent } : {}),
      token,
      user: {
        id: user.id,
        userType: user.userType,
        email: user.email,
        phone: user.phone,
        authProvider: user.authProvider,
        accountStatus: user.accountStatus,
        isEmailVerified: user.isEmailVerified,
        isPhoneVerified: user.isPhoneVerified,
        fullName: fullName || null,
        businessName: businessName || null,
      },
    }, { status: 201 })
    // Session cookie so the freshly-registered user is signed in for
    // credentials:'include' UI fetches.
    setAuthCookie(response, token)
    return response
  } catch (error) {
    if (error instanceof RegistrationConsentError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status })
    if (error instanceof RegistrationProofError) return NextResponse.json({ error: error.message }, { status: error.status })
    console.error('Register error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
