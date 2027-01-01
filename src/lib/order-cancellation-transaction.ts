import type {Prisma} from '@prisma/client'
import {inventoryChange} from './inventory-quantity-grid'
import {restorationBasisConflict} from './order-restoration-basis'

export class ConcurrentCancelError extends Error {}
export class CancelGuardError extends Error {}
const cents=(n:number)=>Math.round(n*100)
type Source={paymentStatus:string,totalAmount:number,subOrders:{id:string,status:string,subtotal:number,shippingCost:number|null}[],payments:{status:string,transactionId:string|null}[]}
// One charge plan is used for the real buyer and seller cancellation as well
// as the seller's read-only preview. It never presumes receipt of money.
export function cancelCharge(current:Source,selectedIds:string[]){
      if(current.paymentStatus!=='unpaid'||current.payments.some(p=>p.status==='success')) throw new ConcurrentCancelError()
      if(current.payments.some(p=>p.status==='pending'&&p.transactionId)) throw new CancelGuardError('An external payment claim is awaiting verification; reconcile it before cancellation.')
      const currentActive=current.subOrders.filter(so=>so.status!=='cancelled')
      const remainingActive=currentActive.filter(so=>!selectedIds.includes(so.id)).length
      const isFullCancel=remainingActive===0
      const currentCharge=currentActive.reduce((n,so)=>n+cents(so.subtotal)+cents(so.shippingCost??0),0)
      if(!isFullCancel&&cents(current.totalAmount)!==currentCharge) throw new CancelGuardError('This order has unallocated order-level charges or discounts; contact finance to reconcile a partial cancellation.')
      const totalAfter=isFullCancel?0:currentActive.filter(so=>!selectedIds.includes(so.id)).reduce((n,so)=>n+cents(so.subtotal)+cents(so.shippingCost??0),0)/100
      return {currentActive,remainingActive,isFullCancel,totalAfter}
}
type Actor={kind:'buyer';actor:string}|{kind:'seller';actor:string;shop:string;reason:string}
export async function applyCancellation(tx:Prisma.TransactionClient,orderId:string,selectedIds:string[],scope:Actor){
      const current=await tx.orders.findUnique({where:{id:orderId},include:{subOrders:{select:{id:true,supplierId:true,status:true,subtotal:true,shippingCost:true,items:{orderBy:{id:'asc'},select:{id:true,productId:true,variantId:true,quantity:true}}}},payments:{select:{status:true,transactionId:true}}}})
      if(!current||scope.kind==='buyer'&&current.buyerId!==scope.actor)throw new ConcurrentCancelError()
      const selected=current.subOrders.filter(s=>selectedIds.includes(s.id))
      if(!selected.length||selected.length!==selectedIds.length||selected.some(s=>!['pending','confirmed'].includes(s.status)||scope.kind==='seller'&&s.supplierId!==scope.shop)||scope.kind==='seller'&&selected.length!==1)throw new ConcurrentCancelError()
      const items=selected.flatMap(s=>s.items),order=current
      const {remainingActive,isFullCancel,totalAfter}=cancelCharge(current,selectedIds)
      const basisConflict = await restorationBasisConflict(tx, current.financialSnapshot, items)
      if (basisConflict) throw new CancelGuardError(basisConflict)
      // RACE GUARD: only rows still pending|confirmed flip; fewer rows than
      // selected means a concurrent request won — roll back so stock is
      // never restored twice.
      const cancelled = await tx.subOrders.updateMany({
        where: { id: { in: selected.map((so) => so.id) }, status: { in: [...['pending','confirmed']] } },
        data: { status: 'cancelled' },
      })
      if (cancelled.count !== selected.length) {
        throw new ConcurrentCancelError()
      }
      await tx.deliveryAssignments.updateMany({where:{subOrderId:{in:selected.map(so=>so.id)},status:'active'},data:{status:'cancelled',completedAt:new Date()}})

      const totalBefore=current.totalAmount
      let paymentsVoided=0
      if(isFullCancel){
        paymentsVoided=(await tx.payments.updateMany({where:{orderId:order.id,status:'pending',transactionId:null},data:{status:'failed'}})).count
      }else{
        // Pending instructions without a submitted reference may be adjusted.
        await tx.payments.updateMany({where:{orderId:order.id,status:'pending',transactionId:null},data:{amount:totalAfter}})
      }
      await tx.orders.update({where:{id:order.id},data:{totalAmount:totalAfter}})

      // Restore stock exactly inversely to the orders POST decrement.
      const stockFeed = new Map<
        string,
        { stockQuantity: number; unit: string; bundleSize: number | null; soldCount: number }
      >()
      // Task 65: variant goods this cancel puts back on the shelf — each
      // completes only the watches pinned to THAT variant.
      const variantFeed = new Map<string, string>() // variantId → productId
      for (const item of items) {
        if (!Number.isFinite(item.quantity) || item.quantity <= 0) throw new CancelGuardError('The recorded order quantity must be reconciled before cancellation.')
        const product = await tx.products.findUnique({
          where: { id: item.productId },
          select: { stockQuantity: true, soldCount: true, inventoryRevision: true, unit: true, bundleSize: true },
        })
        if (!product) throw new CancelGuardError('The original inventory record must be reconciled before cancellation.')
        const stock = inventoryChange(product.stockQuantity, item.quantity)
        const sold = inventoryChange(product.soldCount, -item.quantity)
        if (item.variantId) {
          const variant = await tx.productVariants.findFirst({
            where: { id: item.variantId, productId: item.productId }, select: { stockQuantity: true },
          })
          if (!variant) throw new CancelGuardError('The original inventory option must be reconciled before cancellation.')
          const restored = inventoryChange(variant.stockQuantity, item.quantity)
          const updated = await tx.productVariants.updateMany({
            where: { id: item.variantId, productId: item.productId, stockQuantity: restored.matches },
            data: { stockQuantity: restored.next },
          })
          if (updated.count !== 1) throw new ConcurrentCancelError()
          variantFeed.set(item.variantId, item.productId)
        }
        const updated = await tx.products.updateMany({
          where: { id: item.productId, inventoryRevision: product.inventoryRevision, stockQuantity: stock.matches, soldCount: sold.matches },
          data: { stockQuantity: stock.next, soldCount: sold.next, inventoryRevision: { increment: 1 } },
        })
        if (updated.count !== 1) throw new ConcurrentCancelError()
        // A multi-line order may restore multiple exact variants of this product.
        stockFeed.set(item.productId, { stockQuantity: stock.next, unit: product.unit, bundleSize: product.bundleSize, soldCount: sold.next })
      }

      await tx.auditLogs.create({
        data: {
          actorId: scope.actor,
          action: 'order_cancelled',
          entityType: 'orders',
          entityId: order.id,
          metadata: JSON.stringify({
            orderNumber: order.orderNumber,
            actorType:scope.kind==='buyer'?'buyer':'supplier',
            ...(scope.kind==='seller'?{supplierId:scope.shop,reason:scope.reason}:{}),
            partial: !isFullCancel,
            cancelledSubOrderIds: selected.map((so) => so.id),
            before: {
              subOrderStatuses: order.subOrders.map((so) => so.status),
              paymentStatus: order.paymentStatus,
              totalAmount: totalBefore,
            },
            after: {
              subOrdersCancelled: cancelled.count,
              remainingActive,
              paymentsVoided,
              itemsRestored: items.length,
              totalAmount: totalAfter,
            },
          }),
        },
      })

      return {
        subOrdersCancelled: cancelled.count,
        remainingActive,
        paymentsVoided,
        itemsRestored: items.length,
        totalBefore,
        totalAfter,
        stockFeed,
        variantFeed,
      }

}
