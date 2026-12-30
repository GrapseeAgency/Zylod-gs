import { NextResponse } from 'next/server'
import { isCheckoutBusy } from './checkout-write'
export class SampleRequestError extends Error {
  constructor(message: string, readonly status = 409, readonly sampleId?: string, readonly code?: string) { super(message) }
}
export function sampleRequestError(error: unknown) {
  if (error instanceof SampleRequestError) return NextResponse.json({ error: error.message, ...(error.code ? {code:error.code}:{}), ...(error.sampleId ? { sampleId: error.sampleId } : {}) }, { status: error.status })
  if (isCheckoutBusy(error)) return NextResponse.json({ error: 'The sample is temporarily being updated. Reload and try again.' }, { status: 503, headers: { 'Retry-After': '2' } })
  return null
}
