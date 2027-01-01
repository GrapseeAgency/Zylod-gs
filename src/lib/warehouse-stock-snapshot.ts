import {Prisma} from '@prisma/client'
import {inventorySteps} from './inventory-quantity-grid'
import {roundQty} from './product-contract'

export const maxQty = 1_000_000_000
export const ticks = (quantity: number) => Math.round(quantity * 100)
export const precise = (quantity: number) => {
  if (!Number.isFinite(quantity) || quantity < 0 || quantity > maxQty) return false
  try { inventorySteps(quantity); return true } catch { return false }
}

export const skuKey = (variantId: string | null) => variantId ? 'variant:' + variantId : 'base'


export const productSelect = {
  id: true, supplierId: true, name: true, sku: true, unit: true, bundleSize: true,
  isActive: true, isApproved: true, stockAlertThreshold:true, stockQuantity: true, inventoryRevision: true,
  variants: { orderBy: { id: 'asc' as const }, select: { id: true, sku: true, variantName: true, variantValue: true, stockQuantity: true } },
  warehouseSkuStocks: {
    include: { locations: { include: { warehouse: { select: { id: true, name: true, supplierId: true, isActive: true } } } } },
  },
} satisfies Prisma.productsSelect
type Product = Prisma.productsGetPayload<{ select: typeof productSelect }>
type Variant = Product['variants'][number]
export const aggregateIsConsistent = (p: Product) => precise(p.stockQuantity) &&
  p.variants.every(v => precise(v.stockQuantity)) &&
  (!p.variants.length || p.variants.reduce((sum, v) => sum + ticks(v.stockQuantity), 0) === ticks(p.stockQuantity))

type Location = { id: string; name: string; isActive: boolean; locationRevision: number }
export const locationScope = (warehouses: Location[]) => JSON.stringify(warehouses.filter(w => w.isActive).map(w => [w.id, w.locationRevision]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))))
function recordedLocationIds(value: string | undefined): Set<string> {
  try {
    const rows = JSON.parse(value ?? '[]')
    return new Set(Array.isArray(rows) ? rows.filter(x => Array.isArray(x) && typeof x[0] === 'string').map(x => x[0]) : [])
  } catch { return new Set() }
}
export function shapeSku(p: Product, variant: Variant | null, warehouses: Location[]) {
  const record = p.warehouseSkuStocks.find(r => r.skuKey === skuKey(variant?.id ?? null))
  const currentStock = variant?.stockQuantity ?? p.stockQuantity
  const validAggregate = aggregateIsConsistent(p)
  const recordedLocations = record?.locations ?? []
  const recordedSum = recordedLocations.reduce((sum, l) => sum + ticks(l.quantity), 0) + ticks(record?.unallocatedQuantity ?? 0)
  const recordMatches = record && record.variantId === (variant?.id ?? null) &&
    record.inventoryRevision === p.inventoryRevision && record.locationScope === locationScope(warehouses) && ticks(currentStock) === ticks(record.aggregateQuantity) &&
    recordedSum === ticks(record.aggregateQuantity) &&
    precise(record.aggregateQuantity) && precise(record.unallocatedQuantity) &&
    recordedLocations.every(l => precise(l.quantity) && l.warehouse.supplierId === p.supplierId && l.warehouse.isActive)
  const status = !validAggregate ? 'aggregate_mismatch' : !record ? 'unrecorded' : recordMatches ? 'current' : 'needs_reconciliation'
  const priorIds = recordedLocationIds(record?.locationScope)
  const knownLocations = warehouses.filter(w => w.isActive || priorIds.has(w.id) || recordedLocations.some(l => l.warehouseId === w.id))
  // For stale/unknown counts never present historical numbers as current.
  return {
    productId: p.id, variantId: variant?.id ?? null, productName: p.name,
    variantLabel: variant ? [variant.variantName, variant.variantValue].filter(Boolean).join(' · ') : null,
    sku: variant ? variant.sku : p.sku, unit: p.unit, bundleSize: p.bundleSize,
    listingActive: p.isActive, listingApproved: p.isApproved,
    aggregateQuantity: roundQty(currentStock), productAggregateQuantity: roundQty(p.stockQuantity),
    inventoryRevision: p.inventoryRevision, allocationRevision: record?.allocationRevision ?? null,
    status,
    lastReconciledAt: record?.reconciledAt ?? null, lastReconciledQuantity: record?.aggregateQuantity ?? null,
    lastRecordedUnallocated: record?.unallocatedQuantity ?? null,
    currentUnallocatedQuantity: status === 'current' ? record!.unallocatedQuantity : null,
    varianceFromLastCount: record ? roundQty(currentStock - recordedSum / 100) : null,
    locations: knownLocations.map(w => {
      const count = recordedLocations.find(l => l.warehouseId === w.id)?.quantity ?? (priorIds.has(w.id) ? 0 : null)
      return { warehouseId: w.id, name: w.name, active: w.isActive, lastRecordedQuantity: count,
        currentQuantity: status === 'current' && w.isActive ? count : null }
    }),
  }
}

