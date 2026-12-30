import { db } from '@/lib/db'
import { catalogCardTerms } from '@/lib/search-listing-terms'
import type { OptionSkuMatch } from '@/lib/catalog-option-match'

type Variant={id:string;sku:string|null;variantName:string;variantValue:string;stockQuantity:number;priceOverride:number|null}
const fold=(v:string)=>v.replace(/[A-Z]/g,ch=>ch.toLowerCase())

/** Same literal, ASCII case-insensitive code semantics as the exact quick-order
 * lookup. Retrieve distinct spellings, not every supplier/variant with a shared code. */
export async function exactOptionSkuSpellings(raw:string|null):Promise<string[]> {
  const q=raw?.trim()
  if(!q||q.length>100)return []
  const rows=await db.$queryRaw<{sku:string}[]>`
    SELECT DISTINCT v.sku FROM productVariants v JOIN products p ON p.id=v.productId
    WHERE v.sku=${q} COLLATE NOCASE AND p.isApproved=1 AND p.isActive=1`
  return rows.map(r=>r.sku)
}

export function exactOptionSkuMatch(q:string|null,p:{sku:string|null;variants:Variant[]}):OptionSkuMatch|null {
  const term=q?.trim()
  if(!term||term.length>100||p.sku&&fold(p.sku)===fold(term))return null
  const choices=p.variants.filter(v=>v.sku&&fold(v.sku)===fold(term))
  if(!choices.length)return null
  const v=choices[0]
  return {sku:choices.length===1 ? v.sku! : term,count:choices.length,
    option:choices.length===1?{id:v.id,variantName:v.variantName,variantValue:v.variantValue}:null,
    purchaseTerms:catalogCardTerms({...p,variants:choices})}
}
