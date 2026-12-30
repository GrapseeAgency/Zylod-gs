import type { CatalogCardTerms } from './search-listing-terms'

/** An exact code can identify multiple options, even inside one supplier listing. */
export type OptionSkuMatch = {
  sku: string
  count: number
  option: { id: string; variantName: string; variantValue: string } | null
  purchaseTerms: CatalogCardTerms | null
}

export function optionDetailParams(productId: string, match?: OptionSkuMatch | null): Record<string,string> {
  return match?.option ? { productId, variantId: match.option.id } : { productId }
}

export function optionSkuLabel(match: OptionSkuMatch, bn=false): string {
  return match.option ? `SKU: ${match.sku} · ${match.option.variantName}: ${match.option.variantValue}`
    : `SKU: ${match.sku} · ${match.count.toLocaleString(bn?'bn-BD':'en-BD')} ${bn?'টি মিল':'matching options'}`
}
