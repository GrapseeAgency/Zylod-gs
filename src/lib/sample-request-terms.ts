import { parseRequestedSku, type RfqSku } from './rfq-offer'

export type SampleSelection = 'listing' | 'listing_with_options' | 'variant'
export type SampleItem = RfqSku & { selection: SampleSelection }
export function sampleItem(sku: RfqSku, hasOptions: boolean): SampleItem {
  return { ...sku, selection: sku.variantId ? 'variant' : hasOptions ? 'listing_with_options' : 'listing' }
}
export function parseSampleItem(raw: string | null): SampleItem | null {
  if (!raw) return null
  try {
    const { selection, ...rest } = JSON.parse(raw)
    const sku = parseRequestedSku(JSON.stringify(rest))
    if (!sku || !['listing', 'listing_with_options', 'variant'].includes(selection) ||
        (selection === 'variant') !== Boolean(sku.variantId)) return null
    return { ...sku, selection }
  } catch { return null }
}
type SampleValueRecord = {
  samplePrice: number; valueDeclaredAt: Date | null; status: string; valueExplicitlyDeclared: boolean | null
}
export function sampleValueEvidence(sample: SampleValueRecord) {
  if (sample.valueExplicitlyDeclared === true && sample.valueDeclaredAt) return 'explicit' as const
  if (sample.valueExplicitlyDeclared === false) return 'omitted' as const
  // Earlier ship handlers stamped valueDeclaredAt even when the optional
  // amount was absent. The persisted number/timestamp remains real history,
  // but does not prove an explicit value was supplied for those older rows.
  if (sample.valueDeclaredAt || sample.samplePrice !== 0 || ['shipped', 'delivered'].includes(sample.status))
    return 'legacy_unknown' as const
  return 'not_declared' as const
}
export function sampleValueStatus(sample: SampleValueRecord) {
  const evidence = sampleValueEvidence(sample)
  if (evidence === 'explicit') return 'declared' as const
  if (evidence === 'legacy_unknown' || sample.valueDeclaredAt || sample.samplePrice !== 0) return 'legacy_value' as const
  return 'not_declared' as const
}
