'use client'

import { useWebLocale } from '@/lib/web-locale'
import {overallOrderStatus} from '@/lib/order-overall-status'
import React, { useState, useEffect, useMemo, useCallback } from 'react'
import { Button } from '@/components/ui/button'
import { PageLoader } from '@/components/ui/page-loader'
import { Input } from '@/components/ui/input'
import { useNavigationStore } from '@/store/navigation-store'
import { useCurrencyStore } from '@/store/currency-store'
import {
  Menu, Search, QrCode, FileText, Truck, RotateCcw,
  MessageSquare, Package, AlertCircle
} from 'lucide-react'

/**
 * REAL orders list — no demo rows, no fake PO numbers/carriers/dates.
 * Data comes exclusively from GET /api/orders/my-orders (server-side buyer scope).
 * - Loading  → skeleton placeholders (never fake rows).
 * - Empty    → honest "No orders yet" state with CTA.
 * - Error    → the real backend error text with a retry action.
 */

interface OrderCardItem {
  id: string
  poNumber: string
  date: string
  subOrderCount: number
  totalAmount: number
  status: 'processing' | 'shipped' | 'delivered' | 'cancelled' | 'partial' | 'returned'
  paymentStatus?: string
  supplierName: string
}

interface ApiSubOrder {
  status?: string
  supplier?: { company_name?: string }
}

interface ApiOrder {
  id?: string
  order_number?: string
  total_amount?: number
  payment_status?: string
  placed_at?: string
  updated_at?: string
  sub_orders?: ApiSubOrder[]
}

/** Mirror of the backend's overall-status logic (my-orders route). */
function deriveStatus(subOrders: ApiSubOrder[]): OrderCardItem['status'] {
 const status=overallOrderStatus(subOrders.map(s=>s.status||'pending'))
 return status==='pending'||status==='confirmed'||status==='packed'?'processing':status
}
export function OrdersPage() {
  const {t,language}=useWebLocale()
  const { navigate } = useNavigationStore()
  const { formatPrice } = useCurrencyStore()

  const [searchQuery, setSearchQuery] = useState('')
  const [activeTab, setActiveTab] = useState<'all' | OrderCardItem['status']>('all')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [needsAuth, setNeedsAuth] = useState(false)
  const [orders, setOrders] = useState<OrderCardItem[]>([])

  const loadOrders = useCallback(async () => {
    setLoading(true)
    setError('')
    setNeedsAuth(false)
    try {
      const res = await fetch('/api/orders/my-orders', { credentials: 'include' })
      const json = await res.json().catch(() => null)

      if (res.status === 401) {
        setNeedsAuth(true)
        setError(json?.error || 'Please sign in as a buyer to view your orders.')
        setOrders([])
        return
      }
      if (!res.ok || !json?.success) {
        setError(json?.error || `Could not load orders (HTTP ${res.status})`)
        setOrders([])
        return
      }

      const data: ApiOrder[] = Array.isArray(json.data) ? json.data : []
      setOrders(
        data.map((o) => {
          const subOrders = Array.isArray(o.sub_orders) ? o.sub_orders : []
          const supplierNames = Array.from(
            new Set(
              subOrders
                .map((so) => so.supplier?.company_name)
                .filter((n): n is string => typeof n === 'string' && n.length > 0)
            )
          )
          return {
            id: o.id || o.order_number || '--',
            poNumber: o.order_number ? `PO #${o.order_number}` : o.id || '--',
            date: new Date(o.placed_at || o.updated_at || Date.now()).toLocaleDateString(
              'en-US', { month: 'short', day: 'numeric', year: 'numeric' }
            ),
            subOrderCount: subOrders.length,
            totalAmount: typeof o.total_amount === 'number' ? o.total_amount : 0,
            status: deriveStatus(subOrders),
            paymentStatus: o.payment_status,
            supplierName: supplierNames.length > 0 ? supplierNames.join(', ') : '--',
          }
        })
      )
    } catch {
      setError('Network error while loading your orders. Check your connection and retry.')
      setOrders([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadOrders()
  }, [loadOrders])

  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      const matchTab = activeTab === 'all' || o.status === activeTab
      const matchQuery =
        !searchQuery.trim() ||
        o.poNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
        o.supplierName.toLowerCase().includes(searchQuery.toLowerCase())
      return matchTab && matchQuery
    })
  }, [orders, activeTab, searchQuery])

  const showEmptyState = !loading && !error && orders.length === 0
  const showNoMatches = !loading && !error && orders.length > 0 && filteredOrders.length === 0

  const emptyState = (
    <div className="flex flex-col items-center justify-center text-center py-14 px-6">
      <div className="w-16 h-16 rounded-full bg-slate-100 dark:bg-card flex items-center justify-center mb-4">
        <Package className="h-8 w-8 text-slate-400 dark:text-neutral-500 dark:text-neutral-400" />
      </div>
      <h2 className="text-base font-black text-slate-900 dark:text-neutral-100">{t("No orders yet")}</h2>
      <p className="text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500 mt-1.5 max-w-xs leading-relaxed">
        {t("You haven't placed any wholesale orders yet. Once you order, your purchases and tracking will appear here.")}
      </p>
      <Button
        onClick={() => navigate('home')}
        className="mt-5 bg-primary hover:bg-primary/90 text-white font-bold text-xs h-11 px-6 rounded-2xl shadow-xs"
      >
        {t("Browse Products")}
      </Button>
    </div>
  )

  const errorState = (
    <div className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 rounded-2xl p-4 flex items-start gap-3" role="alert">
      <AlertCircle className="h-4 w-4 text-red-500 mt-0.5 shrink-0" />
      <div className="flex-1 min-w-0">
        <p className="text-xs font-bold text-red-700 dark:text-red-300">{error}</p>
        <div className="mt-2.5 flex items-center gap-2">
          <Button
            onClick={loadOrders}
            className="min-h-11 px-4 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-xl"
          >
            {t("Retry")}
          </Button>
          {needsAuth && (
            <Button
              onClick={() => navigate('login')}
              variant="outline"
              className="min-h-11 px-4 bg-white dark:bg-gray-900 hover:bg-slate-50 dark:bg-background dark:hover:bg-card text-slate-700 dark:text-neutral-300 border-slate-200 dark:border-neutral-800 text-xs font-bold rounded-xl"
            >
              {t("Sign In")}
            </Button>
          )}
        </div>
      </div>
    </div>
  )

  return (
    <div className="min-h-screen bg-background pb-24 md:pb-10 text-slate-900 dark:text-neutral-100">
      {/* Top Header */}
      <header className="sticky top-0 z-30 bg-white dark:bg-gray-900 border-b border-slate-100 dark:border-neutral-800 px-4 py-3 shadow-xs md:hidden">
        <div className="flex items-center justify-between">
          <button onClick={() => navigate("home")} className="min-h-11 min-w-11 flex items-center justify-center focus-visible:outline-2 focus-visible:outline-primary text-slate-700 dark:text-neutral-300 hover:text-slate-900 dark:text-neutral-100" title="Menu" aria-label="Menu">
            <Menu className="h-6 w-6" />
          </button>
          <span className="text-xl font-black tracking-tight text-primary">Zylod</span>
          <button onClick={() => navigate("search-home")} className="min-h-11 min-w-11 flex items-center justify-center focus-visible:outline-2 focus-visible:outline-primary text-slate-700 dark:text-neutral-300 hover:text-slate-900 dark:text-neutral-100" title={t("Search")} aria-label={t("Search")}>
            <Search className="h-6 w-6" />
          </button>
        </div>
      </header>

      <main className="px-4 py-4 md:px-6 md:py-6 space-y-4 md:space-y-5 max-w-lg mx-auto lg:max-w-5xl">
        {/* Title */}
        <div>
          <h1 className="text-lg md:text-2xl font-black text-slate-900 dark:text-neutral-100 tracking-tight">{t("My Orders")}</h1>
          <p className="text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500 mt-0.5">
            {t("Manage and track your wholesale purchases.")}
          </p>
        </div>

        {error && errorState}

        {/* Search PO / Supplier Bar */}
        <div className="relative">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 dark:text-neutral-500 dark:text-neutral-400" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label={t('Search PO# or Supplier...')} placeholder={t("Search PO# or Supplier...")}
            className="h-11 pl-10 pr-10 rounded-2xl bg-white dark:bg-gray-900 border-slate-200 dark:border-neutral-800 text-xs font-semibold text-slate-800 dark:text-neutral-200 placeholder:text-slate-400 dark:text-neutral-500"
          />
          <QrCode className="absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 dark:text-neutral-500 dark:text-neutral-400" />
        </div>

        {/* Filter Pills */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
          {[
            { key: 'all', label: 'All Orders' },
            { key: 'processing', label: 'Processing' },
            { key: 'shipped', label: 'Shipped' },
            { key: 'delivered', label: 'Delivered' },
            { key: 'partial', label: 'Partial' },
            { key: 'cancelled', label: 'Cancelled' },
            { key: 'returned', label: 'Returned' },
          ].map((tab) => (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key as any)}
              aria-pressed={activeTab===tab.key}
              className={`min-h-11 focus-visible:outline-2 focus-visible:outline-primary px-4 py-2 rounded-full text-xs font-bold whitespace-nowrap transition-colors ${
                activeTab === tab.key
                  ? 'bg-primary text-white shadow-xs'
                  : 'bg-slate-200/80 text-slate-700 dark:text-neutral-300 hover:bg-slate-300/80'
              }`}
            >
              {t(tab.label)}
            </button>
          ))}
        </div>

        {/* Loading (mobile) */}
        {loading && <PageLoader className="md:hidden" />}

        {/* Orders List (mobile cards) */}
        {!loading && !error && (
          <div className="space-y-3.5 md:hidden">
            {showEmptyState && (
              <div className="bg-white dark:bg-gray-900 rounded-3xl border border-slate-200 dark:border-neutral-800 shadow-2xs">
                {emptyState}
              </div>
            )}
            {showNoMatches && (
              <div className="bg-white dark:bg-gray-900 rounded-3xl border border-slate-200 dark:border-neutral-800 shadow-2xs p-6 text-center text-xs text-slate-400 dark:text-neutral-500 dark:text-neutral-400">
                {t("No orders match your search or filter.")}
              </div>
            )}
            {filteredOrders.map((order) => {
              const isShipped = order.status === 'shipped'
              const isProcessing = order.status === 'processing'
              const isDelivered = order.status === 'delivered'

              return (
                <div
                  key={order.id}
                  className="bg-white dark:bg-gray-900 rounded-3xl p-5 border border-slate-200 dark:border-neutral-800 shadow-2xs space-y-3"
                >
                  {/* Header Row */}
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <span className="text-xs font-black text-slate-900 dark:text-neutral-100 block">
                        {order.poNumber}
                      </span>
                      <span className="text-[11px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400 mt-0.5 block">
                        {order.date} • {order.subOrderCount} {t(order.subOrderCount===1?'shipment':'shipments')}
                      </span>
                    </div>

                    <div className="text-right">
                      <div className="flex flex-wrap items-center gap-1.5 justify-end">
                        <span className="bg-slate-100 dark:bg-card text-slate-600 dark:text-neutral-400 dark:text-neutral-500 text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md">
                          {t(order.status)}
                        </span>
                        <span className="text-sm font-black text-primary">
                          {formatPrice(order.totalAmount)}
                        </span>
                      </div>
                      {order.paymentStatus && order.paymentStatus !== 'paid' && (
                        <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400 uppercase mt-0.5 block">
                          {t(order.paymentStatus||'')}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Supplier Summary Row */}
                  <div className="flex gap-3 items-center pt-1">
                    <div className="w-14 h-14 rounded-2xl bg-gray-100 dark:bg-gray-900 dark:bg-gray-800 border border-slate-200 dark:border-neutral-800 overflow-hidden shrink-0 flex items-center justify-center">
                      <Package className="h-6 w-6 text-gray-400 dark:text-gray-500 dark:text-gray-400" />
                    </div>

                    <div className="flex-1 min-w-0">
                      <h3 className="text-xs font-bold text-slate-900 dark:text-neutral-100 line-clamp-1 leading-snug">
                        {order.supplierName}
                      </h3>
                      <p className="text-[11px] text-slate-400 dark:text-neutral-500 dark:text-neutral-400 mt-0.5">
                        {t(order.subOrderCount>1?'Suppliers':'Supplier')} {t('on this order')}
                      </p>
                    </div>
                  </div>

                  {/* Every recorded order has a usable detail route, irrespective of combined shipment status. */}
                  <div className="pt-2 border-t border-border flex flex-wrap items-center gap-2">
                    <Button variant="outline" className="min-h-11 flex-1" onClick={()=>navigate('order-detail',{orderId:order.id})}>{t('View Details')}</Button>
                    <Button variant="outline" className="min-h-11 flex-1" onClick={()=>navigate('order-invoice',{orderId:order.id})}>{t('Invoice')}</Button>
                    <Button variant="outline" className="min-h-11 flex-1" onClick={()=>navigate('reorder',{orderId:order.id})}>{t('Repeat items')}</Button>
                    {isShipped&&<Button className="min-h-11 flex-1" onClick={()=>navigate('track-order',{orderId:order.id})}><Truck className="h-4 w-4 mr-1"/>{t('Track Order')}</Button>}
                  </div>

                </div>
              )
            })}
          </div>
        )}

        {/* Orders Table (desktop) */}
        <div className="hidden md:block bg-white dark:bg-gray-900 rounded-2xl border border-slate-200 dark:border-neutral-800 overflow-x-auto focus-visible:outline-2 focus-visible:outline-primary" role="region" aria-label={t("Scrollable orders table")} tabIndex={0}>
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="bg-red-50/50 text-left">
                <th className="px-4 py-3 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-neutral-400 dark:text-neutral-500">{t("PO Number")}</th>
                <th className="px-4 py-3 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-neutral-400 dark:text-neutral-500">{t("Date")}</th>
                <th className="px-4 py-3 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-neutral-400 dark:text-neutral-500">{t("Supplier")}</th>
                <th className="px-4 py-3 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-neutral-400 dark:text-neutral-500">{t("Status")}</th>
                <th className="px-4 py-3 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-neutral-400 dark:text-neutral-500 text-right">{t("Total")}</th>
                <th className="px-4 py-3 text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-neutral-400 dark:text-neutral-500 text-right">{t("Actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-neutral-800">
              {loading && (
                <tr>
                  <td colSpan={6} className="p-0">
                    <PageLoader className="min-h-0 py-10" />
                  </td>
                </tr>
              )}

              {!loading && showEmptyState && (
                <tr>
                  <td colSpan={6} className="p-0">
                    {emptyState}
                  </td>
                </tr>
              )}

              {!loading && showNoMatches && (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-xs text-slate-400 dark:text-neutral-500 dark:text-neutral-400">
                    {t("No orders match your search or filter.")}
                  </td>
                </tr>
              )}

              {!loading &&
                filteredOrders.map((order) => {
                  const isShipped = order.status === 'shipped'
                  const isProcessing = order.status === 'processing'
                  const isDelivered = order.status === 'delivered'

                  return (
                    <tr key={order.id} className="hover:bg-red-50/30">
                      <td className="px-4 py-3 font-black text-slate-900 dark:text-neutral-100 whitespace-nowrap">{order.poNumber}</td>
                      <td className="px-4 py-3 text-xs text-slate-500 dark:text-neutral-400 dark:text-neutral-500 whitespace-nowrap">
                        {order.date} • {order.subOrderCount} {t(order.subOrderCount===1?'shipment':'shipments')}
                      </td>
                      <td className="px-4 py-3 min-w-0">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-xl bg-gray-100 dark:bg-gray-900 dark:bg-gray-800 border border-slate-200 dark:border-neutral-800 overflow-hidden shrink-0 flex items-center justify-center">
                            <Package className="h-5 w-5 text-gray-400 dark:text-gray-500 dark:text-gray-400" />
                          </div>
                          <p className="text-xs font-bold text-slate-900 dark:text-neutral-100 line-clamp-1 leading-snug max-w-[220px]">
                            {order.supplierName}
                          </p>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span className="bg-slate-100 dark:bg-card text-slate-600 dark:text-neutral-400 dark:text-neutral-500 text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md">
                          {t(order.status)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-black text-primary whitespace-nowrap">{formatPrice(order.totalAmount)}</td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="flex flex-wrap items-center justify-end gap-2">
                            <Button variant="outline" className="min-h-11 px-3" onClick={()=>navigate('order-detail',{orderId:order.id})}>{t('View Details')}</Button>
                            <Button variant="outline" className="min-h-11 px-3" onClick={()=>navigate('order-invoice',{orderId:order.id})}>{t('Invoice')}</Button>
                            <Button variant="outline" className="min-h-11 px-3" onClick={()=>navigate('reorder',{orderId:order.id})}>{t('Repeat items')}</Button>
                            {isShipped&&<Button className="min-h-11 px-3" onClick={()=>navigate('track-order',{orderId:order.id})}>{t('Track Order')}</Button>}
                          </div>
                      </td>
                    </tr>
                  )
                })}
            </tbody>
          </table>
        </div>
      </main>
    </div>
  )
}

export default OrdersPage
