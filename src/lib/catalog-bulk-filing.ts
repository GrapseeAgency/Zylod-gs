import {parseReviewedSampleItem, type SampleItem} from './sample-request-terms'
import {exactPurchaseQuantity} from './purchase-quantity'

export type CatalogBulkLine = {
  productId:string; variantId:string|null; quantity:number;
  expectedItem:SampleItem; expectedUnitPrice:number; expectedCurrency:'BDT';
}
export type CatalogBulkFiling = {buyerId:string;key:string;items:CatalogBulkLine[]}

// Preserve the two established slot formats. A related worksheet may contain
// multiple listings and must not replace the original catalog or calculator key.
type FilingScope = string | {relatedProductId:string}
function slot(buyerId:string, scope?:FilingScope) {
  if (typeof scope==='object') return 'zylod:related-worksheet:pending:v1:'+buyerId+':'+scope.relatedProductId
  if (scope) return 'zylod:bulk-calculator:pending:v1:'+buyerId+':'+scope
  return 'zylod:catalog-bulk:pending:v1:'+buyerId
}
function validLine(line:CatalogBulkLine) {
  if (typeof line?.productId!=='string' || !line.productId || line.expectedCurrency!=='BDT' ||
      typeof line.expectedUnitPrice!=='number' || line.expectedUnitPrice<=0 || exactPurchaseQuantity(line.quantity)===null) return false
  const reviewed=parseReviewedSampleItem(line.expectedItem)
  return !!reviewed && reviewed.productId===line.productId && reviewed.variantId===line.variantId
}
export function storedCatalogFiling(buyerId:string, scope?:FilingScope):CatalogBulkFiling|null {
  const raw=sessionStorage.getItem(slot(buyerId,scope))
  if (!raw) return null
  const f=JSON.parse(raw)
  if (!f || f.buyerId!==buyerId || typeof f.key!=='string' || !/^[-a-zA-Z0-9_]{16,100}$/.test(f.key) ||
      !Array.isArray(f.items) || !f.items.length || f.items.length>50 || !f.items.every(validLine) ||
      (typeof scope==='string' && scope && (f.items.length!==1 || f.items[0].productId!==scope))) {
    throw Error('Invalid pending catalog action.')
  }
  return f
}
export function saveCatalogFiling(f:CatalogBulkFiling, scope?:FilingScope) {
  sessionStorage.setItem(slot(f.buyerId,scope),JSON.stringify(f))
}
export function clearCatalogFiling(f:CatalogBulkFiling, scope?:FilingScope) {
  if (storedCatalogFiling(f.buyerId,scope)?.key===f.key) sessionStorage.removeItem(slot(f.buyerId,scope))
}
