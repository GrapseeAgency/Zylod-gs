import { certificationStatus } from './certification-date'
export { certificationStatus,CERTIFICATION_EXPIRING_WINDOW_MS,type CertificationStatus } from './certification-date'
export const CERTIFICATION_CAP = 12

/** Server-side shape used by every response that serves a certification row. */
export function shapeCertification(c: {
  id: string
  certName: string
  certNumber: string | null
  issuedBy: string
  issuedAt: Date
  expiresAt: Date | null
  documentUrl: string | null
}) {
  return {
    id: c.id,
    certName: c.certName,
    certNumber: c.certNumber,
    issuedBy: c.issuedBy,
    issuedAt: c.issuedAt.toISOString(),
    expiresAt: c.expiresAt ? c.expiresAt.toISOString() : null,
    documentUrl: c.documentUrl,
    status: certificationStatus(c.issuedAt,c.expiresAt),
  }
}
