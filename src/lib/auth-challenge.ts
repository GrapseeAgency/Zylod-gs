import { createHash } from 'node:crypto'
import { db } from '@/lib/db'
import { assertDeliveryAvailable, channelFor, deliverAuthCredential } from '@/lib/auth-delivery'

export function credentialHash(value: string) {
  return createHash('sha256').update(value).digest('hex')
}

/** Create only a deliverable, purpose-bound challenge. Failed dispatch invalidates its record. */
export async function issueAuthChallenge(input: { recipient: string; purpose: string; userId?: string | null; credential: string; expiresAt: Date }, requestUrl: string) {
  assertDeliveryAvailable(channelFor(input.recipient), requestUrl)
  const challenge = await db.otpCodes.create({ data: {
    userId: input.userId ?? null, phoneOrEmail: input.recipient, purpose: input.purpose,
    codeHash: credentialHash(input.credential), expiresAt: input.expiresAt,
  } })
  try {
    return await deliverAuthCredential({recipient:input.recipient,purpose:input.purpose,credential:input.credential,expiresAt:input.expiresAt}, requestUrl)
  } catch (error) {
    await db.otpCodes.updateMany({where:{id:challenge.id},data:{isUsed:true}})
    throw error
  }
}
