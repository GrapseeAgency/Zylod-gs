import { NextResponse } from 'next/server'
import { isCheckoutBusy } from './checkout-write'
export class InspectionLifecycleError extends Error {
  constructor(message: string, readonly status = 409, readonly inspectionId?: string) { super(message) }
}
export function inspectionLifecycleError(error: unknown) {
  if (error instanceof InspectionLifecycleError) return NextResponse.json({ error: error.message,
    ...(error.inspectionId ? { inspectionId: error.inspectionId } : {}) }, { status: error.status })
  if (isCheckoutBusy(error)) return NextResponse.json({ error: 'This inspection is temporarily being updated. Reload and try again.' }, { status: 503, headers: { 'Retry-After': '2' } })
  return null
}
