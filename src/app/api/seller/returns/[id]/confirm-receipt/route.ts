import { Prisma } from '@prisma/client'
import { inventoryChange, InventoryGridError } from '@/lib/inventory-quantity-grid'
import { exactNonNegativePurchaseQuantity } from '@/lib/purchase-quantity'
import { readPurchaseInputJson } from '@/lib/purchase-input-json'
import { restorationBasisConflict } from '@/lib/order-restoration-basis'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { resolveSupplierProfile, SUPPLIER_PROFILE_REQUIRED } from '@/lib/supplier-scope'
import { broadcastToRoom } from '@/lib/realtime-broadcast'
import { notifyBackInStock, notifyVariantBackInStock } from '@/lib/stock-alerts'

/** Physical receipt of the supplier's approved return lines. Every line
 * requires an explicit inspected resellable quantity. Unsellable received
 * goods never increment sellable stock; sold counts reflect physical returns.
 * The one receipt, live product/variant counters, inventory revision and
 * audit commit together. Cumulative physically confirmed receipts determine
 * whether the shipment is fully returned. No warehouse location is guessed.
 * No cash or refund decision is made by this endpoint.
 */
const BodySchema = z
  .object({
    note: z.string().max(500).optional(),
    restockItems:z.array(z.object({returnItemId:z.string().min(1),quantity:z.number().finite().min(0)}).strict()).min(1).max(100).optional(),
  })
  .strict()

class ReceiptReconcileError extends Error { constructor(message:string,public status=409){super(message)} }
const qty=(n:number)=>Math.round(n*1000)/1000
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  // 1) Auth first — 401 before anything else.
  const auth = await authenticateRequest(request)
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
  }

  // 2) Seller scope — a session without a real supplierProfile is honest 403.
  const profile = await resolveSupplierProfile(auth.user)
  if (!profile) {
    return NextResponse.json(SUPPLIER_PROFILE_REQUIRED, { status: 403 })
  }

  // 3) Rate limit third.
  const rl = checkRateLimit(request, 'seller-return-receipt', 20, 60_000)
  if (!rl.ok) return rateLimitResponse(rl)

  try {
    const { id } = await params

    const submitted = await readPurchaseInputJson(request).catch(() => null)
    const parsed = BodySchema.safeParse(submitted?.body ?? {})
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid payload', issues: parsed.error.flatten().fieldErrors },
        { status: 400 }
      )
    }
    const note = (parsed.data.note ?? '').trim() || null

    // 4) The return row — same 404 as nonexistent when missing.
    const existing = await db.returnRequests.findUnique({ where: { id } })
    if (!existing) {
      return NextResponse.json({ error: 'Return request not found' }, { status: 404 })
    }

    // 5) Match the returned order's exact lines, not an unrelated window
    // of this supplier's later procurement history.
    const returnItems = await db.returnRequestItems.findMany({ where: { returnRequestId: id } })
    const myOrderItems = await db.orderItems.findMany({
      where: { id: { in: [...new Set(returnItems.map(i => i.orderItemId))] },
        subOrder: { supplierId: profile.id, orderId: existing.orderId } },
      select: { id: true },
    })
    const myItemIds = new Set(myOrderItems.map(i => i.id))
    const myReturnItems = returnItems.filter((i) => myItemIds.has(i.orderItemId))

    // No ownership leak: a return with zero of my lines = a return I cannot
    // see (same 404 as a nonexistent one).
    if (myReturnItems.length === 0) {
      return NextResponse.json({ error: 'Return request not found' }, { status: 404 })
    }

    // 6) Status guard — goods only come back after an approval; the refund
    //    ledger ('refunded') is about money and does not block the goods.
    if (existing.status !== 'approved' && existing.status !== 'refunded') {
      return NextResponse.json(
        {
          error: `This return (${existing.returnNumber}) is '${existing.status}' — goods can only be received back after the return is approved.`,
        },
        { status: 409 }
      )
    }

    // 7) Idempotency — one receipt per (return, supplier), explicit 409.
    const alreadyReceived = await db.returnReceipts.findUnique({
      where: { returnRequestId_supplierId: { returnRequestId: id, supplierId: profile.id } },
    })
    if (alreadyReceived) {
      return NextResponse.json(
        {
          error: `Receipt already confirmed for ${existing.returnNumber} on ${alreadyReceived.createdAt.toISOString()} — stock was already restored for your items.`,
        },
        { status: 409 }
      )
    }

    // Physical receipt is not a promise that damaged goods are sellable.
    // Every own line requires an explicit inspected restock quantity.
    const declaration=parsed.data.restockItems
    const byReturnItem=new Map(declaration?.map(i=>[i.returnItemId,i.quantity])??[])
    if(!declaration||declaration.length!==myReturnItems.length||byReturnItem.size!==myReturnItems.length||
       myReturnItems.some(i=>!byReturnItem.has(i.id)||byReturnItem.get(i.id)!>i.quantity)){
      return NextResponse.json({error:'Specify the inspected resellable quantity for every returned item, from zero up to its physically received quantity.'},{status:422})
    }
    if(declaration.some((entry,index)=>exactNonNegativePurchaseQuantity(submitted?.restockItemQuantities[index])!==entry.quantity)){
      return NextResponse.json({error:'Sellable inventory must be declared in exact hundredths of the original purchasing unit (including zero). Reconcile any smaller physical remainder separately; the receipt has not been recorded.'},{status:422})
    }
    const restockedLines=myReturnItems.filter(i=>byReturnItem.get(i.id)!>0).length
    const inspectionDetails=myReturnItems.map(i=>({returnItemId:i.id,orderItemId:i.orderItemId,receivedQuantity:i.quantity,restockQuantity:byReturnItem.get(i.id)!}))
    // 8) Real rows to restore: product/variant + metadata.
    const orderItemRows = await db.orderItems.findMany({
      where: { id: { in: myReturnItems.map((i) => i.orderItemId) } },
      select: {
        id: true,
        quantity: true,
        totalPrice: true,
        productId: true,
        variantId: true,
      },
    })
    const orderItemById = new Map(orderItemRows.map((i) => [i.id, i]))

    const productIds = [...new Set(orderItemRows.map((i) => i.productId))]
    const productRows = await db.products.findMany({
      where: { id: { in: productIds } },
      select: { id: true, stockQuantity: true, soldCount: true, unit: true, bundleSize: true },
    })
    // Running stock counters (updated inside the tx) + the immutable unit/bundle
    // metadata (units never change during a restore) are kept separately so the
    // types stay honest — no fabricated defaults.
    const productBefore = new Map<string, { stockQuantity: number; soldCount: number }>(
      productRows.map((p) => [p.id, { stockQuantity: p.stockQuantity, soldCount: p.soldCount }])
    )
    const productMeta = new Map<string, { unit: string; bundleSize: number | null }>(
      productRows.map((p) => [p.id, { unit: p.unit, bundleSize: p.bundleSize }])
    )

    const variantIds = orderItemRows
      .map((i) => i.variantId)
      .filter((v): v is string => typeof v === 'string')
    const variantRows = variantIds.length
      ? await db.productVariants.findMany({
          where: { id: { in: variantIds } },
          select: { id: true, stockQuantity: true },
        })
      : []
    const variantBefore = new Map(variantRows.map((v) => [v.id, v]))
    // Task 65: variant goods this receipt puts back on the shelf — each
    // completes only the watches pinned to THAT variant (variantId → productId).
    const variantFeed = new Map<string, string>()

    // Restored value = the same prorated math the seller queue displays:
    // Σ(orderItem.totalPrice × returnedQty ÷ orderedQty) over MY items.
    let restoredValue = 0
    for (const ri of myReturnItems) {
      const oi = orderItemById.get(ri.orderItemId)
      if (!oi) continue
      restoredValue += (oi.totalPrice * byReturnItem.get(ri.id)!) / oi.quantity
    }
    restoredValue = Math.round(restoredValue * 100) / 100

    // Cumulative physically received quantities are evaluated inside the
    // receipt transaction; non-resellable goods still count as received.
    const fullyReturnedSubOrderIds:string[]=[]
    // 10) ONE transaction: receipt + stock restore + subOrder flips + audit.
    const now = new Date()
    const receipt = await db.$transaction(async (tx) => {
      const liveReturn=await tx.returnRequests.findUnique({where:{id},select:{status:true,orderId:true}})
      if(!liveReturn||!['approved','refunded'].includes(liveReturn.status)) throw new ReceiptReconcileError('Return approval changed; reload.')
      const originalOrder = await tx.orders.findUnique({ where: { id: liveReturn.orderId }, select: { financialSnapshot: true } })
      const returningLines = myReturnItems.flatMap(ri => { const line = orderItemById.get(ri.orderItemId); return line ? [line] : [] })
      const basisConflict = await restorationBasisConflict(tx, originalOrder?.financialSnapshot ?? null, returningLines)
      if (basisConflict) throw new ReceiptReconcileError(basisConflict)
      const created = await tx.returnReceipts.create({
        data: {
          returnRequestId: id,
          supplierId: profile.id,
          receivedById: auth.user!.id,
          note,
          itemsRestored:restockedLines,
          restockDetails:JSON.stringify(inspectionDetails),
          restoredValue,
        },
      })

      for (const ri of myReturnItems) {
        const oi = orderItemById.get(ri.orderItemId)
        if (!oi) continue
        const restock=byReturnItem.get(ri.id)!
        const before=await tx.products.findUnique({where:{id:oi.productId},select:{stockQuantity:true,soldCount:true,inventoryRevision:true}})
        if(!before) throw new ReceiptReconcileError('Original inventory is missing; reconcile before confirming receipt.')
        // Zero sellable quantity is an actual declaration, not permission to
        // round a legacy stock count. Leave that count exactly untouched.
        const stock=restock>0?inventoryChange(before.stockQuantity,restock):null
        const sold=inventoryChange(before.soldCount,-ri.quantity)
        const changed=await tx.products.updateMany({where:{id:oi.productId,inventoryRevision:before.inventoryRevision,
          soldCount:sold.matches,...(stock?{stockQuantity:stock.matches}:{})},
          data:{...(stock?{stockQuantity:stock.next}:{}),soldCount:sold.next,inventoryRevision:{increment:1}}})
        if(changed.count!==1) throw new ReceiptReconcileError('Inventory changed; review the current return receipt and retry.')
        productBefore.set(oi.productId,{stockQuantity:stock?.next??before.stockQuantity,soldCount:sold.next})
        if(oi.variantId && restock>0){
          const variant=await tx.productVariants.findFirst({where:{id:oi.variantId,productId:oi.productId},select:{stockQuantity:true}})
          if(!variant) throw new ReceiptReconcileError('Variant inventory is missing; reconcile before receipt.')
          const restored=inventoryChange(variant.stockQuantity,restock)
          const changed=await tx.productVariants.updateMany({where:{id:oi.variantId,productId:oi.productId,stockQuantity:restored.matches},
            data:{stockQuantity:restored.next}})
          if(changed.count!==1) throw new ReceiptReconcileError('Variant inventory changed; review the current return receipt and retry.')
          variantBefore.set(oi.variantId,{id:oi.variantId,stockQuantity:restored.next})
          variantFeed.set(oi.variantId,oi.productId)
        }
      }
      const orderReturns=await tx.returnRequests.findMany({where:{orderId:existing.orderId,status:{in:['approved','refunded']}},select:{id:true}})
      const physicallyReceived=await tx.returnReceipts.findMany({where:{supplierId:profile.id,returnRequestId:{in:orderReturns.map(r=>r.id)}},select:{returnRequestId:true}})
      const receivedLines=await tx.returnRequestItems.findMany({where:{returnRequestId:{in:physicallyReceived.map(r=>r.returnRequestId)}}})
      const receivedByItem=new Map<string,number>()
      for(const line of receivedLines) receivedByItem.set(line.orderItemId,qty((receivedByItem.get(line.orderItemId)??0)+line.quantity))
      const currentShipments=await tx.subOrders.findMany({where:{orderId:existing.orderId,supplierId:profile.id,status:'delivered'},select:{id:true,items:{select:{id:true,quantity:true}}}})
      fullyReturnedSubOrderIds.push(...currentShipments.filter(s=>s.items.length>0&&s.items.every(i=>(receivedByItem.get(i.id)??0)>=qty(i.quantity))).map(s=>s.id))
      if (fullyReturnedSubOrderIds.length > 0) {
        await tx.subOrders.updateMany({
          where: { id: { in: fullyReturnedSubOrderIds },status:'delivered' },
          data: { status: 'returned', updatedAt: now },
        })
      }

      await tx.auditLogs.create({
        data: {
          actorId: auth.user!.id,
          action: 'return_received',
          entityType: 'returnRequests',
          entityId: id,
          metadata: JSON.stringify({
            returnNumber: existing.returnNumber,
            orderId: existing.orderId,
            supplierId: profile.id,
            itemsRestored:restockedLines,
            restoredValue,
            note,
            inspectionDetails,
            subOrdersMarkedReturned: fullyReturnedSubOrderIds,
            perItem: myReturnItems.map((ri) => {
              const oi = orderItemById.get(ri.orderItemId)
              const pb = oi ? productBefore.get(oi.productId) : undefined
              return {
                orderItemId: ri.orderItemId,
                productId: oi?.productId ?? null,
                quantity: ri.quantity,
                stockAfter: pb?.stockQuantity ?? null,
                soldCountAfter: pb?.soldCount ?? null,
              }
            }),
          }),
        },
      })

      return created
    })

    // 11) Broadcasts AFTER commit — fire-and-forget, DB is the truth.
    const allReturnItemRows = await db.orderItems.findMany({
      where: { id: { in: returnItems.map((i) => i.orderItemId) } },
      select: { id: true, subOrder: { select: { supplierId: true } } },
    })
    const returnItemSupplierById = new Map(allReturnItemRows.map((i) => [i.id, i.subOrder.supplierId]))
    const distinctSuppliers = [...new Set(returnItems.map((ri) => returnItemSupplierById.get(ri.orderItemId)).filter((s): s is string => Boolean(s)))]

    const receipts = await db.returnReceipts.findMany({
      where: { returnRequestId: id },
      select: { supplierId: true },
    })
    const fullyReceived =
      distinctSuppliers.length > 0 && distinctSuppliers.every((sid) => receipts.some((r) => r.supplierId === sid))

    const admins = await db.users.findMany({ where: { userType: 'admin' }, select: { id: true } })
    const receiptPayload = {
      returnId: id,
      returnNumber: existing.returnNumber,
      orderId: existing.orderId,
      supplierId: profile.id,
      itemsRestored:restockedLines,
      restoredValue,
      fullyReceived,
      createdAt: receipt.createdAt.toISOString(),
    }
    void Promise.allSettled([
      broadcastToRoom(`seller:${profile.id}`, 'return:received', receiptPayload),
      ...distinctSuppliers
        .filter((sid) => sid !== profile.id)
        .map((sid) => broadcastToRoom(`seller:${sid}`, 'return:received', receiptPayload)),
      ...admins.map((a) => broadcastToRoom(`admin:${a.id}`, 'return:received', receiptPayload)),
      broadcastToRoom(`order:${existing.orderId}`, 'return:received', receiptPayload),
      ...productIds.map((pid) => {
        const p = productBefore.get(pid)
        const meta = productMeta.get(pid)
        return broadcastToRoom(`product:${pid}`, 'product:stock', {
          productId: pid,
          stockQuantity: p?.stockQuantity ?? null,
          unit: meta?.unit ?? null,
          bundleSize: meta?.bundleSize ?? null,
          inStock: (p?.stockQuantity ?? 0) > 0,
          soldCount: p?.soldCount ?? null,
        })
      }),
    ])
    // Task 61: received goods are back on the shelf — event-driven
    // back-in-stock evaluation (no cron), after commit, fire-and-forget.
    for (const pid of productIds) {
      if(inspectionDetails.some(d=>d.restockQuantity>0&&orderItemById.get(d.orderItemId)?.productId===pid)) notifyBackInStock(pid)
    }
    // Task 65: returned VARIANT goods complete the watches pinned to that
    // exact variant only.
    for (const [variantId, productId] of variantFeed) {
      notifyVariantBackInStock(productId, variantId)
    }

    return NextResponse.json({
      success: true,
      data: {
        receiptId: receipt.id,
        returnNumber: existing.returnNumber,
        itemsRestored:restockedLines,
        restoredValue,
        subOrdersMarkedReturned: fullyReturnedSubOrderIds,
        fullyReceived,
        createdAt: receipt.createdAt.toISOString(),
      },
      message: `Receipt confirmed for ${existing.returnNumber} — ${restockedLines} inspected item line(s) returned to sellable stock.`,
    })
  } catch (error) {
    if(error instanceof InventoryGridError) return NextResponse.json({error:'Stock counters or the original return quantity are outside the supported purchase grid. Reconcile inventory before receipt.'},{status:409})
    if(error instanceof ReceiptReconcileError) return NextResponse.json({error:error.message},{status:error.status})
    if(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2002') return NextResponse.json({error:'Receipt was already confirmed'},{status:409})
    console.error('Seller return receipt error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
