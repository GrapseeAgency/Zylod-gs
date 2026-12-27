/** Render the original purchasing basis supplied by verified order history.
 * A missing snapshot is unknown, never inferred from today's listing. */
export type RecordedPurchaseBasis = {
  unit: string
  baseUnit: string
  bundleSize: number | null
}

export function recordedPurchaseBasisLabel(basis: RecordedPurchaseBasis | null | undefined): string | null {
  if (!basis) return null
  return basis.bundleSize !== null && basis.bundleSize > 1
    ? `${basis.unit} (${basis.bundleSize} ${basis.baseUnit})` : basis.unit
}
