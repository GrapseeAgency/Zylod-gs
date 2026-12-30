import { watchBasis, recordedWatchBasis, compareWatchBases } from './price-watch-basis'
import type { Prisma } from '@prisma/client'

export const priceWatchProductSelect={id:true,basePrice:true,stockQuantity:true,thumbnailUrl:true,unit:true,bundleSize:true} as const satisfies Prisma.productsSelect
type Listing=Prisma.productsGetPayload<{select:typeof priceWatchProductSelect}>
type Watch={targetBaseUnit:string|null;targetBundleSize:number|null;currentPrice:number;status:string;targetPrice:number;productImage:string|null;lastNotifiedAt:Date|null;triggerNotificationId:string|null}

export function priceWatchProjection(watch:Watch,product:Listing|undefined|null) {
  const recorded=Boolean(watch.triggerNotificationId)
  const targetBasis=recordedWatchBasis(watch),currentBasis=watchBasis(product)
  return {
    targetBasis,currentBasis,comparisonEvidence:compareWatchBases(targetBasis,currentBasis),
    // Preserve the old numeric wire field for older clients; without a current listing it is historical.
    currentPrice:product?.basePrice??watch.currentPrice,
    currentPriceEvidence:product?'listing':'unknown',
    triggerEvidence:recorded?'recorded':watch.status==='triggered'||watch.lastNotifiedAt?'unknown':'none',
    triggerNotificationId:watch.triggerNotificationId,
    triggerPrice:recorded?watch.currentPrice:null,
    inStock:(product?.stockQuantity??0)>0,
    productImage:watch.productImage??product?.thumbnailUrl??null,
    unit:currentBasis?.unit??null,
    baseUnit:currentBasis?.baseUnit??null,bundleSize:currentBasis?.bundleSize??null,
  }
}
