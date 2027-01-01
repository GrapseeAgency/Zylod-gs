import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'
import {effectiveInventoryAlertThreshold,inventoryAlertState} from '@/lib/inventory-alert-policy'
import {monthKey,utcMonthStart} from '@/lib/commercial-report-window'
import {currentlyPaidBooking,supplierPaidCommercialLines,summarizeSupplierCommercialLines,supplierCommercialLineScope} from '@/lib/supplier-commercial-report'
import {parseAddressSnapshot} from '@/lib/addresses'

/**
 * GET /api/supplier/dashboard
 * Real stats, revenue chart, inventory alerts, product performance, customer
 * insights, and pending verifications for the supplier dashboard.
 */
export async function GET(request: NextRequest) {
  const auth = await requireUserType(request, ['supplier'])
  if (!auth.authenticated || !auth.user) {
    return NextResponse.json({ error: 'Supplier authentication required' }, { status: auth.user?403:401 })
  }

  try {
    const supplierId = auth.user.id
    const now = new Date()
    const sixMonthsAgo = utcMonthStart(now,-5)
    const currentMonth=utcMonthStart(now),nextMonth=utcMonthStart(now,1)

    const supplierProfile = await db.supplierProfiles.findUnique({
      where: { userId: supplierId },
      select: { id: true, companyName: true, verificationStatus: true, ratingAvg: true },
    })

    if(!supplierProfile)return NextResponse.json({code:'SUPPLIER_PROFILE_REQUIRED',error:'A seller profile is required.'},{status:403})
    if(supplierProfile.verificationStatus!=='approved')return NextResponse.json({code:'SUPPLIER_APPROVAL_REQUIRED',verificationStatus:supplierProfile.verificationStatus,error:'Seller approval is required.'},{status:403})
    // Product and shipment foreign keys point to the seller profile, not the user id.
    const supplierScopeIds=[supplierProfile.id]

    const [
      productsCount,
      inventoryProducts,
      allSubOrders,
      paidItems,
      revenueByMonthRaw,
      verificationDocs,
      buyerRegionsRaw,
      quoteCount,
      messageCount,
      paidSubOrderAgg,
      pendingSubOrderAgg,
      paidMonthAgg,
      totalOrdersCount,
      pendingOrdersCountReal,
    ] = await Promise.all([
      db.products.count({ where: { supplierId: { in: supplierScopeIds } } }),
      db.products.findMany({
        where: { supplierId: { in: supplierScopeIds } },
        select: { id: true, name: true, stockQuantity: true, stockAlertThreshold:true, unit:true,bundleSize:true },
        orderBy:[{stockQuantity:'asc'},{id:'asc'}],
      }),
      db.subOrders.findMany({
        where: { supplierId: { in: supplierScopeIds } },
        orderBy: { createdAt: 'desc' },
        take: 10,
        include: {
          order: { select: { orderNumber: true, placedAt: true, buyerId: true } },
          items: {
            include: {
              product: { select: { name: true } },
            },
          },
        },
      }),
      supplierPaidCommercialLines(supplierScopeIds),
      db.subOrders.findMany({
        where: { supplierId: { in: supplierScopeIds }, createdAt: { gte: sixMonthsAgo,lt:nextMonth }, ...currentlyPaidBooking },
        select: { createdAt: true, subtotal: true, shippingCost: true },
      }),
      db.sellerVerificationDocuments.findMany({
        where: { supplierId: supplierProfile?.id || '' },
        select: { id: true, documentType: true, status: true, uploadedAt: true },
      }),
      db.subOrders.findMany({
        where: { supplierId: { in: supplierScopeIds } },
        select: {
          order: {
            select: {
              id:true,buyerId:true,shippingAddressSnapshot:true,
              shippingAddress: { select: { city: true } },
            },
          },
        },
      }),
      /* RFQ truth: rfqRequests is the real chain (quoteRequests model was dead
         and purged in Task 52). Count = RFQs this supplier has quoted on. */
      db.rfqRequests.count({ where: { quotes: { some: { supplierId: { in: supplierScopeIds } } } } }),
      /* Task 136 honest-numbers: the dashboard tile says "Unread Messages" —
         the count must be UNREAD (isRead=false, not sent by me) in my
         conversations, not the total message volume (the old count made the
         tile show a lifetime number under an unread label). conversations.
         supplierId is a users.id, so the auth user id scopes it. */
      db.messages.count({
        where: {
          conversation: { supplierId: { in: supplierScopeIds } },
          isRead: false,
          senderId: { not: supplierId },
        },
      }),
      /* Revenue truth: 'paid' only — consistent with /api/supplier/analytics.
         Booked-but-unpaid volume is reported separately as pendingPaymentBDT
         so the seller sees both numbers honestly. */
      db.subOrders.aggregate({
        where: { supplierId: { in: supplierScopeIds }, ...currentlyPaidBooking },
        _sum: { subtotal: true, shippingCost: true },
      }),
      db.subOrders.aggregate({
        where: { supplierId: { in: supplierScopeIds }, status: { notIn: ['cancelled', 'returned'] }, order: { paymentStatus: { in: ['unpaid','partial'] } } },
        _sum: { subtotal: true, shippingCost: true },
      }),
      db.subOrders.aggregate({
        where: { supplierId: { in: supplierScopeIds }, ...currentlyPaidBooking, createdAt: { gte: currentMonth,lt:nextMonth } },
        _sum: { subtotal: true, shippingCost: true },
      }),
      db.subOrders.count({ where: { supplierId: { in: supplierScopeIds }, status: { notIn: ['cancelled', 'returned'] } } }),
      db.subOrders.count({ where: { supplierId: { in: supplierScopeIds }, status: 'pending' } }),
    ])

    /* Aggregates over ALL subOrders (the recent take:10 list is display-only).
       Old code derived totals from that 10-row page — totals silently capped. */
    const totalRevenueBDT = (paidSubOrderAgg._sum.subtotal || 0) + (paidSubOrderAgg._sum.shippingCost || 0)
    const pendingPaymentBDT = (pendingSubOrderAgg._sum.subtotal || 0) + (pendingSubOrderAgg._sum.shippingCost || 0)
    const thisMonthRevenue = (paidMonthAgg._sum.subtotal || 0) + (paidMonthAgg._sum.shippingCost || 0)
    const pendingOrdersCount = pendingOrdersCountReal

    const productPerf=summarizeSupplierCommercialLines(paidItems,[]).products.slice(0,5)
    const lowStock=inventoryProducts.filter(p=>inventoryAlertState(p.stockQuantity,p.stockAlertThreshold)==='low')
    const outOfStock=inventoryProducts.filter(p=>inventoryAlertState(p.stockQuantity,p.stockAlertThreshold)==='out')
    const alertRows=[...outOfStock,...lowStock]
    const months=Array.from({length:6},(_,i)=>utcMonthStart(now,i-5))
    const monthTotals=new Map(months.map(d=>[monthKey(d),0]))
    for(const row of revenueByMonthRaw){
      const key=monthKey(row.createdAt)
      if(monthTotals.has(key))monthTotals.set(key,monthTotals.get(key)!+row.subtotal+(row.shippingCost??0))
    }
    const monthlyRevenue=months.map(d=>({month:d.toLocaleString('en-US',{month:'short',timeZone:'UTC'}),monthKey:monthKey(d),revenue:monthTotals.get(monthKey(d))??0}))
    const sixMonthPaidBookedBDT=monthlyRevenue.reduce((sum,m)=>sum+m.revenue,0)

    const pendingVerifications = verificationDocs
      .filter((d) => d.status === 'pending' || d.status === 'under_review')
      .map((d) => ({
        id: d.id,
        type: d.documentType,
        status: d.status,
        date: d.uploadedAt.toISOString().slice(0, 10),
      }))

    const regionMap = new Map<string, number>()
    const buyerOrderCount = new Map<string,number>()
    // Count every distinct booked parent for the seller, not just its latest
    // 200 shipment rows. A buyer with two shipments in one parent is not
    // thereby a repeat-order buyer.
    const distinctOrders=new Map(buyerRegionsRaw.map(so=>[so.order.id,so.order]))
    for(const order of distinctOrders.values()){
      buyerOrderCount.set(order.buyerId,(buyerOrderCount.get(order.buyerId)??0)+1)
      const city=parseAddressSnapshot(order.shippingAddressSnapshot)?.city||order.shippingAddress?.city
      if(city)regionMap.set(city,(regionMap.get(city)??0)+1)
    }
    const singleOrderBuyers=[...buyerOrderCount.values()].filter(n=>n===1).length
    const repeatBuyers=buyerOrderCount.size-singleOrderBuyers
    const addressedOrderCount=[...regionMap.values()].reduce((n,c)=>n+c,0)
    const topRegions=Array.from(regionMap.entries()).map(([region,orders])=>({region,orders,percentage:addressedOrderCount?Math.round(orders/addressedOrderCount*100):0})).sort((a,b)=>b.orders-a.orders||a.region.localeCompare(b.region)).slice(0,5)

    return NextResponse.json({
      success: true,
      data: {
        stats: {
          totalProducts: productsCount,
          totalOrders: totalOrdersCount,
          pendingOrders: pendingOrdersCount,
          lowStockCount:lowStock.length,
          outOfStockCount:outOfStock.length,
          inventoryAlertCount:alertRows.length,
          totalRevenueBDT,
          pendingPaymentBDT,
          thisMonthRevenue,
          grossPaidBookedBDT:totalRevenueBDT,
          grossUnpaidOrPartialBookedBDT:pendingPaymentBDT,
          currentMonthPaidBookedBDT:thisMonthRevenue,
          sixMonthPaidBookedBDT,
          totalBuyers:buyerOrderCount.size,
        },
        supplier: {
          companyName: supplierProfile.companyName,
          verificationStatus: supplierProfile.verificationStatus,
          ratingAvg: supplierProfile?.ratingAvg || 0,
          // Task 62: the canonical room id for the seller's live room (used by
          // the dashboard's restock-demand live tick).
          supplierId: supplierProfile.id,
        },
        recentSubOrders: allSubOrders.slice(0, 8).map((so) => ({
          id: so.id,
          orderNumber: so.order?.orderNumber || so.id,
          date: so.createdAt.toISOString(),
          status: so.status,
          totalAmount: so.subtotal + (so.shippingCost || 0),
          itemCount: so.items.length,
          primaryItemName: so.items[0]?.product.name || 'Products',
        })),
        topProducts:productPerf.map(p=>({id:p.id,name:p.name,basePrice:p.basePrice,stockQuantity:p.stockQuantity,soldCount:p.unitsSold,category:p.category,quantitySummary:p.quantitySummary,lineCount:p.lineCount,grossPaidLineValueBDT:p.grossPaidLineValueBDT})),
        productPerformance:productPerf.map(p=>({...p,sales:p.unitsSold})),
        inventoryAlerts:alertRows.slice(0,10).map(p=>({id:p.id,name:p.name,currentStock:p.stockQuantity,threshold:effectiveInventoryAlertThreshold(p.stockAlertThreshold),severity:p.stockQuantity<=0?'critical':'warning',unit:p.unit,bundleSize:p.bundleSize})),
        metricNotes:['Currently paid non-cancelled/non-returned booked shipment goods plus recorded quoted shipping, before later refunds; not recognized revenue, net earnings or available cash. Unpaid/partial booked value is not the outstanding cash balance.','Month groups use recorded shipment placement UTC calendar dates.',supplierCommercialLineScope,'Buyer counts use distinct recorded parent orders, including all fulfillment states. Region share uses orders with a recorded city.'],
        monthlyRevenue,
        pendingVerifications,
        customerInsights: {
          newBuyers:singleOrderBuyers, // legacy name: one recorded order, not recent registrations
          singleOrderBuyers,
          repeatBuyers,
          topRegions,
          distinctBookedOrders:distinctOrders.size,
          addressedOrderCount,
        },
        storeStats: {
          messages: messageCount,
          quotes: quoteCount,
        },
      },
    })
  } catch (error) {
    console.error('Supplier dashboard GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}