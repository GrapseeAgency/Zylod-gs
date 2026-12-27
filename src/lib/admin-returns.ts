/**
 * Shared helpers for the admin return-requests review queue
 * (GET /api/admin/returns + PATCH /api/admin/returns/[id]).
 *
 * returnRequests / returnRequestItems / refunds have PLAIN STRING FKs (no
 * Prisma relations by design), so order + buyer info is joined manually here.
 * Every serialized field is real DB data — null stays null. No fabricated
 * values anywhere.
 *
 * Refunds (Task 47): the refunds table is a REAL LEDGER of money that actually
 * moved outside the system (bank/mobile/cash transfer with a real-world
 * reference id). It does NOT move money and NEVER touches orders.paymentStatus
 * — no real payment write-back rail exists, and flipping it would fake
 * financial truth.
 */
import type { returnRequests, returnRequestItems, refunds, returnReceipts, outboundTransferRecords, refundFundingAllocations } from '@prisma/client'
import { overallOrderStatus, type OrderOverallStatus } from './order-overall-status'
import { shapeTransferEvidence } from '@/lib/outbound-transfers'
import { recordedOrderPurchaseBases, purchaseBasisForOrderItem } from './order-restoration-basis'
import { receiptMeasurementView, type ReceiptMeasurementView, type ReceiptOrderLine } from './return-receipt-measurements'
import type { EvidencePhotoMeta } from '@/lib/evidence'

/** Legal return statuses (mirrors the schema comment). */
export const RETURN_STATUSES = ['pending', 'approved', 'rejected', 'refunded'] as const
export type ReturnStatus = (typeof RETURN_STATUSES)[number]

export interface AdminReturnOrderInfo {
  orderNumber: string | null
  /** Legacy coarse status, retained for existing clients. */
  status: string | null
  /** Canonical actual overall fulfillment projection across the recorded shipments. */
  fulfillmentStatus: OrderOverallStatus
  paymentStatus: string | null
}

export interface AdminReturnBuyerInfo {
  id: string
  /** users has NO name column — the buyer's real display name lives in buyerProfiles.fullName. */
  name: string | null
  email: string | null
}

export interface SerializedRefund {
  id: string
  amount: number
  /** bank_transfer | mobile_banking | cash */
  method: string
  /** Real-world transaction id / UTR / TxnID from the actual transfer. */
  reference: string
  /** Today always 'processed' — records a transfer that really happened. */
  status: string
  processedById: string
  note: string | null
  createdAt: string
  transferEvidence:ReturnType<typeof shapeTransferEvidence>
  allocations:{supplierId:string;source:string;amount:number}[]
}

export interface SerializedReceipt extends ReceiptMeasurementView {
  supplierId: string
  itemsRestored: number
  restoredValue: number
  note: string | null
  createdAt: string
}

export interface SerializedAdminReturn {
  id: string
  returnNumber: string
  orderId: string
  status: string
  shippingMethod: string
  estimatedRefund: number
  /** estimatedRefund − sum(refunds.amount) for this return, ≥ 0. */
  refundTotal: number
  refundRemaining: number
  resolutionNote: string | null
  resolvedById: string | null
  resolvedAt: string | null
  createdAt: string
  updatedAt: string
  items: {
    id: string
    orderItemId: string
    reason: string
    quantity: number
    purchaseBasis: ReturnType<typeof purchaseBasisForOrderItem>
    comments: string | null
  }[]
  refunds: SerializedRefund[]
  /** Seller receipts of the returned GOODS (Task 60-a) — one per supplier that confirmed. */
  receipts: SerializedReceipt[]
  /** Distinct suppliers whose goods appear in this return — the receipt denominator. */
  supplierCount: number
  /** Buyer-provided evidence photos (metadata only — bytes live in /api/attachments/[id]). */
  evidence: EvidencePhotoMeta[]
  order: AdminReturnOrderInfo | null
  buyer: AdminReturnBuyerInfo | null
}

/** Raw joined order row shape passed to the serializer. */
export interface AdminReturnOrderRow {
  orderNumber: string
  financialSnapshot?: string | null
  paymentStatus: string
  subOrders: { status: string | null }[]
}

/** Raw joined buyer row shape (only safe public fields — NEVER passwordHash). */
export interface AdminReturnBuyerRow {
  id: string
  email: string | null
  fullName: string | null
}

/**
 * Order status derivation — EXACT copy of /api/admin/orders so every admin
 * surface reports the same derived truth (orders.status does not exist).
 */
export function deriveOrderStatus(subStatuses: (string | null)[]): string {
  const statuses = subStatuses.map((s) => (s || 'pending').toLowerCase())
  return statuses.length === 0
    ? 'processing'
    : statuses.every((s) => s === 'delivered')
      ? 'delivered'
      : statuses.some((s) => s === 'cancelled')
        ? 'cancelled'
        : statuses.some((s) => s === 'shipped')
          ? 'shipped'
          : 'processing'
}

const round2 = (n: number): number => Math.round(n * 100) / 100

export function serializeAdminReturn(
  r: returnRequests,
  items: returnRequestItems[],
  order: AdminReturnOrderRow | null,
  buyer: AdminReturnBuyerRow | null,
  refundRows: refunds[] = [],
  evidenceRows: EvidencePhotoMeta[] = [],
  receiptRows: returnReceipts[] = [],
  supplierCount = 0,
  reconciliation?:{evidence:outboundTransferRecords[],allocations:refundFundingAllocations[]},
  receiptLines: ReadonlyMap<string, ReceiptOrderLine> = new Map()
): SerializedAdminReturn {
  const refundsSerialized: SerializedRefund[] = refundRows.map((f) => ({
    id: f.id,
    amount: f.amount,
    method: f.method,
    reference: f.reference,
    status: f.status,
    processedById: f.processedById,
    note: f.note,
    createdAt: f.createdAt.toISOString(),
    transferEvidence:shapeTransferEvidence(reconciliation?.evidence.find(e=>e.ledgerEntryId===f.id)),
    allocations:(reconciliation?.allocations??[]).filter(a=>a.refundId===f.id).map(a=>({supplierId:a.supplierId,source:a.source,amount:a.amount})),
  }))
  const bases = recordedOrderPurchaseBases(order?.financialSnapshot ?? null)
  const refundTotal = round2(refundRows.filter(f=>f.status==='processed').reduce((sum, f) => sum + f.amount, 0))
  return {
    id: r.id,
    returnNumber: r.returnNumber,
    orderId: r.orderId,
    status: r.status,
    shippingMethod: r.shippingMethod,
    estimatedRefund: r.estimatedRefund,
    refundTotal,
    refundRemaining: Math.max(0, round2(r.estimatedRefund - refundTotal)),
    resolutionNote: r.resolutionNote,
    resolvedById: r.resolvedById,
    resolvedAt: r.resolvedAt ? r.resolvedAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    items: items.map((i) => ({
      id: i.id,
      orderItemId: i.orderItemId,
      reason: i.reason,
      quantity: i.quantity,
      purchaseBasis: purchaseBasisForOrderItem(bases, i.orderItemId, receiptLines.get(i.orderItemId)?.quantity),
      comments: i.comments,
    })),
    refunds: refundsSerialized,
    receipts: receiptRows.map((rc) => ({
      supplierId: rc.supplierId,
      ...receiptMeasurementView(rc, items, receiptLines, order?.financialSnapshot ?? null),
      itemsRestored: rc.itemsRestored,
      restoredValue: rc.restoredValue,
      note: rc.note,
      createdAt: rc.createdAt.toISOString(),
    })),
    supplierCount,
    evidence: evidenceRows,
    order: order
      ? {
          orderNumber: order.orderNumber,
          status: deriveOrderStatus(order.subOrders.map((s) => s.status)),
          fulfillmentStatus: overallOrderStatus(order.subOrders.map(s => s.status || 'pending')),
          paymentStatus: order.paymentStatus,
        }
      : null,
    buyer: buyer
      ? { id: buyer.id, name: buyer.fullName, email: buyer.email }
      : null,
  }
}
