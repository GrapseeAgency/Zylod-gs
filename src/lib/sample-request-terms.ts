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
export function sampleValueStatus(sample: { samplePrice: number; valueDeclaredAt: Date | null; status: string }) {
  if (sample.valueDeclaredAt) return 'declared' as const
  if (sample.samplePrice !== 0 || ['shipped', 'delivered'].includes(sample.status)) return 'legacy_value' as const
  return 'not_declared' as const
}
