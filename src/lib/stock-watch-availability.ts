import { watchBasis } from './price-watch-basis'
import type { Prisma } from '@prisma/client'

export const stockWatchProductSelect = {
  id:true,name:true,basePrice:true,stockQuantity:true,thumbnailUrl:true,isActive:true,isApproved:true,currency:true,unit:true,bundleSize:true,
} as const satisfies Prisma.productsSelect
export const stockWatchVariantSelect = {
  id:true,productId:true,variantName:true,variantValue:true,stockQuantity:true,priceOverride:true,
} as const satisfies Prisma.productVariantsSelect
type Product=Prisma.productsGetPayload<{select:typeof stockWatchProductSelect}>
type Variant=Prisma.productVariantsGetPayload<{select:typeof stockWatchVariantSelect}>
type Watch={restockNotificationId:string|null;status:string;lastNotifiedAt:Date|null;productId:string;variantId:string|null;variantLabel:string|null;productImage:string|null}

/** A missing historical variant is never replaced with the parent aggregate.
 * variantLabel is the existing evidence of a previously selected option if
 * an old variant key was set null. Keep the recorded watch status separate
 * from the live stock projection. */
export function stockWatchAvailability(watch:Watch,product:Product|undefined|null,variant:Variant|undefined|null) {
  const variantWatch=watch.variantId!==null||watch.variantLabel!==null
  const exactVariant=variantWatch&&variant?.id===watch.variantId&&variant.productId===watch.productId?variant:null
  const exactProduct=product?.id===watch.productId&&product.isActive&&product.isApproved?product:null
  const stockEvidence=exactProduct?(variantWatch?exactVariant?'exact_variant':'unknown':'listing'):'unknown'
  // Numeric zero is the pre-existing wire fallback for older clients only.
  // When stockEvidence is unknown it is NOT a measured quantity or price.
  const stockQuantity=stockEvidence==='exact_variant'?exactVariant!.stockQuantity:stockEvidence==='listing'?exactProduct!.stockQuantity:0
  const currentPrice=stockEvidence==='exact_variant'?exactVariant!.priceOverride??exactProduct!.basePrice:stockEvidence==='listing'?exactProduct!.basePrice:0
  const variantLabel=exactVariant?`${exactVariant.variantName}: ${exactVariant.variantValue}`.replace(/\s+/g,' ').trim():watch.variantLabel
  const basis=watchBasis(exactProduct)
  return {
    notificationEvidence:watch.restockNotificationId?'recorded':watch.status==='notified'||watch.lastNotifiedAt?'unknown':'none',
    restockNotificationId:watch.restockNotificationId,
    stockEvidence,
    stockQuantity,
    currentPrice,
    inStock:stockEvidence!=='unknown'&&!!exactProduct?.isActive&&stockQuantity>0,
    variantLabel,
    productImage:watch.productImage??exactProduct?.thumbnailUrl??null,
    unit:basis?.unit??null,
    currency:exactProduct?.currency??null,
    baseUnit:basis?.baseUnit??null,
    bundleSize:basis?.bundleSize??null,
  }
}
