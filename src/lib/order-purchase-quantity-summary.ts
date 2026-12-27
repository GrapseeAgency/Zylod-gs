import { exactPurchaseQuantity } from './purchase-quantity'
import type { RecordedPurchaseBasis } from './order-restoration-basis'

type Basis = Omit<RecordedPurchaseBasis, 'quantity'>
type Line = { quantity: number; purchaseBasis: Basis | null }

function labelHundredths(n: bigint) {
  const hundred = BigInt(100)
  const remainder = (n % hundred).toString().padStart(2, '0').replace(/0+$/, '')
  return remainder ? `${n / hundred}.${remainder}` : (n / hundred).toString()
}

/** Aggregate only exactly compatible, recorded purchasing bases. Preserve
 * decimal digits without floating accumulation or conversion between units
 * or pack sizes. Legacy unknown/non-grid rows remain individually visible. */
export function orderPurchaseQuantitySummary(lines: readonly Line[]) {
  const groups = new Map<string, { basis: Basis; hundredths: bigint; lineCount: number }>()
  let unaggregatedLineCount = 0
  for (const line of lines) {
    const quantity = exactPurchaseQuantity(line.quantity), basis = line.purchaseBasis
    if (!basis || quantity === null) { unaggregatedLineCount++; continue }
    const key = JSON.stringify([basis.unit, basis.baseUnit, basis.bundleSize])
    // The canonical parser already verified that these exact digits are
    // representable; sum them as integer hundredths, not JS Float addition.
    const hundredths = BigInt(quantity.toFixed(2).replace('.', ''))
    const previous = groups.get(key)
    if (previous) { previous.hundredths += hundredths; previous.lineCount++ }
    else groups.set(key, { basis, hundredths, lineCount: 1 })
  }
  return { lineCount: lines.length, unaggregatedLineCount,
    groups: [...groups.entries()].sort(([a],[b]) => a.localeCompare(b)).map(([, group]) =>
      ({ ...group.basis, quantity: labelHundredths(group.hundredths), lineCount: group.lineCount })) }
}
