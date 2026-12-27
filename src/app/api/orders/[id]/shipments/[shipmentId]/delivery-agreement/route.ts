import { NextRequest, NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { z } from 'zod'
import { db } from '@/lib/db'
import { authenticateRequest, type AuthUser } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { sendNotification } from '@/lib/notifications'

/** Only an actual supplier's manual/unquoted shipment may carry a separate
 * delivery proposal. A buyer accepts the exact immutable revision. This is
 * NOT a payment request, marketplace charge, escrow operation or booking.
 */
const PRE_DISPATCH = new Set(['pending', 'confirmed', 'packed'])
const id = z.string().min(1).max(255)
const revision = z.number().int().positive().max(2_147_483_646)
const quoteSchema = z.object({
  expectedRevision: revision.nullable(),
  amount: z.number().min(0).max(10_000_000).refine(n => Math.abs(n * 100 - Math.round(n * 100)) < 0.00001, 'Use at most two decimal places'),
  currency: z.literal('BDT'),
  terms: z.string().trim().min(10, 'Describe the actual separate delivery arrangement').max(1000),
  expiresAt: z.string().datetime({ offset: true }).nullable().optional(),
}).strict()
const decisionSchema = z.object({
  action: z.enum(['accept', 'decline', 'withdraw']),
  quoteId: id,
  revision,
  note: z.string().trim().max(500).optional(),
}).strict()
type RouteParams = { params: Promise<{ id: string; shipmentId: string }> }
class AgreementError extends Error {
  constructor(message: string, public status = 409, public code = 'DELIVERY_AGREEMENT_CONFLICT') { super(message) }
}
const shipmentSelect = {
  id: true, orderId: true, supplierId: true, shippingCost: true, shippingMethodId: true, status: true,
  order: { select: { buyerId: true, orderNumber: true } },
} satisfies Prisma.subOrdersSelect
type Shipment = Prisma.subOrdersGetPayload<{ select: typeof shipmentSelect }>
type Role = 'buyer' | 'supplier' | 'admin'
type Scope = { shipment: Shipment; role: Role; supplierUserId: string | null }
async function scoped(client: Prisma.TransactionClient, actor: AuthUser, orderId: string, shipmentId: string): Promise<Scope> {
  if (!['buyer','supplier','admin'].includes(actor.userType)) throw new AgreementError('Order participant access required', 403)
  const shipment = await client.subOrders.findFirst({ where: { id: shipmentId, orderId }, select: shipmentSelect })
  if (!shipment) throw new AgreementError('Shipment not found', 404)
  if (actor.userType === 'buyer' && shipment.order.buyerId !== actor.id) throw new AgreementError('Shipment not found', 404)
  const supplier = await client.supplierProfiles.findUnique({ where: { id: shipment.supplierId }, select: { userId: true } })
  if (actor.userType === 'supplier' && supplier?.userId !== actor.id) throw new AgreementError('Shipment not found', 404)
  return { shipment, role: actor.userType as Role, supplierUserId: supplier?.userId ?? null }
}
const scopedWhere = (s: Shipment) => ({ subOrderId: s.id, supplierId: s.supplierId, buyerId: s.order.buyerId })
type Quote = Prisma.manualDeliveryQuotesGetPayload<Record<string, never>>
const expired = (q: Quote, now: Date) => q.status === 'proposed' && q.expiresAt !== null && q.expiresAt <= now
function shapeQuote(q: Quote, now: Date, open = true) {
  return {
    id: q.id, revision: q.revision, amount: q.amountMinor / 100, currency: q.currency,
    terms: q.terms, expiresAt: q.expiresAt, proposedAt: q.proposedAt,
    status: q.status, effectiveStatus: q.status === 'proposed' && !open ? 'closed_unaccepted' : expired(q, now) ? 'expired' : q.status,
    closedAt: q.closedAt, closureNote: q.closureNote,
    includedInMarketplaceTotal: false, paymentRecordedByThisWorkflow: false, carrierBooked: false,
  }
}
function assertEligible(s: Shipment) {
  if (s.shippingCost !== null || s.shippingMethodId !== null) throw new AgreementError('This shipment already has a marketplace shipping charge or method. No separate charge may be added.', 409, 'SHIPPING_ALREADY_QUOTED')
  if (!PRE_DISPATCH.has(s.status)) throw new AgreementError('Delivery agreement changes are only available before shipment dispatch or cancellation.', 409, 'SHIPMENT_CLOSED')
}
function respondError(error: unknown) {
  if (error instanceof AgreementError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.status })
  if (error instanceof Prisma.PrismaClientKnownRequestError && ['P1008','P2002','P2028','P2034'].includes(error.code)) {
    return NextResponse.json({ error: 'Shipment or delivery quote changed. Reload the current agreement before deciding.', code: 'DELIVERY_AGREEMENT_CONFLICT' }, { status: 409 })
  }
  console.error('Separate delivery agreement failed', error)
  return NextResponse.json({ error: 'Unable to load or record the delivery agreement' }, { status: 500 })
}
async function lockShipment(tx: Prisma.TransactionClient, actor: AuthUser, orderId: string, shipmentId: string) {
  // Caller already proved ownership before taking the scoped write lock.
  // Do not alter the shipment or parent order. This first SQL write serializes
  // with dispatch/cancellation and competing proposal/decision transactions.
  const changed = await tx.$executeRaw`UPDATE "subOrders" SET "id"="id" WHERE "id"=${shipmentId} AND "orderId"=${orderId}`
  if (changed !== 1) throw new AgreementError('Shipment not found', 404)
  const result = await scoped(tx, actor, orderId, shipmentId)
  assertEligible(result.shipment)
  return result
}
async function latestQuote(tx: Prisma.TransactionClient, shipment: Shipment) {
  return tx.manualDeliveryQuotes.findFirst({ where: scopedWhere(shipment), orderBy: { revision: 'desc' } })
}
async function notifyCounterparty(scope: Scope, action: 'proposed'|'accepted'|'declined'|'withdrawn') {
  const buyer = action === 'proposed' || action === 'withdrawn'
  const userId = buyer ? scope.shipment.order.buyerId : scope.supplierUserId
  if (!userId) return
  try {
    const title = action === 'proposed' ? 'Separate delivery quote received'
      : action === 'accepted' ? 'Separate delivery agreement accepted'
      : action === 'declined' ? 'Separate delivery quote declined' : 'Separate delivery quote withdrawn'
    await sendNotification({ userId, type: 'order', title,
      body: `Review the separate delivery agreement for order ${scope.shipment.order.orderNumber}. No marketplace payment or courier booking was recorded by this action.`,
      relatedEntityId: scope.shipment.orderId, relatedShipmentId: scope.shipment.id })
  } catch { console.warn('Separate delivery agreement notification unavailable') }
}

export async function GET(request: NextRequest, { params }: RouteParams) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  const rl = checkRateLimit(request, 'separate-delivery-read', 120, 60_000)
  if (!rl.ok) return rateLimitResponse(rl)
  try {
    const { id: orderId, shipmentId } = await params
    const actor = auth.user
    const data = await db.$transaction(async tx => {
      const s = await scoped(tx, actor, orderId, shipmentId)
      const [history, count] = await Promise.all([
        tx.manualDeliveryQuotes.findMany({ where: scopedWhere(s.shipment), orderBy: { revision: 'desc' }, take: 20 }),
        tx.manualDeliveryQuotes.count({ where: scopedWhere(s.shipment) }),
      ])
      const quote = history[0] ?? null, now = new Date()
      const separate = s.shipment.shippingCost === null && s.shipment.shippingMethodId === null
      const open = separate && PRE_DISPATCH.has(s.shipment.status)
      const proposed = quote && quote.status === 'proposed' && !expired(quote, now)
      return {
        orderId, shipmentId, role: s.role, shipmentStatus: s.shipment.status,
        mode: separate ? 'separate_unquoted' : 'marketplace_quoted',
        recordedShippingCost: s.shipment.shippingCost,
        currency: 'BDT',
        latestQuote: quote ? shapeQuote(quote, now, open) : null,
        history: history.map(q => shapeQuote(q, now, open)), olderRevisionCount: Math.max(0, count - history.length),
        canPropose: open && s.role === 'supplier' && quote?.status !== 'accepted',
        canDecide: open && s.role === 'buyer' && Boolean(proposed),
        canWithdraw: open && s.role === 'supplier' && quote?.status === 'proposed',
        includedInMarketplaceTotal: !separate,
        separatePaymentRecordedByThisWorkflow: false, carrierBookedByThisWorkflow: false,
      }
    })
    return NextResponse.json({ success: true, data }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) { return respondError(error) }
}

export async function POST(request: NextRequest, { params }: RouteParams) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  if (auth.user.userType !== 'supplier') return NextResponse.json({ error: 'Only the actual supplier may propose separate delivery terms' }, { status: 403 })
  const rl = checkRateLimit(request, 'separate-delivery-propose', 30, 60_000)
  if (!rl.ok) return rateLimitResponse(rl)
  try {
    const { id: orderId, shipmentId } = await params, actor = auth.user
    const parsed = quoteSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid delivery proposal' }, { status: 400 })
    await scoped(db, actor, orderId, shipmentId)
    const d = parsed.data
    const result = await db.$transaction(async tx => {
      const s = await lockShipment(tx, actor, orderId, shipmentId)
      const prior = await latestQuote(tx, s.shipment)
      if ((prior?.revision ?? null) !== d.expectedRevision) throw new AgreementError('The supplier delivery proposal changed. Reload the exact current revision.')
      if (prior?.status === 'accepted') throw new AgreementError('The buyer already accepted these immutable terms. Do not replace an accepted agreement; arrange any change through support and mutual approval.')
      const now = new Date(), expiresAt = d.expiresAt ? new Date(d.expiresAt) : null
      if (expiresAt && expiresAt <= now) throw new AgreementError('Choose a future expiry or leave it unspecified.', 400)
      if (prior?.status === 'proposed') {
        const closed = await tx.manualDeliveryQuotes.updateMany({
          where: { id: prior.id, status: 'proposed', revision: prior.revision },
          data: { status: 'superseded', closedById: actor.id, closedAt: now, closureNote: 'Replaced by a new supplier proposal' },
        })
        if (closed.count !== 1) throw new AgreementError('Prior delivery proposal changed. Reload before revising.')
      }
      const q = await tx.manualDeliveryQuotes.create({ data: {
        ...scopedWhere(s.shipment), revision: (prior?.revision ?? 0) + 1,
        amountMinor: Math.round(d.amount * 100), currency: d.currency, terms: d.terms,
        expiresAt, proposedById: actor.id, proposedAt: now, status: 'proposed',
      } })
      await tx.auditLogs.create({ data: {
        actorId: actor.id, action: 'manual_delivery_proposed', entityType: 'manualDeliveryQuotes', entityId: q.id,
        metadata: JSON.stringify({ orderId, shipmentId, revision: q.revision, previousRevision: prior?.revision ?? null,
          supersededQuoteId: prior?.status === 'proposed' ? prior.id : null,
          amountMinor: q.amountMinor, currency: q.currency, expiresAt: q.expiresAt, marketplaceOrderBalanceChanged: false }),
      } })
      return { scope: s, quote: shapeQuote(q, now) }
    })
    await notifyCounterparty(result.scope, 'proposed')
    return NextResponse.json({ success: true, data: { quote: result.quote },
      message: 'Separate delivery proposal recorded. The buyer must accept this exact revision; no payment or marketplace charge was recorded.' },
    { status: 201, headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) { return respondError(error) }
}

export async function PATCH(request: NextRequest, { params }: RouteParams) {
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
  const rl = checkRateLimit(request, 'separate-delivery-decide', 30, 60_000)
  if (!rl.ok) return rateLimitResponse(rl)
  try {
    const { id: orderId, shipmentId } = await params, actor = auth.user
    const parsed = decisionSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid delivery decision' }, { status: 400 })
    const d = parsed.data
    if ((d.action === 'withdraw' && actor.userType !== 'supplier') || (d.action !== 'withdraw' && actor.userType !== 'buyer')) {
      return NextResponse.json({ error: 'Only the proposing supplier may withdraw, and only the actual buyer may accept or decline.' }, { status: 403 })
    }
    await scoped(db, actor, orderId, shipmentId)
    const result = await db.$transaction(async tx => {
      const s = await lockShipment(tx, actor, orderId, shipmentId)
      const q = await latestQuote(tx, s.shipment)
      const now = new Date()
      if (!q || q.id !== d.quoteId || q.revision !== d.revision || q.status !== 'proposed') {
        throw new AgreementError('Delivery proposal was changed or closed. Reload the current revision before deciding.')
      }
      if (d.action !== 'withdraw' && expired(q, now)) throw new AgreementError('This delivery proposal expired. Ask the supplier for a new revision.')
      const status = d.action === 'accept' ? 'accepted' : d.action === 'decline' ? 'declined' : 'withdrawn'
      const changed = await tx.manualDeliveryQuotes.updateMany({ where: { id: q.id, revision: q.revision, status: 'proposed' },
        data: { status, closedById: actor.id, closedAt: now, closureNote: d.note || null } })
      if (changed.count !== 1) throw new AgreementError('Delivery proposal changed during this decision. Reload before deciding.')
      const row = await tx.manualDeliveryQuotes.findUniqueOrThrow({ where: { id: q.id } })
      await tx.auditLogs.create({ data: {
        actorId: actor.id, action: 'manual_delivery_'+status, entityType: 'manualDeliveryQuotes', entityId: row.id,
        metadata: JSON.stringify({ orderId, shipmentId, revision: row.revision, amountMinor: row.amountMinor,
          currency: row.currency, previousStatus: q.status, status, marketplaceOrderBalanceChanged: false }),
      } })
      return { scope: s, quote: shapeQuote(row, now), status: status as 'accepted'|'declined'|'withdrawn' }
    })
    await notifyCounterparty(result.scope, result.status)
    return NextResponse.json({ success: true, data: { quote: result.quote },
      message: result.status === 'accepted' ? 'Exact separate delivery agreement accepted. Marketplace order balance and payment records are unchanged.' : 'Delivery proposal decision recorded. No marketplace balance or payment changed.' },
      { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) { return respondError(error) }
}
