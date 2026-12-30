import { compareWatchBases, recordedWatchBasis, watchBasis } from './price-watch-basis'
import { db } from '@/lib/db'
import { persistNotification, broadcastPersistedNotification } from '@/lib/notifications'
import { checkoutTransaction } from '@/lib/checkout-write'

/** Record a met listing-price threshold and its real in-app notice together.
 * The manual sweep can observe a met target without evidence of a prior drop;
 * seller hooks require a real decrease. Neither path promises external delivery. */
export async function evaluatePriceWatch(id:string, previousPrice?:number) {
  const result = await checkoutTransaction(true, async tx => {
    const watch=await tx.priceAlerts.findUnique({where:{id}})
    if(!watch || watch.status!=='active')return null
    const product=await tx.products.findFirst({
      where:{id:watch.productId,isActive:true,isApproved:true,currency:'BDT'},
      select:{id:true,name:true,basePrice:true,unit:true,bundleSize:true},
    })
    if(!product || compareWatchBases(recordedWatchBasis(watch),watchBasis(product))!=='same_basis' || product.basePrice>watch.targetPrice || (previousPrice!==undefined && product.basePrice>=previousPrice))return null
    const notice=await persistNotification(tx,{userId:watch.userId,type:'price_drop',
      title:`Price target met: ${product.name}`,
      body:`The recorded listing price for ${product.name} is ৳${product.basePrice}, meeting your target of ৳${watch.targetPrice}. Review the current pack, quantity and terms before ordering.`,
      relatedEntityId:product.id,
    })
    if(!notice)return null
    const changed=await tx.priceAlerts.updateMany({where:{id,status:'active',targetPrice:watch.targetPrice},
      data:{status:'triggered',currentPrice:product.basePrice,lastNotifiedAt:notice.createdAt,triggerNotificationId:notice.id}})
    // Roll back the notice as well if the watch changed.
    if(changed.count!==1)throw new Error('Price watch changed during evaluation')
    return {notice,productName:product.name}
  })
  if(result)broadcastPersistedNotification(result.notice)
  return result
}

export function notifyPriceDrop(productId:string,previousPrice:number,newPrice:number):void {
  if(!(newPrice<previousPrice))return
  void (async()=>{
    const active=await db.priceAlerts.findMany({where:{productId,status:'active'},select:{id:true}})
    for(const watch of active)await evaluatePriceWatch(watch.id,previousPrice)
  })().catch(error=>console.error('Price-drop evaluation error:',error))
}
