import { originalPickingIdentity, recordedOrderPickingIndex } from '@/lib/order-picking-identity'
import { NextRequest, NextResponse } from 'next/server'
import { recordedOrderPurchaseBases, purchaseBasisForOrderItem } from '@/lib/order-restoration-basis'
import { receiptMeasurementView } from '@/lib/return-receipt-measurements'
import { db } from '@/lib/db'
import { authenticateRequest } from '@/lib/auth'
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit'
import { listEvidence } from '@/lib/evidence'

/**
 * GET /api/returns/[id] — one real return request.
 * Visible to its buyer or an admin; everyone else gets 403/404.
 * Refunds (Task 47): the response carries the real refunds[] ledger rows
 * (money that actually moved outside the system) — empty when none exist.
 * Evidence (Task 49-b): the response carries evidencePhotos metadata (id,
 * mimeType, sizeBytes, note, createdAt, url) for THIS request — metadata
 * only, never the bytes; bytes are served by /api/attachments/[id] which
 * enforces the same owner-or-admin rule as this route.
 * Receipts (Task 60-a): the response carries the real seller receipts of the
 * returned GOODS (returnReceipts) + the supplier denominator, so the buyer
 * sees the physical loop close on their own return.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params

    const auth = await authenticateRequest(request)
    if (!auth.authenticated || !auth.user) {
      return NextResponse.json({ error: auth.error || 'Authentication required' }, { status: 401 })
    }

    const rl = checkRateLimit(request, 'return-detail', 60, 60 * 1000)
    if (!rl.ok) return rateLimitResponse(rl)

    const ret = await db.returnRequests.findUnique({
      where: { id },
    })
    if (!ret) return NextResponse.json({ error: 'Return request not found' }, { status: 404 })

    let sellerScope:string|null=null
    if(ret.buyerId!==auth.user.id&&auth.user.userType!=='admin'){
      const profile=auth.user.userType==='supplier'?await db.supplierProfiles.findUnique({where:{userId:auth.user.id},select:{id:true}}):null
      if(!profile) return NextResponse.json({error:'Not authorized to view this return'},{status:403})
      sellerScope=profile.id
    }
    const lines=await db.returnRequestItems.findMany({where:{returnRequestId:ret.id}})
    const itemSupplierRows=await db.orderItems.findMany({where:{id:{in:lines.map(i=>i.orderItemId)},subOrder:{orderId:ret.orderId}},select:{id:true,quantity:true,unitPrice:true,totalPrice:true,subOrder:{select:{id:true,supplierId:true}}}})
    const originalLines=new Map(itemSupplierRows.map(i=>[i.id,i]))
    const receiptLines = new Map(itemSupplierRows.map(i => [i.id, { supplierId: i.subOrder.supplierId, quantity: i.quantity }]))
    const scopedIds=new Set(itemSupplierRows.filter(i=>!sellerScope||i.subOrder.supplierId===sellerScope).map(i=>i.id))
    const retItems=lines.filter(i=>scopedIds.has(i.orderItemId))
    if(sellerScope&&!retItems.length) return NextResponse.json({error:'Return request not found'},{status:404})
    const retRefunds=sellerScope?[]:await db.refunds.findMany({where:{returnRequestId:ret.id},orderBy:{createdAt:'desc'}})
    const evidencePhotos=sellerScope?[]:await listEvidence('return',ret.id)
    const receipts=await db.returnReceipts.findMany({where:{returnRequestId:ret.id,...(sellerScope?{supplierId:sellerScope}:{})},orderBy:{createdAt:'asc'}})
    const supplierCount=sellerScope?1:new Set(itemSupplierRows.map(i=>i.subOrder.supplierId)).size
    const order = await db.orders.findUnique({
      where: { id: ret.orderId },
      select: { id: true, orderNumber: true, paymentStatus: true, financialSnapshot: true },
    })

    const picking=recordedOrderPickingIndex(order?.financialSnapshot??null)
    const bases = recordedOrderPurchaseBases(order?.financialSnapshot ?? null)
    return NextResponse.json({
      success: true,
      data: {
        id: ret.id,
        returnNumber: ret.returnNumber,
        orderId: ret.orderId,
        orderNumber: order?.orderNumber ?? null,
        orderPaymentStatus: order?.paymentStatus ?? null,
        status: ret.status,
        shippingMethod: ret.shippingMethod,
        estimatedRefund: sellerScope?null:ret.estimatedRefund,
        sellerScoped:Boolean(sellerScope),
        resolutionNote:sellerScope?null:ret.resolutionNote,
        resolvedById:sellerScope?null:ret.resolvedById,
        resolvedAt: ret.resolvedAt?.toISOString() ?? null,
        createdAt: ret.createdAt.toISOString(),
        updatedAt: ret.updatedAt.toISOString(),
        items: retItems.map(i => {
          const line=originalLines.get(i.orderItemId)
          return {
          pickingIdentity:line?originalPickingIdentity(picking,line.subOrder,line):null,
          id: i.id,
          orderItemId: i.orderItemId,
          reason: i.reason,
          quantity: i.quantity,
          purchaseBasis: purchaseBasisForOrderItem(bases, i.orderItemId, receiptLines.get(i.orderItemId)?.quantity),
          comments: i.comments,
        }}),
        refunds: retRefunds.map(f => ({
          id: f.id,
          amount: f.amount,
          method: f.method,
          reference: f.reference,
          status: f.status,
          processedAt: f.createdAt.toISOString(),
          note: f.note,
        })),
        evidencePhotos,
        receipts: receipts.map(rc => ({
          supplierId: rc.supplierId,
          ...receiptMeasurementView(rc, retItems, receiptLines, order?.financialSnapshot ?? null),
          itemsRestored: rc.itemsRestored,
          restoredValue: rc.restoredValue,
          note: rc.note,
          receivedAt: rc.createdAt.toISOString(),
        })),
        supplierCount,
      },
    })
  } catch (error) {
    console.error('Return detail error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
