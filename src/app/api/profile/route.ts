import { z } from 'zod'
import { assertUnchangedContact,ProfileIntegrityError,updateSupplierIdentity,updateBuyerIdentity } from '@/lib/profile-identity'
import { invalidateKycCaches } from '@/lib/kyc-private'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'

export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request)
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    }
    const userId = auth.user.id

    const user = await db.users.findUnique({
      where: { id: userId },
      include: {
        buyerProfile: true,
        supplierProfile: {omit:{tinNumber:true}},
        addresses: true,
      },
    })

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 })
    }

    return NextResponse.json({
      success: true,
      data: {
        id: user.id,
        userType: user.userType,
        email: user.email,
        phone: user.phone,
        authProvider: user.authProvider,
        accountStatus: user.accountStatus,
        isEmailVerified: user.isEmailVerified,
        isPhoneVerified: user.isPhoneVerified,
        createdAt: user.createdAt,
        buyerProfile: user.buyerProfile,
        supplierProfile: user.supplierProfile,
        addresses: user.addresses,
      },
    })
  } catch (error) {
    console.error('Profile GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function PUT(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request)
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    }
    const rl = checkRateLimit(request, 'profile-write', 30, 60000)
    if (!rl.ok) return rateLimitResponse(rl)

    const userId = auth.user.id

    const parsed=z.object({
      email:z.string().trim().max(254).nullable().optional(),phone:z.string().trim().max(32).nullable().optional(),
      buyerProfile:z.object({fullName:z.string().trim().max(120).optional(),businessName:z.string().trim().max(120).optional(),businessType:z.string().trim().max(80).optional()}).strict().optional(),
      supplierProfile:z.object({companyName:z.string().trim().max(120).optional(),bankAccountName:z.string().trim().max(120).optional(),bankAccountNumber:z.string().trim().max(60).optional(),bankName:z.string().trim().max(100).optional(),branch:z.string().trim().max(100).optional()}).strict().optional()
    }).strict().safeParse(await request.json().catch(()=>null))
    if(!parsed.success)return NextResponse.json({error:'Invalid profile fields',issues:parsed.error.flatten().fieldErrors},{status:400})
    const body=parsed.data
    const result=await db.$transaction(async tx=>{
      const current=await tx.users.findUnique({where:{id:userId},select:{id:true,email:true,phone:true,userType:true}})
      if(!current)throw new ProfileIntegrityError('User not found',404)
      assertUnchangedContact(current,body)
      if((body.buyerProfile&&current.userType!=='buyer')||(body.supplierProfile&&current.userType!=='supplier'))throw new ProfileIntegrityError('This profile type does not belong to your account',403)
      if(body.buyerProfile)await updateBuyerIdentity(tx,userId,body.buyerProfile,current.email?.split('@')[0]||'Buyer')
      let kycChanged=false
      if(body.supplierProfile){
        const changed=await updateSupplierIdentity(tx,userId,body.supplierProfile)
        kycChanged=changed.changed
      }
      return {updatedUser:await tx.users.findUnique({where:{id:userId},include:{buyerProfile:true,supplierProfile:{omit:{tinNumber:true}},addresses:true}}),kycChanged}
    })
    if(result.kycChanged)invalidateKycCaches()
    const updatedUser=result.updatedUser

    return NextResponse.json({
      success: true,
      data: updatedUser
        ? {
            id: updatedUser.id,
            userType: updatedUser.userType,
            email: updatedUser.email,
            phone: updatedUser.phone,
            authProvider: updatedUser.authProvider,
            accountStatus: updatedUser.accountStatus,
            isEmailVerified: updatedUser.isEmailVerified,
            isPhoneVerified: updatedUser.isPhoneVerified,
            createdAt: updatedUser.createdAt,
            buyerProfile: updatedUser.buyerProfile,
            supplierProfile: updatedUser.supplierProfile,
            addresses: updatedUser.addresses,
          }
        : null,
    })
  } catch (error) {
    if(error instanceof ProfileIntegrityError)return NextResponse.json({error:error.message,code:error.code},{status:error.status})
    console.error('Profile PUT error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
