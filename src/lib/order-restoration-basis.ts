import type { Prisma } from '@prisma/client'

type OrderLine = { id: string; productId: string; quantity: number }
export type RecordedPurchaseBasis = { unit: string; baseUnit: string; bundleSize: number | null; quantity: number }
function object(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
}
export function recordedOrderPurchaseBases(raw: string | null) {
  const result = new Map<string, RecordedPurchaseBasis>(), seen = new Set<string>()
  if (!raw) return result
  try {
    const saved = object(JSON.parse(raw))
    if (!saved || (saved.version !== 1 && saved.version !== 2) || !Array.isArray(saved.shipments)) return result
    for (const shipment of saved.shipments) {
      const s = object(shipment)
      if (!s || !Array.isArray(s.items)) continue
      for (const line of s.items) {
        const it = object(line)
        if (!it || typeof it.id !== 'string') continue
        if (seen.has(it.id)) { result.delete(it.id); continue }
        seen.add(it.id)
        const { unit, baseUnit, bundleSize, quantity } = it
        if (typeof unit !== 'string' || typeof baseUnit !== 'string' || !unit || !baseUnit ||
            typeof quantity !== 'number' || !Number.isFinite(quantity) || quantity <= 0 ||
            !(bundleSize === null || (typeof bundleSize === 'number' && Number.isFinite(bundleSize) && bundleSize > 1)) ||
            (bundleSize === null ? unit !== baseUnit : unit !== 'bundle')) continue
        result.set(it.id, { unit, baseUnit, bundleSize, quantity })
      }
    }
    return result
  } catch { return new Map<string, RecordedPurchaseBasis>() }
}

/** Original purchasable unit for an actual stored order line. Never hydrate
 * a missing historical quantity/unit/pack from the current product row. */
export function purchaseBasisForOrderItem(bases: ReadonlyMap<string, RecordedPurchaseBasis> | undefined, orderItemId: string, originalQuantity: number | undefined) {
  const basis = bases?.get(orderItemId)
  if (!basis || basis.quantity !== originalQuantity) return null
  return { unit: basis.unit, baseUnit: basis.baseUnit, bundleSize: basis.bundleSize }
}

function basisLabel(baseUnit: string, bundleSize: number | null) {
  return bundleSize === null ? baseUnit : `bundle of ${bundleSize} ${baseUnit}`
}

/** Positive historical evidence only. Old snapshots without an exact line
 * unit/base/pack are not reconstructed from today's catalog. A proven
 * incompatible basis cannot be numerically credited to current inventory. */
export async function restorationBasisConflict(tx: Prisma.TransactionClient, snapshot: string | null, items: OrderLine[]) {
  const originals = recordedOrderPurchaseBases(snapshot)
  const comparable = items.filter(item => originals.get(item.id)?.quantity === item.quantity)
  if (!comparable.length) return null
  const products = await tx.products.findMany({ where: { id: { in: [...new Set(comparable.map(i => i.productId))] } },
    select: { id: true, unit: true, bundleSize: true } })
  const byId = new Map(products.map(p => [p.id, p]))
  for (const item of comparable) {
    const original = originals.get(item.id)!, current = byId.get(item.productId)
    if (!current) continue // let the existing missing inventory guard handle it
    const bundleSize = current.bundleSize != null && current.bundleSize > 1 ? current.bundleSize : null
    if (original.baseUnit !== current.unit || original.bundleSize !== bundleSize) {
      return `The original purchase basis (${basisLabel(original.baseUnit, original.bundleSize)}) no longer matches this listing (${basisLabel(current.unit, bundleSize)}). Reconcile the original goods before restoring inventory; no state change was recorded.`
    }
  }
  return null
}
