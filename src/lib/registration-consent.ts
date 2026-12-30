import { createHash } from 'node:crypto'
import type { legalDocuments, Prisma } from '@prisma/client'
import { z } from 'zod'

const ref = z.object({ id: z.string().min(1).max(200), version: z.string().min(1).max(200), revisionId: z.string().regex(/^[a-f0-9]{64}$/) })
const input = z.object({ accepted: z.literal(true), uiLanguage: z.enum(['bn-BD', 'en']), terms: ref, privacy: ref })
type Consent = z.infer<typeof input>

export class RegistrationConsentError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message) }
}

// Legacy clients omit the field. Never create acknowledgments on their behalf.
export function parseRegistrationConsent(value: unknown): Consent | undefined {
  if (value === undefined) return undefined
  const parsed = input.safeParse(value)
  if (!parsed.success) throw new RegistrationConsentError(400, 'REGISTRATION_CONSENT_INVALID', 'Confirm the published terms and privacy policy before continuing.')
  return parsed.data
}

// Publication IDs and human version labels can survive an in-place content edit.
// Include both actual language texts, including null where no translation exists.
// A no-op save does not change the wording the buyer read.
export function policyRevision(doc: legalDocuments) {
  const snapshot = JSON.stringify({
    id: doc.id, docType: doc.docType, version: doc.version, effectiveDate: doc.effectiveDate.toISOString(),
    titleEn: doc.titleEn, titleBn: doc.titleBn, contentEn: doc.contentEn, contentBn: doc.contentBn,
  })
  return { revisionId: createHash('sha256').update(snapshot).digest('hex'), snapshot }
}

export async function resolveRegistrationConsent(tx: Prisma.TransactionClient, submitted: Consent) {
  const documents = await tx.legalDocuments.findMany({ where: { isActive: true, docType: { in: ['terms_of_service', 'privacy_policy'] } } })
  function resolve(type: 'terms_of_service' | 'privacy_policy', reviewed: Consent['terms']) {
    const doc = documents.find(row => row.docType === type)
    if (!doc || (!doc.contentEn.trim() && !doc.contentBn?.trim())) {
      throw new RegistrationConsentError(503, 'REGISTRATION_POLICIES_UNAVAILABLE', 'The published registration policies are unavailable.')
    }
    const revision = policyRevision(doc)
    if (doc.id !== reviewed.id || doc.version !== reviewed.version || revision.revisionId !== reviewed.revisionId) {
      throw new RegistrationConsentError(409, 'REGISTRATION_POLICIES_CHANGED', 'The registration policies changed. Review the current documents before continuing.')
    }
    return { reference: { id: doc.id, version: doc.version, revisionId: revision.revisionId }, revision }
  }
  const terms = resolve('terms_of_service', submitted.terms)
  const privacy = resolve('privacy_policy', submitted.privacy)
  return { terms, privacy, uiLanguage: submitted.uiLanguage }
}

export async function recordRegistrationConsent(tx: Prisma.TransactionClient, userId: string, consent: Awaited<ReturnType<typeof resolveRegistrationConsent>>) {
  for (const { revision } of [consent.terms, consent.privacy]) {
    await tx.acknowledgedPolicyRevisions.upsert({ where: {revisionId: revision.revisionId}, create: revision, update: {} })
  }
  const receipt = await tx.registrationPolicyReceipts.create({
    data: { userId, uiLanguage: consent.uiLanguage, termsRevisionId: consent.terms.revision.revisionId, privacyRevisionId: consent.privacy.revision.revisionId },
    select: { id: true, acceptedAt: true, uiLanguage: true },
  })
  return { ...receipt, terms: consent.terms.reference, privacy: consent.privacy.reference }
}
