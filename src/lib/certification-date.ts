/** These labels interpret supplier-filed dates only; they do not certify compliance. */
export const CERTIFICATION_EXPIRING_WINDOW_MS = 30 * 24 * 60 * 60 * 1000
export const certStatuses=['active','expiring_soon','expired','not_yet_issued','no_expiry_recorded','inconsistent_dates'] as const
export type CertificationStatus=typeof certStatuses[number]
export const certStatusLabel:Record<CertificationStatus,string>={
  active:'Within filed dates',expiring_soon:'Expiry approaching',expired:'Filed expiry passed',
  not_yet_issued:'Future issue date',no_expiry_recorded:'No expiry recorded',inconsistent_dates:'Conflicting filed dates',
}
export function certificationStatus(issuedAt:Date,expiresAt:Date|null,now:Date=new Date()):CertificationStatus{
  if(!Number.isFinite(issuedAt.getTime()) || (expiresAt&&(!Number.isFinite(expiresAt.getTime())||expiresAt<=issuedAt)))return 'inconsistent_dates'
  if(issuedAt>now)return 'not_yet_issued'
  if(!expiresAt)return 'no_expiry_recorded'
  if(expiresAt<=now)return 'expired'
  if(expiresAt.getTime()-now.getTime()<=CERTIFICATION_EXPIRING_WINDOW_MS)return 'expiring_soon'
  return 'active'
}
