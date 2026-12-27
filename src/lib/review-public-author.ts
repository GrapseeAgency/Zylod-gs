import type { Prisma } from '@prisma/client'

/** Only the public profile identity already associated with an actual stored
 * review/reply author. Do not invent a buyer profile for a supplier response. */
export const publicReviewActorSelect = {
  id: true, userType: true,
  buyerProfile: { select: { fullName: true, businessName: true, businessType: true } },
  supplierProfile: { select: { companyName: true } },
} as const satisfies Prisma.usersSelect
export type PublicReviewActor = Prisma.usersGetPayload<{ select: typeof publicReviewActorSelect }>
export function reviewPublicAuthor(actor: PublicReviewActor) {
  const companyName = actor.userType === 'supplier' ? actor.supplierProfile?.companyName || null
    : actor.userType === 'buyer' ? actor.buyerProfile?.businessName || null : null
  const displayName = actor.userType === 'supplier' ? companyName
    : actor.userType === 'buyer' ? actor.buyerProfile?.fullName || companyName : null
  return { role: actor.userType, displayName, companyName }
}
