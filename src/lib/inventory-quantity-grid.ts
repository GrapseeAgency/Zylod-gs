/** Inventory is counted in hundredths of the purchasable unit. Isolate the
 * machine-noise allowance to matching a stored value, never to demand. */
function tolerance(value: number) {
  return Math.min(1e-8, 8 * Number.EPSILON * Math.max(1, Math.abs(value)))
}

export class InventoryGridError extends Error {
  constructor(readonly reason: 'off_grid' | 'insufficient' | 'range', readonly available?: number) {
    super(reason)
  }
}

export function inventorySteps(value: number): number {
  const steps = Math.round(value * 100)
  if (!Number.isFinite(value) || value < 0 || !Number.isSafeInteger(steps) ||
      Math.abs(steps / 100 - value) > tolerance(value)) throw new InventoryGridError('off_grid')
  return steps
}

export function inventoryChange(before: number, difference: number) {
  const initial = inventorySteps(before)
  const delta = inventorySteps(Math.abs(difference))
  const after = initial + (difference < 0 ? -delta : delta)
  if (after < 0) throw new InventoryGridError('insufficient', initial / 100)
  if (!Number.isSafeInteger(after)) throw new InventoryGridError('range')
  const canonical = initial / 100, noise = tolerance(canonical)
  return { matches: { gte: Math.max(0, canonical - noise), lte: canonical + noise }, next: after / 100 }
}
