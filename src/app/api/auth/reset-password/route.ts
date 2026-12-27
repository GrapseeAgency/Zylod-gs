import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import crypto from 'crypto'
import bcrypt from 'bcryptjs'

export async function POST(req: NextRequest) {
  const rl = checkRateLimit(req, 'auth-reset-password', 5, 900000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const { token, password, confirmPassword } = await req.json()

    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token) || !password || !confirmPassword) {
      return NextResponse.json({ error: 'All fields are required' }, { status: 400 })
    }

    if (password !== confirmPassword) {
      return NextResponse.json({ error: 'Passwords do not match' }, { status: 400 })
    }

    if (password.length < 8) {
      return NextResponse.json({ error: 'Password must be at least 8 characters' }, { status: 400 })
    }

    // Find valid reset token
    const hashedToken = crypto.createHash('sha256').update(token).digest('hex')
    const otpRecord = await db.otpCodes.findFirst({
      where: {
        codeHash: hashedToken,
        purpose: 'reset_password_token',
        isUsed: false,
        expiresAt: { gt: new Date() }
      }
    })

    if (!otpRecord) {
      return NextResponse.json({ error: 'Invalid or expired reset token' }, { status: 400 })
    }

    // Hash new password with bcrypt — must match the login route's verification
    const hashedPassword = await bcrypt.hash(password, 12)

    if (!otpRecord.userId) {
      return NextResponse.json({ error: 'Invalid or expired reset token' }, { status: 400 })
    }

    // Consume before changing password. Replays cannot overwrite it. Revoke
    // existing login sessions and other outstanding reset/login challenges.
    await db.$transaction(async tx=>{
      const consumed=await tx.otpCodes.updateMany({where:{id:otpRecord.id,isUsed:false,expiresAt:{gt:new Date()}},data:{isUsed:true}})
      if(consumed.count!==1)throw Error('RESET_ALREADY_USED')
      await tx.users.update({where:{id:otpRecord.userId!},data:{passwordHash:hashedPassword}})
      await tx.sessions.deleteMany({where:{userId:otpRecord.userId!}})
      await tx.otpCodes.updateMany({where:{userId:otpRecord.userId!,purpose:{in:['reset_password_token','reset_password','2fa_login']},isUsed:false},data:{isUsed:true}})
    })

    return NextResponse.json({ 
      success: true, 
      message: 'Password updated successfully' 
    })
  } catch (error) {
    if(error instanceof Error&&error.message==='RESET_ALREADY_USED')return NextResponse.json({error:'Invalid or expired reset token'},{status:400})
    console.error('Reset password error')
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
