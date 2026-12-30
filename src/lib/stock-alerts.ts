import { db } from '@/lib/db'
import { persistNotification, broadcastPersistedNotification } from '@/lib/notifications'
import { checkoutTransaction } from '@/lib/checkout-write'
import { stockWatchAvailability, stockWatchProductSelect, stockWatchVariantSelect } from '@/lib/stock-watch-availability'

/** Existing event-driven evaluators and the explicit sweep share one exact
 * committed watch/notice transition. Stock restoration is already committed;
 * an alert is a courtesy, never a condition of the warehouse write.
 *
 * Product-level stock >0 and active listing remain the existing trigger.
 * Selected variants use ONLY their actual stored variant stock. No order,
 * MOQ or dispatch promise is made by a stock observation.
 */
class WatchChanged extends Error {}

/** Atomically persist the real in-app restock notification and one watch
 * status/timestamp. Preferences keep their existing meaning: a suppressed
 * notice is not a sent notice and does not consume the active watch.
 * Concurrent event/sweep calls cannot both consume the same active watch.
 */
export async function evaluateRestockWatch(id:string) {
  try {
    const outcome=await checkoutTransaction(true,async tx=>{
      const alert=await tx.stockAlerts.findUnique({where:{id}})
      if(!alert||alert.status!=='active')return null
      const [product,variant]=await Promise.all([
        tx.products.findUnique({where:{id:alert.productId},select:stockWatchProductSelect}),
        alert.variantId?tx.productVariants.findUnique({where:{id:alert.variantId},select:stockWatchVariantSelect}):null,
      ])
      const availability=stockWatchAvailability(alert,product,variant)
      if(!product||!availability.inStock)return null
      const label=availability.stockEvidence==='exact_variant'?availability.variantLabel:null
      const item=label?`${product.name} — ${label}`:product.name
      const notif=await persistNotification(tx,{
        userId:alert.userId,type:'back_in_stock',title:`Restocked: ${item}`,
        body:`${item} has recorded stock of ${availability.stockQuantity} ${availability.unit??'purchase unit'}(s). Check the current listing, minimum quantity and delivery terms before ordering.`,
        relatedEntityId:product.id,
      })
      if(!notif)return null
      const changed=await tx.stockAlerts.updateMany({where:{id,status:'active'},
        data:{status:'notified',lastNotifiedAt:notif.createdAt,restockNotificationId:notif.id}})
      if(changed.count!==1)throw new WatchChanged()
      return {notif,productName:product.name,label}
    })
    if(outcome)broadcastPersistedNotification(outcome.notif)
    return outcome
  }catch(error){
    if(!(error instanceof WatchChanged))console.error('Back-in-stock evaluation error:',error)
    return null
  }
}

async function evaluateScope(productId:string,variantId:string|null){
  try{
    const active=await db.stockAlerts.findMany({where:{productId,variantId,status:'active',...(variantId===null?{variantLabel:null}:{})},select:{id:true}})
    for(const row of active)await evaluateRestockWatch(row.id)
  }catch(error){console.error('Back-in-stock evaluation error:',error)}
}

/** Product and variant hooks retain their existing fire-and-forget contract.
 * The explicit sweep uses the identical exact predicate, not aggregate stock
 * as a substitute for a watched variant. */
export function notifyBackInStock(productId:string):void{
  void evaluateScope(productId,null)
}
export function notifyVariantBackInStock(productId:string,variantId:string):void{
  void evaluateScope(productId,variantId)
}
