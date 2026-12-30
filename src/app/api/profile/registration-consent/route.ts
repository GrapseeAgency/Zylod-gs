import { z } from 'zod'
import { NextRequest, NextResponse } from 'next/server'
import { authenticateRequest } from '@/lib/auth'
import { db } from '@/lib/db'

const recordedDocument = z.object({
  id: z.string(), docType: z.enum(['terms_of_service','privacy_policy']), version: z.string(),
  effectiveDate: z.string(), titleEn: z.string(), titleBn: z.string().nullable(),
  contentEn: z.string(), contentBn: z.string().nullable(),
})

// Recover a committed acknowledgment after login; never repeat registration to
// invent evidence. Historical text is available only when explicitly requested.
export async function GET(request: NextRequest) {
  const headers = { 'Cache-Control': 'private, no-store' }
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({error: auth.error || 'Authentication required'}, {status:401, headers})
  }
  const which = request.nextUrl.searchParams.get('document')
  if (which !== null && which !== 'terms' && which !== 'privacy') {
    return NextResponse.json({error:'Choose terms or privacy.'}, {status:400, headers})
  }
  try {
    const receipt = await db.registrationPolicyReceipts.findUnique({
      where: {userId:auth.user.id},
      select: {id:true,acceptedAt:true,uiLanguage:true,terms:true,privacy:true},
    })
    if (!receipt) {
      return which === null
        ? NextResponse.json({success:true,data:{registrationConsent:null}}, {headers})
        : NextResponse.json({error:'No registration policy acknowledgment recorded.'}, {status:404,headers})
    }

    // These snapshots were recorded by the registration transaction, not
    // fetched from today's policy records; a withdrawn version is still history.
    const snapshots = {
      terms: recordedDocument.parse(JSON.parse(receipt.terms.snapshot)),
      privacy: recordedDocument.parse(JSON.parse(receipt.privacy.snapshot)),
    }
    if (snapshots.terms.docType !== 'terms_of_service' || snapshots.privacy.docType !== 'privacy_policy') {
      throw new Error('Receipt contains incomplete policy evidence')
    }
    const reference = (key:'terms'|'privacy') => ({
      id:snapshots[key].id,version:snapshots[key].version,revisionId:receipt[key].revisionId,
    })
    const registrationConsent = {id:receipt.id,acceptedAt:receipt.acceptedAt,uiLanguage:receipt.uiLanguage,terms:reference('terms'),privacy:reference('privacy')}
    return NextResponse.json({success:true,data:{
      registrationConsent,
      ...(which ? {document:{...snapshots[which],revisionId:receipt[which].revisionId}} : {}),
    }}, {headers})
  } catch {
    return NextResponse.json({error:'Could not load the recorded registration acknowledgment.'}, {status:500,headers})
  }
}
