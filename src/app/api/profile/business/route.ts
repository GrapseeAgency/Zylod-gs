import { reviewDocumentUrl } from '@/lib/kyc-private'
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
 * The former whole-form writer cannot identify which fields were reviewed.
 * Point callers at the scoped identity / license command rather than guessing.
 */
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
      select:{userType:true,buyerProfile:{select:{businessName:true,businessType:true}},supplierProfile:{select:{companyName:true,tradeLicenseNumber:true,verificationDocuments:{select:{id:true,documentType:true,fileSize:true,status:true,fileUrl:true},orderBy:[{uploadedAt:'desc'},{id:'desc'}]}}}},
    })

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 })
    }

    const isSupplier = user.userType === 'supplier'
    const docs = user.supplierProfile?.verificationDocuments || []

    if(!['buyer','supplier'].includes(user.userType))return NextResponse.json({error:'Buyer or supplier business profile required'},{status:403})
    const profileData = {
      ownerId:userId,role:user.userType,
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
        size: doc.fileSize || null,
        type: doc.documentType,
        status: doc.status,
        url: reviewDocumentUrl(doc.id,doc.fileUrl),
      })),
    }

    return NextResponse.json({ success: true, data: profileData },{headers:{'Cache-Control':'private, no-store'}})
  } catch (error) {
    console.error('Business GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

async function reviewRequired(request:NextRequest){
  const auth=await authenticateRequest(request)
  if(!auth.authenticated||!auth.user)return NextResponse.json({error:'Authentication required'},{status:401})
  if(!['buyer','supplier'].includes(auth.user.userType))return NextResponse.json({error:'Buyer or supplier required'},{status:403})
  return NextResponse.json({error:'Review only the fields to change. This whole-business form did not save anything.',code:'REVIEW_BUSINESS_FIELDS',identityPath:'/api/profile/identity',licensePath:auth.user.userType==='supplier'?'/api/profile/business/license':null},{status:428,headers:{'Cache-Control':'private, no-store'}})
}
export const PUT=reviewRequired
export const PATCH=reviewRequired
