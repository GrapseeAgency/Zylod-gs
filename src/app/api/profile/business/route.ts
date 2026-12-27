import {z} from 'zod'
import { ProfileIntegrityError,updateSupplierIdentity,updateBuyerIdentity } from '@/lib/profile-identity'
import { invalidateKycCaches,reviewDocumentUrl } from '@/lib/kyc-private'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'

/**
 * GET /api/profile/business — real business identity stored on the caller's
 * buyerProfiles / supplierProfiles row. The schema has NO street/city/postal
 * columns, so those fields are reported as null instead of the previously
 * hardcoded fabricated address.
 *
 * PUT/PATCH /api/profile/business — persist the fields that actually have
 * backend storage (legalEntityName, tradeLicenseNumber, industryCategory).
 * Address fields have no columns to land in: they are accepted for
 * compatibility, never stored, and reported back in `notPersisted` so no
 * caller can mistake silence for persistence. Every change is audit-logged.
 */

const NON_PERSISTED_ADDRESS_FIELDS = ['streetAddress', 'city', 'postalCode'] as const

export async function GET(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  const rl = checkRateLimit(request, 'profile-business', 30, 60 * 1000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const userId = auth.user.id
    const user = await db.users.findUnique({
      where: { id: userId },
      include: {
        buyerProfile: true,
        supplierProfile: {
          include: {
            verificationDocuments: true,
          },
        },
      },
    })

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 })
    }

    const isSupplier = user.userType === 'supplier'
    const docs = user.supplierProfile?.verificationDocuments || []

    const profileData = {
      legalEntityName: isSupplier ? user.supplierProfile?.companyName || '' : user.buyerProfile?.businessName || '',
      tradeLicenseNumber: isSupplier ? user.supplierProfile?.tradeLicenseNumber || '' : '',
      industryCategory: isSupplier ? null : user.buyerProfile?.businessType || null,
      // No address columns exist in the schema — honest nulls, not invented values.
      streetAddress: null,
      city: null,
      postalCode: null,
      documents: docs.map((doc) => ({
        id: doc.id,
        name: doc.documentType,
        size: doc.fileSize || 'N/A',
        type: doc.documentType,
        status: doc.status,
        url: reviewDocumentUrl(doc.id,doc.fileUrl),
      })),
    }

    return NextResponse.json({ success: true, data: profileData })
  } catch (error) {
    console.error('Business GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

async function handleBusinessUpdate(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  const rl = checkRateLimit(request, 'profile-business', 30, 60 * 1000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const userId = auth.user.id
    const parsed=z.object({
      legalEntityName:z.string().trim().max(120).optional(),
      tradeLicenseNumber:z.string().trim().max(60).optional(),
      industryCategory:z.string().trim().max(80).optional(),
      streetAddress:z.string().trim().max(200).optional(),city:z.string().trim().max(100).optional(),postalCode:z.string().trim().max(20).optional(),
    }).strict().safeParse(await request.json().catch(()=>null))
    if(!parsed.success)return NextResponse.json({error:'Invalid business profile fields',issues:parsed.error.flatten().fieldErrors},{status:400})
    const {legalEntityName,tradeLicenseNumber,industryCategory}=parsed.data
    const notPersisted:string[]=NON_PERSISTED_ADDRESS_FIELDS.filter(f=>Boolean(parsed.data[f]))
    const actor=auth.user
    if(!['buyer','supplier'].includes(actor.userType))return NextResponse.json({error:'Business profile is only available to buyers and suppliers'},{status:403})
    const {result,kycChanged}=await db.$transaction(async tx=>{
      if(actor.userType==='supplier'){
        if(industryCategory)notPersisted.push('industryCategory')
        const updated=await updateSupplierIdentity(tx,userId,{companyName:legalEntityName||undefined,tradeLicenseNumber:tradeLicenseNumber||undefined})
        return {result:{legalEntityName:updated.profile.companyName,tradeLicenseNumber:updated.profile.tradeLicenseNumber,industryCategory:null},kycChanged:updated.changed}
      }
      if(tradeLicenseNumber)notPersisted.push('tradeLicenseNumber')
      const updated=await updateBuyerIdentity(tx,userId,{businessName:legalEntityName||undefined,businessType:industryCategory||undefined},actor.email?.split('@')[0]||'Buyer')
      await tx.auditLogs.create({data:{actorId:userId,action:'profile_business_updated',entityType:'buyerProfiles',entityId:updated.id,metadata:JSON.stringify({keys:Object.keys(parsed.data),notPersisted})}})
      return {result:{legalEntityName:updated.businessName||'',tradeLicenseNumber:'',industryCategory:updated.businessType},kycChanged:false}
    })
    if(kycChanged)invalidateKycCaches()
    return NextResponse.json({
      success: true,
      message: kycChanged?'Business identity updated; applicable KYC documents require review.':'Business profile updated',
      data: result,
      ...(notPersisted.length > 0 ? { notPersisted } : {}),
    })
  } catch (error) {
    if(error instanceof ProfileIntegrityError)return NextResponse.json({error:error.message,code:error.code},{status:error.status})
    console.error('Business update error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function PUT(request: NextRequest) {
  const rl = checkRateLimit(request, 'profile-business-write', 30, 60000)
  if (!rl.ok) return rateLimitResponse(rl)

  return handleBusinessUpdate(request)
}

export async function PATCH(request: NextRequest) {
  const rl = checkRateLimit(request, 'profile-business-write', 30, 60000)
  if (!rl.ok) return rateLimitResponse(rl)

  return handleBusinessUpdate(request)
}
