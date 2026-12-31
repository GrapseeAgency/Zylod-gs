import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import crypto from 'node:crypto'
import { authenticateRequest, createSession, getClientIP, setAuthCookie } from '@/lib/auth'
import { normalizeRecipient, AuthDeliveryError } from '@/lib/auth-delivery'
import { credentialHash } from '@/lib/auth-challenge'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'

export async function POST(request: NextRequest) {
  const rl = checkRateLimit(request, 'otp-verify', 10, 60_000)
  if (!rl.ok) return rateLimitResponse(rl)
  try {
    const body = await request.json()
    const phoneOrEmail = normalizeRecipient(body.phoneOrEmail)
    const email = phoneOrEmail.includes('@')
    const { code } = body
    if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return NextResponse.json({error:'A six-digit code is required'}, {status:400})
    // Older account-settings clients omit purpose; infer only an authenticated
    // contact-verification intent, never a login intent.
    const auth = await authenticateRequest(request)
    const purpose = body.purpose ?? (auth.authenticated ? (email ? 'verify_email' : 'verify_phone') : '')
    const accountVerification = ['verify_email','verify_phone','phone_verify','email_verify'].includes(purpose)
    if (!['register','login','reset_password','verify_email','verify_phone','phone_verify','email_verify'].includes(purpose))
      return NextResponse.json({error:'Verification purpose is required'}, {status:400})
    const user = await db.users.findFirst({ where: email ? {email:phoneOrEmail} : {phone:phoneOrEmail} })
    if (purpose === 'register' && user) return NextResponse.json({error:'Account already exists'}, {status:409})
    if ((purpose === 'verify_email' || purpose === 'verify_phone') &&
      (!user || !auth.authenticated || auth.user?.id !== user.id ||
      (purpose === 'verify_email') !== email)) return NextResponse.json({error:'Not authorized for this contact'}, {status:403})
    if (purpose === 'login' && (!user || user.accountStatus !== 'active' || user.isTwoFactorEnabled)) {
      return NextResponse.json({error:'Use password sign-in to complete account security checks.',code:'SIGN_IN_REQUIRED'}, {status:403})
    }

    const where = {phoneOrEmail, purpose, codeHash:credentialHash(code), isUsed:false, expiresAt:{gt:new Date()}, userId:user?.id ?? null}
    const otp = await db.otpCodes.findFirst({where})
    if (!otp) return NextResponse.json({error:'Invalid or expired code'}, {status:401})
    const consumed = await db.otpCodes.updateMany({where:{id:otp.id,isUsed:false,expiresAt:{gt:new Date()}},data:{isUsed:true}})
    if (consumed.count !== 1) return NextResponse.json({error:'Code already used'}, {status:401})
    if (purpose === 'register') {
      const registrationProof = crypto.randomBytes(32).toString('hex')
      await db.otpCodes.create({ data: {phoneOrEmail, codeHash:credentialHash(registrationProof),purpose:'registration_proof',expiresAt:new Date(Date.now()+300000)} })
      return NextResponse.json({success:true,verified:true,registrationProof})
    }
    if (!user) return NextResponse.json({success:true,verified:true})
    // Only the current owner can mark contact verification. An account-code
    // proof is not a login credential and cannot bypass 2FA.
    if (accountVerification && (!auth.authenticated || auth.user?.id !== user.id)) {
      return NextResponse.json({success:true,verified:true, message:'Contact verified. Sign in to update the account.'})
    }
    if (purpose === 'reset_password') {
      const resetToken = crypto.randomBytes(32).toString('hex')
      await db.otpCodes.create({data:{userId:user.id,phoneOrEmail,codeHash:credentialHash(resetToken),purpose:'reset_password_token',expiresAt:new Date(Date.now()+900000)}})
      return NextResponse.json({success:true,verified:true,resetToken})
    }
    await db.users.update({where:{id:user.id},data:email?{isEmailVerified:true}:{isPhoneVerified:true}})
    if (accountVerification) return NextResponse.json({success:true,verified:true})
    const token = await createSession(user.id,getClientIP(request),request.headers.get('user-agent')||undefined, purpose==='login'?new Date():null)
    const response = NextResponse.json({success:true,verified:true,token,user:{id:user.id,userType:user.userType,email:user.email,phone:user.phone,authProvider:user.authProvider,accountStatus:user.accountStatus}})
    setAuthCookie(response,token)
    return response
  } catch (error) {
    if (error instanceof AuthDeliveryError) return NextResponse.json({error:error.message,code:error.code},{status:400})
    console.error('OTP verification failed')
    return NextResponse.json({error:'Internal server error'}, {status:500})
  }
}
