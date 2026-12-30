import { z } from 'zod'
import { roundQty } from '@/lib/product-contract'
import { isUsableReviewedPurchaseBasis, normalizeReviewedPurchaseBasis } from './purchase-basis-precondition'

const skuSchema = z.object({
  productId: z.string().min(1), productName: z.string(), productSku: z.string().nullable(), supplierId: z.string().min(1),
  variantId: z.string().nullable(), variantName: z.string().nullable(), variantValue: z.string().nullable(), variantSku: z.string().nullable(),
  // Existing approved listings include older units (e.g. meter/liter/bag).
  // Preserve the actual purchasable label exactly; do not alias or convert it.
  unit: z.string().min(1).max(100).refine(u=>!!u.trim()), baseUnit: z.string().min(1).max(100).refine(u=>!!u.trim()), bundleSize: z.number().positive().nullable(),
}).strict()
export const offerSchema = skuSchema.extend({ quantity: z.number().positive(), pricePerUnit: z.number().positive(), totalPrice: z.number().positive(), lineTotalRule:z.literal('integer_hundredths_v1').optional() }).strict()
export type RfqSku = z.infer<typeof skuSchema>
export type RfqOffer = z.infer<typeof offerSchema>
type ProductRow = { id: string; name: string; sku: string|null; supplierId: string; unit: string; bundleSize: number|null }
type VariantRow = { id:string; variantName:string; variantValue:string; sku:string|null }
type RequestQuantity = { quantity:number|null; unit:string; items:{quantity:number;unit:string}[] }

/** The stock/price quantity is a purchasable bundle when bundleSize > 1,
 * never silently a count of individual pieces in that bundle. */
export function rfqSku(product: ProductRow, variant?: VariantRow|null): RfqSku | null {
  // A recorded sub-unit or invalid pack is unresolved, not a plain unit. Only
  // new live SKU captures are gated; never reinterpret historical snapshots.
  if(!isUsableReviewedPurchaseBasis(product))return null
  const {bundleSize}=normalizeReviewedPurchaseBasis(product)
  const result=skuSchema.safeParse({productId:product.id,productName:product.name,productSku:product.sku ?? null,supplierId:product.supplierId,
    variantId:variant?.id ?? null,variantName:variant?.variantName ?? null,variantValue:variant?.variantValue ?? null,variantSku:variant?.sku ?? null,
    baseUnit:product.unit,unit:bundleSize ? 'bundle' : product.unit,bundleSize})
  return result.success?result.data:null
}
function parse<T>(schema:z.ZodType<T>,raw:string|null|undefined):T|null {
  if(!raw)return null
  try { const r=schema.safeParse(JSON.parse(raw));return r.success?r.data:null } catch { return null }
}
export const parseRequestedSku=(raw:string|null|undefined)=>parse(skuSchema,raw)
export const parseRfqOffer=(raw:string|null|undefined)=>parse(offerSchema,raw)

/** A linked request constrains the actual listing, pack and optional exact
 * requested variant. A seller cannot substitute even their own other SKU. */
export function matchesRequestedSku(requested:RfqSku, offered:RfqSku):boolean {
  return requested.productId===offered.productId && requested.supplierId===offered.supplierId &&
    requested.productName===offered.productName && requested.productSku===offered.productSku && requested.unit===offered.unit &&
    requested.baseUnit===offered.baseUnit && requested.bundleSize===offered.bundleSize &&
    (!requested.variantId || (requested.variantId===offered.variantId && requested.variantName===offered.variantName && requested.variantValue===offered.variantValue && requested.variantSku===offered.variantSku))
}
export function sameRfqSku(a:RfqSku,b:RfqSku):boolean {
  return matchesRequestedSku(a,b) && a.variantId===b.variantId && a.variantName===b.variantName && a.variantValue===b.variantValue && a.variantSku===b.variantSku
}

/** Inquiry quotes can retain their legacy overall price convention, but a
 * real one-SKU conversion must never sum distinct lines or guess quantity 1. */
export function orderableRequestQuantity(rfq:RequestQuantity):number|null {
  if(rfq.items.length>1)return null
  const item=rfq.items[0]
  if(item && item.unit!==rfq.unit)return null
  const quantity=rfq.quantity
  if(quantity==null || !Number.isFinite(quantity) || roundQty(quantity)<=0)return null
  if(item && rfq.quantity!=null && roundQty(item.quantity)!==roundQty(rfq.quantity))return null
  return roundQty(quantity)
}
export function advisoryQuoteQuantity(rfq:RequestQuantity):number {
  const sum=rfq.items.reduce((total,item)=>total+(Number.isFinite(item.quantity)?item.quantity:0),0)
  return roundQty(rfq.quantity ?? (sum>0?sum:1))
}
/** A new explicit single-line quote uses the same whole-poisha half-up rule
 * as a catalog basket. Original grid values and the intermediate product
 * must be representable; a zero or overlarge line is not a payable offer. */
export function negotiatedLineTotal(quantity:number,pricePerUnit:number):number|null{
  const units=Math.round(quantity*100),cents=Math.round(pricePerUnit*100)
  if(!Number.isSafeInteger(units)||!Number.isSafeInteger(cents)||units<=0||cents<=0||units/100!==quantity||cents/100!==pricePerUnit)return null
  const hundredths=units*cents
  if(!Number.isSafeInteger(hundredths))return null
  const whole=Math.trunc(hundredths/100)+(hundredths%100>=50?1:0)
  return whole>0?whole/100:null
}
export function exactNewRfqOffer(sku:RfqSku,quantity:number,pricePerUnit:number):RfqOffer|null {
  const totalPrice=negotiatedLineTotal(quantity,pricePerUnit)
  return totalPrice===null?null:{...sku,quantity,pricePerUnit,totalPrice,lineTotalRule:'integer_hundredths_v1'}
}
/** Unversioned explicit offers and legacy fallback use the originally stored
 * arithmetic. A past buyer/supplier agreement is not repriced on upgrade. */
export function recordedRfqTotalMatches(offer:RfqOffer):boolean{
  return offer.totalPrice===(offer.lineTotalRule==='integer_hundredths_v1'
    ?negotiatedLineTotal(offer.quantity,offer.pricePerUnit):roundQty(offer.quantity*offer.pricePerUnit))
}
export function createRfqOffer(sku:RfqSku,quantity:number,pricePerUnit:number):RfqOffer {
  return {...sku,quantity,pricePerUnit,totalPrice:roundQty(quantity*pricePerUnit)}
}
export function offerUnitLabel(sku:Pick<RfqSku,'unit'|'baseUnit'|'bundleSize'>):string {
  return sku.bundleSize ? `bundle (${sku.bundleSize} ${sku.baseUnit})` : sku.unit
}

/** Existing accepted linked simple-unit, nonvariant quotes keep their prior
 * negotiated-order path. No legacy variant, freeform or ambiguous bundle is
 * retroactively bound to a SKU the buyer never agreed to. */
export function legacyLinkedOffer(rfq:RequestQuantity & {productId:string|null;requestedVariantId:string|null;requestedSkuSnapshot:string|null}, quote:{supplierId:string;pricePerUnit:number|null;offerSnapshot:string|null;offeredProductId:string|null;offeredVariantId:string|null;offerMode?:string|null}, product:(ProductRow & { isActive:boolean;isApproved:boolean;variants?: unknown[] })|null):RfqOffer|null {
  if(quote.pricePerUnit===null || quote.offerMode || quote.offerSnapshot || quote.offeredProductId || quote.offeredVariantId || !rfq.productId || rfq.requestedVariantId || !product || product.id!==rfq.productId || !product.isActive || !product.isApproved || product.supplierId!==quote.supplierId || product.variants?.length)return null
  const sku=rfqSku(product)
  const quantity=orderableRequestQuantity({...rfq,quantity:rfq.quantity??(!rfq.requestedSkuSnapshot&&rfq.items.length===1?rfq.items[0].quantity:null)})
  if(!sku || sku.bundleSize || sku.unit!==rfq.unit || quantity===null)return null
  const requested=parseRequestedSku(rfq.requestedSkuSnapshot)
  if(rfq.requestedSkuSnapshot && (!requested || !sameRfqSku(requested,sku)))return null
  return createRfqOffer(sku,quantity,quote.pricePerUnit)
}
