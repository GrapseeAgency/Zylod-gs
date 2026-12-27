import { randomInt } from 'node:crypto'

export type DeliveryChannel = 'sms' | 'email'
export class AuthDeliveryError extends Error {
  constructor(public readonly code: 'DELIVERY_UNCONFIGURED' | 'DELIVERY_FAILED' | 'INVALID_RECIPIENT') {
    super(code === 'DELIVERY_UNCONFIGURED' ? 'This verification channel is not configured. Please try another sign-in method or contact support.' :
      code === 'INVALID_RECIPIENT' ? 'Enter a valid email address or international phone number.' :
        'The verification service could not accept the message. Please try again.')
  }
}

export function normalizeRecipient(value: unknown): string {
  if (typeof value !== 'string') throw new AuthDeliveryError('INVALID_RECIPIENT')
  const target = value.trim()
  if (target.includes('@') && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target) && target.length <= 254) return target.toLowerCase()
  if (/^\+[1-9]\d{7,14}$/.test(target)) return target
  throw new AuthDeliveryError('INVALID_RECIPIENT')
}

export const channelFor = (recipient: string): DeliveryChannel => recipient.includes('@') ? 'email' : 'sms'
export const generateCode = () => randomInt(100000, 1000000).toString()

export function localFixtureDelivery(requestUrl: string): boolean {
  return process.env.NODE_ENV === 'development' && process.env.ZYLOD_AUTH_FIXTURE_MODE === '1' &&
    ['localhost', '127.0.0.1'].includes(new URL(requestUrl).hostname)
}

function endpoint(channel: DeliveryChannel, requestUrl: string) {
  const prefix = channel === 'sms' ? 'AUTH_SMS' : 'AUTH_EMAIL'
  const token = process.env[prefix + '_TOKEN']
  const raw = process.env[prefix + '_URL']
  if (!token || !raw) throw new AuthDeliveryError('DELIVERY_UNCONFIGURED')
  let url: URL
  try { url = new URL(raw) } catch { throw new AuthDeliveryError('DELIVERY_UNCONFIGURED') }
  const localTest = process.env.NODE_ENV === 'development' &&
    ['127.0.0.1', 'localhost'].includes(new URL(requestUrl).hostname) &&
    ['127.0.0.1', 'localhost'].includes(url.hostname) && url.protocol === 'http:'
  if ((!localTest && url.protocol !== 'https:') || url.username || url.password) throw new AuthDeliveryError('DELIVERY_UNCONFIGURED')
  return { url, token }
}

/** Preflight this before creating a challenge or returning generic success. */
export function assertDeliveryAvailable(channel: DeliveryChannel, requestUrl: string) {
  if (!localFixtureDelivery(requestUrl)) endpoint(channel, requestUrl)
}

/** Our operator's authenticated transport adapter must return {accepted:true}.
 * Accepted means queued by the configured relay, not guaranteed inbox receipt.
 * Fixture mode (explicitly development + loopback only) returns the test credential
 * without dispatching anything. Production never echoes credentials.
 */
export async function deliverAuthCredential(input: { recipient: string; purpose: string; credential: string; expiresAt: Date }, requestUrl: string): Promise<'fixture' | 'accepted'> {
  if (localFixtureDelivery(requestUrl)) return 'fixture'
  const channel = channelFor(input.recipient)
  const { url, token } = endpoint(channel, requestUrl)
  try {
    const response = await fetch(url, {
      method: 'POST', redirect: 'error', cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ channel, ...input, expiresAt: input.expiresAt.toISOString() }),
      signal: AbortSignal.timeout(8000),
    })
    const result = response.ok ? await response.json() : null
    if (result?.accepted !== true) throw Error('not accepted')
    return 'accepted'
  } catch { throw new AuthDeliveryError('DELIVERY_FAILED') }
}
