import { NextResponse } from 'next/server'
import type { Prisma } from '@prisma/client'
import { broadcastToRoom } from './realtime-broadcast'
import { isCheckoutBusy } from './checkout-write'

export class PrivateQueryError extends Error {
  constructor(message: string, readonly status = 409, readonly code?:string) { super(message) }
}
export function privateQueryError(error: unknown) {
  if (error instanceof PrivateQueryError) return NextResponse.json({ error: error.message,...(error.code?{code:error.code}:{}) }, { status: error.status })
  if (isCheckoutBusy(error)) return NextResponse.json({ error: 'Your query is temporarily busy. Reload and retry.' }, { status: 503, headers: { 'Retry-After': '2' } })
  return null
}

/** Existing in-app system notifications are transactional with the inquiry or
 * reply. Only a committed notification is sent on the existing live rail. */
export async function recordQueryNotice(tx: Prisma.TransactionClient, notice: {
  userId: string; title: string; body: string; relatedEntityId: string;
}) { return tx.notifications.create({ data: { ...notice, type: 'system', isRead: false } }) }

export function publishQueryNotice(n: Awaited<ReturnType<typeof recordQueryNotice>>) {
  void broadcastToRoom(`user:${n.userId}`, 'notification:new', { id: n.id, type: n.type, title: n.title,
    message: n.body, isRead: n.isRead, relatedId: n.relatedEntityId, timestamp: n.createdAt.toISOString() })
}
