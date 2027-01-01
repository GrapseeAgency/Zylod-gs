import {releaseSupplierImage,hasRetainedSupplierFiling} from '@/lib/release-supplier-evidence'
import {latestDocument} from '@/lib/profile-verification-evidence'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { REQUIRED_KYC, invalidateKycCaches, revokeApproval, saveKyc, removeKyc, reviewDocumentUrl } from '@/lib/kyc-private'
import { requireUserType } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { resolveSupplierProfile, SUPPLIER_PROFILE_REQUIRED } from '@/lib/supplier-scope'

/**
 * GET  /api/supplier/verification — REAL sellerVerificationDocuments rows for
 *                                 the signed-in supplier + honest progress =
 *                                 fraction of REQUIRED document types whose
 *                                 latest row is actually 'verified'.
 * POST /api/supplier/verification — REAL document upload (multipart): stores
 *                                 the file, creates a pending review row,
 *                                 audit-logged. Replaces the old POST that
 *                                 read formData and discarded it while
 *                                 claiming success.
 */

// Required document types (mirrors the Seller Verification Hub checklist)
const REQUIRED_DOC_TYPES = REQUIRED_KYC
// Optional types the model also accepts
const OPTIONAL_DOC_TYPES = ['nid_back', 'utility_bill'] as const
const ALL_DOC_TYPES = [...REQUIRED_DOC_TYPES, ...OPTIONAL_DOC_TYPES] as const

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024 // 5MB
const ALLOWED_MIME = ['image/jpeg', 'image/png', 'image/webp'] as const

const docTypeSchema = z.enum(ALL_DOC_TYPES)

export async function GET(request: NextRequest) {
  try {
    const auth = await requireUserType(request, ['supplier', 'admin'])
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
    }

    const rl = checkRateLimit(request, 'supplier-verification-get', 60, 60_000)
    if (!rl.ok) return rateLimitResponse(rl)

    const profile = await resolveSupplierProfile(auth.user)
    if (!profile) {
      return NextResponse.json(SUPPLIER_PROFILE_REQUIRED, { status: 403 })
    }

    const documents = await db.sellerVerificationDocuments.findMany({
      where: { supplierId: profile.id },
      orderBy: { uploadedAt: 'desc' },
    })

    // Honest progress: only 'verified' rows count, and only for required types.
    const verifiedRequired=REQUIRED_DOC_TYPES.filter(type=>{
      const latest=latestDocument(documents,type).row
      return latest?.status==='verified'&&Boolean(reviewDocumentUrl(latest.id,latest.fileUrl))
    }).length
    const totalRequired = REQUIRED_DOC_TYPES.length

    return NextResponse.json({
      success: true,
      data: documents.map(d=>({...d,fileUrl:reviewDocumentUrl(d.id,d.fileUrl)})),
      progress: {
        verifiedRequired,
        totalRequired,
        percent: Math.min(100, Math.round((verifiedRequired / totalRequired) * 100)),
        requiredTypes: REQUIRED_DOC_TYPES,
      },
    })
  } catch (error) {
    console.error('Supplier verification GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireUserType(request, ['supplier', 'admin'])
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
    }

    const rl = checkRateLimit(request, 'supplier-verification-post', 10, 5 * 60_000)
    if (!rl.ok) return rateLimitResponse(rl)

    const profile = await resolveSupplierProfile(auth.user)
    if (!profile) {
      return NextResponse.json(SUPPLIER_PROFILE_REQUIRED, { status: 403 })
    }

    const formData = await request.formData().catch(() => null)
    if (!formData) {
      return NextResponse.json({ error: 'Expected multipart/form-data with a file' }, { status: 400 })
    }

    const typeResult = docTypeSchema.safeParse(String(formData.get('type') || ''))
    if (!typeResult.success) {
      return NextResponse.json(
        { error: `Invalid document type. Accepted: ${ALL_DOC_TYPES.join(', ')}` },
        { status: 400 }
      )
    }
    const documentType = typeResult.data

    if(documentType==='tin_certificate'&&await db.sellerVerificationDocuments.count({where:{supplierId:profile.id,documentType}}))return NextResponse.json({error:'Review the existing certificate history before adding a version.',code:'REVIEW_TAX_CERTIFICATE',path:'/api/profile/tax/documents/filings'},{status:428})
    if(documentType!=='tin_certificate'&&await hasRetainedSupplierFiling(db,profile.id,documentType))return reviewedHistoryResponse()
    const file = formData.get('file')
    if (!(file instanceof File) || file.size === 0) {
      return NextResponse.json({ error: 'No document file provided' }, { status: 400 })
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        { error: `File too large (max ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))}MB)`, sizeBytes: file.size },
        { status: 413 }
      )
    }
    if (!ALLOWED_MIME.includes(file.type as (typeof ALLOWED_MIME)[number])) {
      return NextResponse.json(
        { error: 'Only JPG, PNG, or WebP images are accepted' },
        { status: 400 }
      )
    }

    const bytes = Buffer.from(await file.arrayBuffer())
    const reference = await saveKyc(bytes,file.type)

    // A resubmission REPLACES the previous document of the same type (the old
    // row is removed so the checklist reflects the latest real submission).
    const previous = await db.sellerVerificationDocuments.findMany({where:{supplierId:profile.id,documentType},select:{fileUrl:true}})
    const row = await db.$transaction(async (tx) => {
      // Legacy onboarding can file the FIRST TIN image. It must never erase
      // older evidence or overwrite a concurrent reviewed submission.
      if(documentType==='tin_certificate'&&await tx.sellerVerificationDocuments.count({where:{supplierId:profile.id,documentType}}))throw Error('REVIEW_TAX_CERTIFICATE')
      // Re-read inside the transaction: a protected reviewed version may
      // have been filed after multipart validation and staging the new image.
      if(documentType!=='tin_certificate'&&await hasRetainedSupplierFiling(tx,profile.id,documentType))throw Error('REVIEW_EXISTING_SELLER_EVIDENCE')
      await revokeApproval(tx,profile.id)
      if(documentType!=='tin_certificate')await tx.sellerVerificationDocuments.deleteMany({
        where: { supplierId: profile.id, documentType },
      })
      return tx.sellerVerificationDocuments.create({
        data: {
          supplierId: profile.id,
          documentType,
          fileName: file.name.slice(0,200) || "Verification document",
          fileUrl: reference,
          fileSize: String(bytes.length),
          // Real review pipeline: every new document starts as 'pending'.
          status: 'pending',
        },
      })
    }).catch(async err=>{await removeKyc(reference);throw err})
    if(documentType!=='tin_certificate')await Promise.all(previous.map(d=>releaseSupplierImage(d.fileUrl)))
    invalidateKycCaches()

    await db.auditLogs.create({
      data: {
        actorId: auth.user.id,
        action: 'verification_document_uploaded',
        entityType: 'sellerVerificationDocuments',
        entityId: row.id,
        metadata: JSON.stringify({
          supplierId: profile.id,
          documentType,
          sizeBytes: bytes.length,
        }),
      },
    })

    return NextResponse.json({ success: true, data: {...row,fileUrl:reviewDocumentUrl(row.id,row.fileUrl)} }, { status: 201 })
  } catch (error) {
    if(error instanceof Error&&error.message==='REVIEW_EXISTING_SELLER_EVIDENCE')return reviewedHistoryResponse()
    if(error instanceof Error&&error.message==='REVIEW_TAX_CERTIFICATE')return NextResponse.json({error:'Review the current certificate history first.',code:'REVIEW_TAX_CERTIFICATE'},{status:428})
    if (error instanceof Error && error.message==='INVALID_KYC_IMAGE') return NextResponse.json({error:'Upload a valid JPEG, PNG or WebP image'},{status:400})
    if (error instanceof Error && error.message==='KYC_STORAGE_UNCONFIGURED') return NextResponse.json({error:'Private verification storage is unavailable'},{status:503})
    console.error('Supplier verification POST error')
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

function reviewedHistoryResponse(){return NextResponse.json({error:'Open the current private verification history to review a new filing. No existing document was removed.',code:'REVIEW_EXISTING_SELLER_EVIDENCE',path:'/api/supplier/verification-register'},{status:428,headers:{'Cache-Control':'private, no-store'}})}
