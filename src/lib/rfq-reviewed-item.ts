import type {Prisma} from '@prisma/client'
import {validReviewedPurchaseBasisDigits} from './purchase-basis-precondition'
import {parseReviewedSampleItem,sameSampleItem,sampleItem,type SampleItem} from './sample-request-terms'
import {rfqSku,type RfqSku} from './rfq-offer'
import {RfqContractError} from './rfq-write'

export class RfqReviewedItemChanged extends RfqContractError{
  constructor(){super('The reviewed listing, supplier, option or purchase pack changed. Review current terms before filing.',409,undefined,'rfq_item_changed')}
}
export function parseRfqReview(input:unknown,rawPack:unknown):SampleItem|null{
  if(input===undefined)return null
  const x=parseReviewedSampleItem(input)
  if(!x||!validReviewedPurchaseBasisDigits(rawPack,{unit:x.baseUnit,bundleSize:x.bundleSize}))throw new RfqContractError('Provide the exact reviewed listing, option and purchase pack.',400)
  return x
}
export function assertRfqReview(review:SampleItem,sku:RfqSku|null,hasOptions:boolean){
  if(!sku||!sameSampleItem(review,sampleItem(sku,hasOptions)))throw new RfqReviewedItemChanged()
  return sku
}
export async function reviewedLinkedRfqSku(tx:Prisma.TransactionClient,productId:string,variantId:string|null,unit:string,review:SampleItem){
  const product=await tx.products.findFirst({where:{id:productId,isActive:true,isApproved:true},select:{id:true,name:true,sku:true,unit:true,bundleSize:true,supplierId:true,variants:{select:{id:true,variantName:true,variantValue:true,sku:true}}}})
  if(!product)throw new RfqReviewedItemChanged()
  const variant=variantId?product.variants.find(v=>v.id===variantId):null
  if(variantId&&!variant)throw new RfqReviewedItemChanged()
  const sku=assertRfqReview(review,rfqSku(product,variant),product.variants.length>0)
  if(sku.unit!==unit)throw new RfqContractError('Use the reviewed listing’s actual purchase unit.',400)
  return sku
}
