import {verifiedRecordedContact} from '@/lib/account-contact-evidence'
import { NextRequest,NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest,createSession,getClientIP,setAuthCookie } from '@/lib/auth'
import { credentialHash } from '@/lib/auth-challenge'
import { verifyTOTPCode } from '@/lib/totp'
import { checkRateLimit,rateLimitResponse } from '@/lib/rate-limit'

export async function POST(request:NextRequest){
  const rl=checkRateLimit(request,'auth-2fa-verify',10,900000)
  if(!rl.ok)return rateLimitResponse(rl)
  try{
    const {userId,code,method='authenticator',challengeToken}=await request.json()
    if(typeof userId!=='string'||typeof code!=='string'||!/^\d{6}$/.test(code)) return NextResponse.json({error:'A user and six-digit code are required'},{status:400})
    if(method!=='authenticator')return NextResponse.json({error:'SMS two-factor authentication is unavailable.',code:'SMS_2FA_UNAVAILABLE'},{status:503})
    const user=await db.users.findUnique({where:{id:userId}})
    if(!user||user.accountStatus!=='active'||!user.twoFactorSecret) return NextResponse.json({error:'Verification unavailable'},{status:403})
    const auth=await authenticateRequest(request)
    if(!user.isTwoFactorEnabled){
      if(!auth.authenticated||auth.user?.id!==userId)return NextResponse.json({error:'Sign in to finish authenticator setup'},{status:401})
      if(!verifyTOTPCode(user.twoFactorSecret,code))return NextResponse.json({error:'Invalid verification code'},{status:400})
      await db.users.update({where:{id:userId},data:{isTwoFactorEnabled:true}})
      return NextResponse.json({success:true,message:'Authenticator enabled'})
    }
    const challenge=challengeToken??request.cookies.get('zylod-2fa-challenge')?.value
    if(typeof challenge!=='string'||!(/^[a-f0-9]{64}$/.test(challenge))) return NextResponse.json({error:'Start a new password sign-in',code:'LOGIN_CHALLENGE_REQUIRED'},{status:401})
    const where={userId,purpose:'2fa_login',codeHash:credentialHash(challenge),isUsed:false,expiresAt:{gt:new Date()}}
    const record=await db.otpCodes.findFirst({where})
    if(!record)return NextResponse.json({error:'Sign-in challenge expired or already used',code:'LOGIN_CHALLENGE_REQUIRED'},{status:401})
    if(!verifyTOTPCode(user.twoFactorSecret,code))return NextResponse.json({error:'Invalid verification code'},{status:400})
    const consumed=await db.otpCodes.updateMany({where:{id:record.id,...where},data:{isUsed:true}})
    if(consumed.count!==1)return NextResponse.json({error:'Sign-in challenge already used',code:'LOGIN_CHALLENGE_REQUIRED'},{status:401})
    const token=await createSession(userId,getClientIP(request),request.headers.get('user-agent')||undefined, new Date())
    const response=NextResponse.json({success:true,token,user:{id:user.id,userType:user.userType,email:user.email,phone:user.phone,authProvider:user.authProvider,accountStatus:user.accountStatus,isEmailVerified:verifiedRecordedContact(user.email,user.isEmailVerified),isPhoneVerified:verifiedRecordedContact(user.phone,user.isPhoneVerified)}})
    response.cookies.set({name:'zylod-2fa-challenge',value:'',httpOnly:true,sameSite:'strict',secure:process.env.NODE_ENV==='production',path:'/api/auth/2fa/verify',maxAge:0})
    setAuthCookie(response,token)
    return response
  }catch{
    return NextResponse.json({error:'Authenticator verification failed'},{status:500})
  }
}
