import { platformFinanceTotals } from '@/lib/platform-finance-totals'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireUserType } from '@/lib/auth'
import {utcDay,utcDayStart,utcMonthStart,utcOffsetDays,monthKey} from '@/lib/commercial-report-window'

/**
 * GET /api/admin/dashboard
 * Real aggregated platform statistics for the admin dashboard.
 * Auth: admin only.
 */
export async function GET(request: NextRequest) {
  const auth = await requireUserType(request, ['admin'])
  if (!auth.authenticated) {
    return NextResponse.json({ error: auth.error || 'Admin access required' }, { status: 403 })
  }

  try {
    const now = new Date()
    const sixMonthsAgo=utcMonthStart(now,-5), nextMonth=utcMonthStart(now,1)
    const today=utcDayStart(now),sevenDaysAgo=utcOffsetDays(today,-6),tomorrow=utcOffsetDays(today,1)

    // Run all independent queries in parallel
    const [
      totalUsers,
      totalSuppliers,
      totalOrders,
      totalProducts,
      unverifiedSuppliers,
      pendingProducts,
      bookedOrdersAgg,
      financeTotals,
      recentUsers,
      recentOrders,
      // Growth data — last 6 months, grouped
      usersByMonth,
      ordersByMonth,
      revenueByMonth,
      // Last 7 days for charts
      last7DaysUsers,
      last7DaysOrders,
      last7DaysRevenue,
      // Category breakdown
      categoriesWithCounts,
      // Top regions (buyer addresses grouped by city)
      topRegionsRaw,
      buyerAddressCount,
    ] = await Promise.all([
      db.users.count(),
      db.supplierProfiles.count({where:{verificationStatus:'approved',user:{accountStatus:'active'}}}),
      db.orders.count(),
      db.products.count(),
      db.supplierProfiles.count({ where: { verificationStatus: 'pending' } }),
      db.products.count({ where: { isApproved: false } }),
      db.orders.aggregate({ _sum: { totalAmount: true } }),
      platformFinanceTotals(),
      db.users.findMany({
        take: 8,
        orderBy: { createdAt: 'desc' },
        select: { id: true, email: true, phone: true, userType: true, createdAt: true },
      }),
      db.orders.findMany({
        take: 8,
        orderBy: { placedAt: 'desc' },
        select: { id: true, orderNumber: true, totalAmount: true, paymentStatus: true, placedAt: true },
      }),
      // users by month (last 6)
      db.users.groupBy({
        by: ['createdAt'],
        where: { createdAt: { gte: sixMonthsAgo,lt:nextMonth } },
        _count: { _all: true },
      }),
      db.orders.groupBy({
        by: ['placedAt'],
        where: { placedAt: { gte: sixMonthsAgo,lt:nextMonth } },
        _count: { _all: true },
      }),
      db.payments.groupBy({
        by: ['paidAt'],
        where: {status:'success',paidAt: { gte: sixMonthsAgo,lt:nextMonth } },
        _sum: { amount: true },
      }),
      // 7-day charts
      db.users.findMany({
        where: { createdAt: { gte: sevenDaysAgo,lt:tomorrow } },
        select: { createdAt: true },
      }),
      db.orders.findMany({
        where: { placedAt: { gte: sevenDaysAgo,lt:tomorrow } },
        select: { placedAt: true },
      }),
      db.payments.findMany({
        where: {status:'success',paidAt:{gte:sevenDaysAgo,lt:tomorrow}},
        select: {paidAt:true,amount:true},
      }),
      // Category counts
      db.categories.findMany({
        where: { isActive: true },
        select: {
          id: true,
          name: true,
          _count: { select: { products: true } },
        },
        orderBy: { name: 'asc' },
      }),
      // Top regions — group buyer addresses by city
      db.addresses.groupBy({
        by: ['city'],
        where:{user:{userType:'buyer'}},
        _count: { _all: true },
        orderBy:[{_count:{id:'desc'}},{city:'asc'}],
        take: 8,
      }),
      db.addresses.count({where:{user:{userType:'buyer'}}}),
    ])

    // Calendar intervals and chart labels share explicit UTC boundaries.
    // Successful payment dates remain the actual paidAt, never order dates.
    const months=Array.from({length:6},(_,i)=>utcMonthStart(now,i-5))
    const monthLabels=months.map(d=>d.toLocaleString('en-US',{month:'short',timeZone:'UTC'}))
    const monthIndices=new Map(months.map((d,i)=>[monthKey(d),i]))
    const usersByMonthTally=new Array(6).fill(0),ordersByMonthTally=new Array(6).fill(0),revenueByMonthTally=new Array(6).fill(0)
    for(const u of usersByMonth){const idx=monthIndices.get(monthKey(u.createdAt));if(idx!==undefined)usersByMonthTally[idx]+=u._count._all}
    for(const o of ordersByMonth){const idx=monthIndices.get(monthKey(o.placedAt));if(idx!==undefined)ordersByMonthTally[idx]+=o._count._all}
    for(const r of revenueByMonth){if(r.paidAt){const idx=monthIndices.get(monthKey(r.paidAt));if(idx!==undefined)revenueByMonthTally[idx]+=r._sum.amount??0}}
    const days=Array.from({length:7},(_,i)=>utcOffsetDays(sevenDaysAgo,i))
    const dayLabels=days.map(d=>d.toLocaleString('en-US',{weekday:'short',timeZone:'UTC'}))
    const dayIndices=new Map(days.map((d,i)=>[utcDay(d),i]))
    const reg7=new Array(7).fill(0),ord7=new Array(7).fill(0),rev7=new Array(7).fill(0)
    for(const u of last7DaysUsers){const idx=dayIndices.get(utcDay(u.createdAt));if(idx!==undefined)reg7[idx]++}
    for(const o of last7DaysOrders){const idx=dayIndices.get(utcDay(o.placedAt));if(idx!==undefined)ord7[idx]++}
    for(const p of last7DaysRevenue){if(p.paidAt){const idx=dayIndices.get(utcDay(p.paidAt));if(idx!==undefined)rev7[idx]+=p.amount}}

    // Recent activity feed (combine users + orders)
    const recentActivity = [
      ...recentUsers.slice(0, 4).map((u) => ({
        type: 'registration',
        text: `New ${u.userType} registered: ${u.email || u.phone || u.id}`,
        time: u.createdAt.toISOString(),
      })),
      ...recentOrders.slice(0, 4).map((o) => ({
        type: 'order',
        text: `Order ${o.orderNumber} placed — ৳${o.totalAmount.toLocaleString()}`,
        time: o.placedAt.toISOString(),
      })),
    ]
      .sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime())
      .slice(0, 10)

    // Category breakdown
    const categoryBreakdown = categoriesWithCounts
      .filter((c) => c._count.products > 0)
      .slice(0, 6)
      .map((c) => ({
        category: c.name,
        products: c._count.products,
      }))

    // Count actual buyer address records, not users or supplier warehouse
    // addresses. Percentages use the full archive, not just the visible top 8.
    const topRegions=topRegionsRaw.map(r=>({region:r.city,users:r._count._all,addressCount:r._count._all,percentage:buyerAddressCount?Math.round(r._count._all/buyerAddressCount*100):0}))

    return NextResponse.json({
      success: true,
      data: {
        platformOverview: {
          totalUsers,
          activeSuppliers: totalSuppliers,
          totalOrders,
          totalRevenueBDT:null, // Legacy alias: platform revenue is not recorded.
          ...financeTotals,
          bookedOrderValueBDT:bookedOrdersAgg._sum.totalAmount||0,
          avgOrderValue: totalOrders > 0 ? (bookedOrdersAgg._sum.totalAmount || 0) / totalOrders : 0,
          totalProducts,
          pendingApprovalsCount: unverifiedSuppliers + pendingProducts,
          systemStatus: 'Not monitored',
        },
        pendingApprovals: {
          supplierVerification: unverifiedSuppliers,
          productApproval: pendingProducts,
          total: unverifiedSuppliers + pendingProducts,
        },
        recentActivity,
        recentUsers: recentUsers.map((u) => ({
          id: u.id,
          label: u.email || u.phone || u.id,
          userType: u.userType,
          createdAt: u.createdAt.toISOString(),
        })),
        recentOrders: recentOrders.map((o) => ({
          id: o.id,
          orderNumber: o.orderNumber,
          totalAmount: o.totalAmount,
          status: o.paymentStatus,
          placedAt: o.placedAt.toISOString(),
        })),
        growthData: monthLabels.map((month, i) => ({
          month,monthKey:monthKey(months[i]),
          registrations: usersByMonthTally[i],
          orders: ordersByMonthTally[i],
          revenue:null,verifiedReceipts:Math.round(revenueByMonthTally[i]*100)/100,
        })),
        registrationsChart: dayLabels.map((day, i) => ({ day,date:utcDay(days[i]), value: reg7[i] })),
        orderVolumeChart: dayLabels.map((day, i) => ({ day,date:utcDay(days[i]), value: ord7[i] })),
        revenueChart:[], // Platform revenue time series is not available.
        verifiedReceiptChart:dayLabels.map((day,i)=>({day,date:utcDay(days[i]),value:Math.round(rev7[i]*100)/100})),
        financeNotes:['Order consideration is not platform revenue or cash available.','Dated receipt charts include successful payment records with actual paidAt timestamps. Historical undated receipts are not assigned a fictitious date.','Net recorded order consideration deducts recorded external buyer refunds; it is not platform profit.'],
        categoryBreakdown,
        topRegions,buyerAddressCount,reportTimezone:'UTC',
      },
    })
  } catch (error) {
    console.error('Admin dashboard GET error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}