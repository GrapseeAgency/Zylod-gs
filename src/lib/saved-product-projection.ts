import {exactOrdinaryAmounts} from '@/lib/ordinary-settlement'
import type {Prisma} from '@prisma/client'
import {exactPurchaseQuantity} from '@/lib/purchase-quantity'
import {isUsableReviewedPurchaseBasis,reviewedPurchaseUnitLabel} from '@/lib/purchase-basis-precondition'

export const savedProduct = {select:{id:true,name:true,slug:true,sku:true,basePrice:true,currency:true,unit:true,bundleSize:true,moq:true,maxOrderQty:true,
  stockQuantity:true,ratingAvg:true,reviewCount:true,thumbnailUrl:true,isActive:true,isApproved:true,supplier:{select:{id:true,companyName:true,verificationStatus:true}},
  variants:{select:{id:true,variantName:true,variantValue:true,sku:true,stockQuantity:true,priceOverride:true}},
  priceTiers:{orderBy:{minQty:'asc' as const},select:{id:true,productId:true,minQty:true,maxQty:true,pricePerUnit:true}}}} as const
export function projectSaved(row:Prisma.savedForLaterGetPayload<{include:{product:typeof savedProduct}}>){
  const {variants,...p}=row.product, qty=row.quantity, choice=row.variantId?variants.find(v=>v.id===row.variantId):null
  const published=p.isActive&&p.isApproved
  let reason:string|null=null
  if(!published)reason='Listing unavailable'
  else if(p.currency!=='BDT'||!isUsableReviewedPurchaseBasis(p))reason='Purchasing terms unavailable'
  else if(row.variantId&&!choice)reason='Saved option unavailable'
  else if(!row.variantId&&variants.length)reason='No option was saved'
  else if(exactPurchaseQuantity(qty)===null)reason='Saved quantity requires review'
  else if(qty<p.moq)reason='Saved quantity is below the current minimum'
  else if(qty>Math.min(p.stockQuantity,choice?.stockQuantity??p.stockQuantity,p.maxOrderQty??10000,10000))reason='Saved quantity is unavailable'
  const tier=p.priceTiers.find(t=>qty>=t.minQty&&(t.maxQty===null||qty<=t.maxQty))
  const price=choice?.priceOverride??tier?.pricePerUnit??p.basePrice
  if(!reason&&exactPurchaseQuantity(price)===null)reason='Current price unavailable'
  return {...row,product:p,savedTerms:{savedQuantity:qty,variantId:row.variantId,variantName:published?choice?.variantName??null:null,variantValue:published?choice?.variantValue??null:null,
    variantSku:published?choice?.sku??null:null,productSku:published?p.sku:null,purchasingUnit:published?reviewedPurchaseUnitLabel(p):null,
    currentUnitPrice:reason?null:price,savedLineGoods:reason?null:(exactOrdinaryAmounts([{quantity:qty,unitPrice:price}])?.payable??null),reason}}
}
