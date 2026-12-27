import { recordedOrderPurchaseBases } from './order-restoration-basis'

export type ReceiptOrderLine = { supplierId: string; quantity: number }
type ReturnItem = { id: string; orderItemId: string; quantity: number }
type Receipt = { supplierId: string; restockDetails: string | null }
export type ReceiptMeasurement = {
  returnItemId: string; orderItemId: string; receivedQuantity: number; resellableQuantity: number
  purchaseBasis: { unit: string; baseUnit: string; bundleSize: number | null } | null
}
export type ReceiptMeasurementView = { measurementEvidence: 'recorded' | 'unknown'; lineMeasurements: ReceiptMeasurement[] | null }
const unknown: ReceiptMeasurementView = { measurementEvidence: 'unknown', lineMeasurements: null }

/** Existing physical declaration, not a reconstructed quantity from line
 * count, money, current catalog, or approval. Check exact receipt/item
 * linkage and supplier's original lines; preserve old recorded decimals. */
export function receiptMeasurementView(receipt: Receipt, items: ReturnItem[],
  orderLines: ReadonlyMap<string, ReceiptOrderLine>, financialSnapshot: string | null): ReceiptMeasurementView {
  if (!receipt.restockDetails) return unknown
  try {
    const rows: unknown = JSON.parse(receipt.restockDetails)
    if (!Array.isArray(rows) || !rows.length) return unknown
    const own = new Map(items.filter(i => orderLines.get(i.orderItemId)?.supplierId === receipt.supplierId).map(i => [i.id, i]))
    if (!own.size || rows.length !== own.size) return unknown
    const bases = recordedOrderPurchaseBases(financialSnapshot), seen = new Set<string>(), lineMeasurements: ReceiptMeasurement[] = []
    for (const raw of rows) {
      if (!raw || typeof raw !== 'object') return unknown
      const { returnItemId, orderItemId, receivedQuantity, restockQuantity } = raw
      if (typeof returnItemId !== 'string' || typeof orderItemId !== 'string' || seen.has(returnItemId) ||
          typeof receivedQuantity !== 'number' || !Number.isFinite(receivedQuantity) || receivedQuantity < 0 ||
          typeof restockQuantity !== 'number' || !Number.isFinite(restockQuantity) || restockQuantity < 0 || restockQuantity > receivedQuantity) return unknown
      const item = own.get(returnItemId), original = orderLines.get(orderItemId)
      if (!item || item.orderItemId !== orderItemId || receivedQuantity > item.quantity || !original) return unknown
      const basis = bases.get(orderItemId)
      seen.add(returnItemId)
      lineMeasurements.push({ returnItemId, orderItemId, receivedQuantity, resellableQuantity: restockQuantity,
        purchaseBasis: basis && basis.quantity === original.quantity ? { unit: basis.unit, baseUnit: basis.baseUnit, bundleSize: basis.bundleSize } : null })
    }
    return { measurementEvidence: 'recorded', lineMeasurements }
  } catch { return unknown }
}
