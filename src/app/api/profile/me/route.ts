import { z } from 'zod'
import { assertUnchangedContact, ProfileIntegrityError,updateSupplierIdentity,updateBuyerIdentity } from '@/lib/profile-identity'
import { invalidateKycCaches } from '@/lib/kyc-private'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'

export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request)
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
    }

    const user = await db.users.findUnique({
      where: { id: auth.user.id },
      include: {
        buyerProfile: true,
        supplierProfile: true,
        _count: {
          select: {
            orders: true,
            reviews: true,
            rfqRequests: true,
          },
        },
      },
    })

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 })
    }

    const isSupplier = user.userType === 'supplier'

    let profileCompletionPct = user.userType === 'buyer'
      ? (user.buyerProfile?.profileCompletionPct ?? 0)
      : isSupplier
        ? (user.supplierProfile?.verificationStatus === 'approved' ? 100 : 60)
        : 0

    return NextResponse.json({
      success: true,
      data: {
        id: user.id,
        userType: user.userType,
        email: user.email,
        phone: user.phone,
        fullName: user.buyerProfile?.fullName || user.supplierProfile?.companyName || user.email?.split('@')[0] || null,
        avatarUrl: (user as any).avatarUrl || null,
        isEmailVerified: user.isEmailVerified,
        isPhoneVerified: user.isPhoneVerified,
        accountStatus: user.accountStatus,
        isProfileComplete: profileCompletionPct >= 100,
        profileCompletionPct,
        buyerProfile: user.buyerProfile
          ? {
              fullName: user.buyerProfile.fullName,
              businessName: user.buyerProfile.businessName,
              businessType: user.buyerProfile.businessType,
            }
          : null,
        supplierProfile: user.supplierProfile
          ? {
              id: user.supplierProfile.id,
              companyName: user.supplierProfile.companyName,
              contactPersonName: user.supplierProfile.bankAccountName,
              verificationStatus: user.supplierProfile.verificationStatus,
              rejectionReason: user.supplierProfile.rejectionReason,
              slug: user.supplierProfile.companyName?.toLowerCase().replace(/\s+/g, '-') || 'supplier',
              ratingAvg: user.supplierProfile.ratingAvg,
              ratingCount: user.supplierProfile.ratingCount,
              tradeLicenseNumber: user.supplierProfile.tradeLicenseNumber,
            }
          : null,
        stats: {
          totalOrders: user._count.orders,
          totalReviews: user._count.reviews,
          totalQuoteRequests: user._count.rfqRequests,
        },
        createdAt: user.createdAt,
      },
    })
  } catch (error) {
    console.error('Profile me error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

async function handleProfileUpdate(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request)
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
    }

    const parsed=z.object({
      fullName:z.string().trim().max(120).optional(),email:z.string().trim().max(254).nullable().optional(),phone:z.string().trim().max(32).nullable().optional(),
      companyName:z.string().trim().max(120).optional(),businessName:z.string().trim().max(120).optional(),businessType:z.string().trim().max(80).optional(),
      tradeLicenseNumber:z.string().trim().max(60).optional(),avatarUrl:z.null().optional(),
    }).strict().safeParse(await request.json().catch(()=>null))
    if(!parsed.success)return NextResponse.json({error:'Invalid profile fields',issues:parsed.error.flatten().fieldErrors},{status:400})
    const {fullName,email,phone,companyName,businessName,businessType,tradeLicenseNumber,avatarUrl}=parsed.data
    if(avatarUrl===null)return NextResponse.json({error:'Review the current public photo before removing it.',code:'REVIEW_AVATAR_WITH_ORIGINAL_KEY'},{status:428})
    const actor=auth.user
    const result=await db.$transaction(async tx=>{
      const current=await tx.users.findUnique({where:{id:actor.id},select:{id:true,userType:true,email:true,phone:true}})
      if(!current)throw new ProfileIntegrityError('User not found',404)
      assertUnchangedContact(current,{email,phone})
      let kycChanged=false
      if(current.userType==='buyer'){
        if(fullName||businessName||businessType)await updateBuyerIdentity(tx,actor.id,{fullName,businessName,businessType},current.email?.split('@')[0]||'Buyer')
      }else if(current.userType==='supplier'){
        if(companyName||fullName||tradeLicenseNumber){
          const changed=await updateSupplierIdentity(tx,actor.id,{companyName:companyName||fullName||undefined,tradeLicenseNumber:tradeLicenseNumber||undefined})
          kycChanged=changed.changed
        }
      }else if(fullName||companyName||businessName||businessType||tradeLicenseNumber){
        throw new ProfileIntegrityError('Business profile changes are only available to buyers and suppliers',403)
      }
      const updated=await tx.users.findUnique({where:{id:actor.id},include:{buyerProfile:true,supplierProfile:true}})
      return {updated,kycChanged}
    })
    if(result.kycChanged)invalidateKycCaches()
    const updated=result.updated

    if (!updated) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 })
    }

    // SECURITY: never echo the raw users row — it carries passwordHash,
    // twoFactorSecret, googleId and suspension metadata. Return a safe
    // projection (profiles only; the same shapes the GET already exposes).
    return NextResponse.json({
      success: true,
      data: {
        id: updated.id,
        userType: updated.userType,
        email: updated.email,
        phone: updated.phone,
        isEmailVerified: updated.isEmailVerified,
        isPhoneVerified: updated.isPhoneVerified,
        buyerProfile: updated.buyerProfile,
        supplierProfile: updated.supplierProfile,
      },
      message: result.kycChanged?'Profile updated; changed supplier identity requires applicable KYC re-review.':'Profile updated successfully',
    })
  } catch (error) {
    if(error instanceof ProfileIntegrityError)return NextResponse.json({error:error.message,code:error.code},{status:error.status})
    console.error('Profile update error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function PUT(request: NextRequest) {
  const rl = checkRateLimit(request, 'profile-me-write', 30, 60000)
  if (!rl.ok) return rateLimitResponse(rl)

  return handleProfileUpdate(request)
}

export async function PATCH(request: NextRequest) {
  const rl = checkRateLimit(request, 'profile-me-write', 30, 60000)
  if (!rl.ok) return rateLimitResponse(rl)

  return handleProfileUpdate(request)
}
