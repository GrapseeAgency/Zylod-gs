import { ProfileIntegrityError,updateSupplierIdentity } from '@/lib/profile-identity'
import { invalidateKycCaches,reviewDocumentUrl } from '@/lib/kyc-private'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'

/**
 * GET  /api/profile/tax — real tax identifiers stored on the caller's
 *      supplierProfiles row + the tax-relevant verification documents they
 *      actually uploaded. Fields with no backend storage are reported as
 *      null/empty instead of fabricated values.
 * PUT/PATCH /api/profile/tax — persist { taxId, vatNumber } for suppliers
 *      WITH a profile. Buyers have no tax storage (no schema backing without
 *      a migration) so the write honestly reports 501 instead of echoing the
 *      body as fake success. Every change is audit-logged.
 */

const taxWriteSchema = z
  .object({
    taxId: z.string().trim().min(1).max(50).optional(),
    vatNumber: z.string().trim().min(1).max(50).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'At least one of taxId or vatNumber is required',
  })

export async function GET(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  const rl = checkRateLimit(request, 'profile-tax', 30, 60 * 1000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const userId = auth.user.id
    const user = await db.users.findUnique({
      where: { id: userId },
      include: {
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

    const tin = user.supplierProfile?.tinNumber || null
    const docs = (user.supplierProfile?.verificationDocuments || [])
      .filter((d) => d.documentType.toLowerCase().includes('tax') || d.documentType.toLowerCase().includes('tin'))
      .map((d) => ({
        id: d.id,
        name: d.documentType,
        type: d.documentType,
        url:reviewDocumentUrl(d.id,d.fileUrl),
        date: d.uploadedAt.toISOString().slice(0, 10),
        size: d.fileSize || 'N/A',
      }))

    return NextResponse.json({
      success: true,
      data: {
        taxId:tin,
        taxIdStatus:tin?'recorded_requires_review_if_legacy':'not_recorded',
        vatNumber:null,vatNumberSupported:false,
        // No business-entity-type field exists anywhere in the schema — the
        // old hardcoded 'Private Enterprise' was fabricated. Honest null.
        businessEntityType: null,
        taxJurisdiction:null,
        filingStatus:'Not independently verified',
        documents: docs,
        // Factual absence: no exemption certificate is on file for anyone.
        exemption:{status:'Not recorded',hasCertificate:false},
        complianceAlerts: [],
      },
    })
  } catch (error) {
    console.error('Tax GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

async function handleTaxUpdate(request: NextRequest) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  }

  const rl = checkRateLimit(request, 'profile-tax', 30, 60 * 1000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const parsed = taxWriteSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      const first = parsed.error.issues[0]
      return NextResponse.json(
        { error: first ? `${first.path.join('.') || 'body'}: ${first.message}` : 'Invalid request body' },
        { status: 400 }
      )
    }

    // Honest limitation: only supplierProfiles has tax storage. Buyer accounts
    // cannot persist tax data, so instead of the old fake success we report
    // the truth.
    if (auth.user.userType !== 'supplier') {
      return NextResponse.json(
        { error: 'Not implemented yet — requires backend support' },
        { status: 501 }
      )
    }

    if(parsed.data.vatNumber!==undefined)return NextResponse.json({error:'VAT registration number storage and verification are not supported. No tax identifiers were changed.',code:'VAT_ID_NOT_SUPPORTED'},{status:501})
    const userId=auth.user.id
    const result=await db.$transaction(tx=>updateSupplierIdentity(tx,userId,{tinNumber:parsed.data.taxId}))
    if(result.changed)invalidateKycCaches()
    const updated=result.profile

    return NextResponse.json({
      success: true,
      message: result.changed?'TIN recorded; the relevant KYC document must be reviewed.':'TIN unchanged',
      data: {
        taxId:updated.tinNumber||null,
        taxIdStatus:'recorded_requires_review_if_legacy',vatNumber:null,vatNumberSupported:false,
      },
    })
  } catch (error) {
    if(error instanceof ProfileIntegrityError)return NextResponse.json({error:error.message,code:error.code},{status:error.status})
    console.error('Tax update error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function PUT(request: NextRequest) {
  const rl = checkRateLimit(request, 'profile-tax-write', 30, 60000)
  if (!rl.ok) return rateLimitResponse(rl)

  return handleTaxUpdate(request)
}

export async function PATCH(request: NextRequest) {
  const rl = checkRateLimit(request, 'profile-tax-write', 30, 60000)
  if (!rl.ok) return rateLimitResponse(rl)

  return handleTaxUpdate(request)
}
