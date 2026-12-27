'use client'

import React, { useState, useEffect, useCallback } from 'react'
import { motion } from 'framer-motion'
import { useNavigationStore } from '@/store/navigation-store'
import { useAuthStore } from '@/store/auth-store'
import { AccountGate } from '@/components/shared/account-gate'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import {
  ArrowLeft, Truck, Package, Clock, CheckCircle2,
  MapPin, Copy, ExternalLink, RefreshCw, AlertCircle,
  ChevronRight, Check
} from 'lucide-react'

interface DeliveryUpdate {
  id: string
  type: string
  title: string
  message: string
  timestamp: string
  isRead: boolean
  relatedId?: string | null
  order?: {
    orderId: string
    subOrderId?: string
    orderNumber: string | null
    status: string | null
    trackingNumber: string | null
    carrier: string | null
    shippingMethodName?: string | null
    estimatedDelivery: string | null
  } | null
}

export function DeliveryUpdatesPage() {
  const { navigate, goBack } = useNavigationStore()
  const { token, isAuthenticated } = useAuthStore()

  const [activeFilter, setActiveFilter] = useState<'all' | 'in_transit' | 'delivered'>('all')
  const [updates, setUpdates] = useState<DeliveryUpdate[]>([])
  const [loading, setLoading] = useState(true)
  const [sessionExpired, setSessionExpired] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [copiedId, setCopiedId] = useState<string | null>(null)

  // Deep links can mount before the boot session probe settles — keep loading briefly.
  useEffect(() => {
    if (isAuthenticated) return
    const t = setTimeout(() => setLoading(false), 1500)
    return () => clearTimeout(t)
  }, [isAuthenticated])

  const fetchDeliveries = useCallback(async () => {
    if (!isAuthenticated) return
    try {
      setLoading(true)
      const res = await fetch('/api/notifications/delivery-updates?limit=30', {
        credentials: 'include', headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      const data = await res.json().catch(() => null)
      if (res.status === 401 || res.status === 403) {
        setSessionExpired(true)
        return
      }
      if (!res.ok || !data?.success) {
        setLoadError(data?.error || `Could not load delivery updates (HTTP ${res.status}).`)
        return
      }
      setSessionExpired(false)
      setLoadError('')
      setUpdates(data.data || [])
    } catch (err) {
      console.error('Failed to load delivery updates:', err)
      setLoadError('Network error while loading delivery updates. Check your connection and retry.')
    } finally {
      setLoading(false)
    }
  }, [token, isAuthenticated])

  useEffect(() => {
    fetchDeliveries()
  }, [fetchDeliveries])

  const filteredUpdates = updates.filter(u => {
    if (activeFilter === 'all') return true
    const st = u.order?.status?.toLowerCase() || ''
    if (activeFilter === 'delivered') return st === 'delivered'
    if (activeFilter === 'in_transit') return st === 'shipped' || st === 'out_for_delivery'
    return true
  })

  const copyTracking = (tracking: string, id: string) => {
    navigator.clipboard.writeText(tracking)
    setCopiedId(id)
    setTimeout(() => setCopiedId(null), 2000)
  }

  const getStepProgress = (status: string | null | undefined) => {
    const s = status?.toLowerCase()
    if (s === 'delivered') return 4
    if (s === 'out_for_delivery') return 3
    if (s === 'shipped') return 2
    if (s === 'packed' || s === 'confirmed') return 1
    return 0
  }

  if (sessionExpired) {
    return (
      <AccountGate
        title="Session expired"
        message="Your session has expired. Sign in again to see your real delivery updates."
      />
    )
  }
  if (!loading && !isAuthenticated) {
    return (
      <AccountGate
        title="Sign in to view delivery updates"
        message="Delivery Updates displays recorded order milestones and tracking references when available. Sign in to continue."
      />
    )
  }
  return (
    <div className="flex flex-col min-h-screen bg-background">
      {/* Header */}
      <div className="sticky top-0 z-20 bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-800 px-4 py-3.5 flex items-center justify-between shadow-sm">
        <div className="flex items-center gap-3">
          <button onClick={goBack} className="p-1.5 rounded-full hover:bg-gray-100 dark:bg-gray-900 dark:hover:bg-gray-800 transition md:hidden">
            <ArrowLeft className="w-5 h-5 text-gray-700 dark:text-gray-300" />
          </button>
          <div className="flex items-center gap-2">
            <Truck className="w-5 h-5 text-emerald-600" />
            <h1 className="font-bold text-gray-900 dark:text-gray-100 text-base">Delivery Updates</h1>
          </div>
        </div>

        <button
          onClick={() => navigate('orders')}
          className="text-xs font-bold text-emerald-600 hover:underline"
        >
          My orders →
        </button>
      </div>

      {/* Filter Tabs */}
      <div className="bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-800 px-4 py-2 flex items-center gap-2">
        {[
          { key: 'all', label: 'All updates' },
          { key: 'in_transit', label: 'In Transit' },
          { key: 'delivered', label: 'Delivered' },
        ].map(tab => (
          <button
            key={tab.key}
            onClick={() => setActiveFilter(tab.key as any)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition ${
              activeFilter === tab.key
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'bg-gray-100 dark:bg-gray-900 text-gray-600 dark:text-gray-400 hover:bg-gray-200'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="flex-1 px-4 py-4 md:px-6 md:py-6 max-w-3xl mx-auto w-full space-y-4 pb-24 md:pb-8 lg:max-w-5xl">
        {!loading && loadError && (
          <div className="flex items-start gap-2 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 rounded-xl p-3 text-xs text-red-700 dark:text-red-300">
            <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
            <span>{loadError}</span>
          </div>
        )}
        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map(i => (
              <div key={i} className="bg-white dark:bg-gray-900 rounded-2xl p-4 border border-gray-100 dark:border-gray-800 animate-pulse space-y-3">
                <Skeleton className="h-4 w-1/3 rounded" />
                <Skeleton className="h-8 w-full rounded-xl" />
                <Skeleton className="h-3 w-3/4 rounded" />
              </div>
            ))}
          </div>
        ) : loadError ? null : filteredUpdates.length === 0 ? (
          <div className="text-center py-16 space-y-3">
            <div className="w-16 h-16 bg-emerald-50 text-emerald-600 rounded-3xl flex items-center justify-center mx-auto shadow-inner">
              <Truck className="w-8 h-8" />
            </div>
            <h3 className="text-sm font-bold text-gray-900 dark:text-gray-100">No recorded updates match this filter</h3>
            <p className="text-xs text-gray-500 dark:text-gray-400 dark:text-gray-500 max-w-xs mx-auto">
              Recorded shipment milestones and tracking references will appear here when available. Automatic carrier GPS tracking and arrival estimates are not guaranteed.
            </p>
            <div className="pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate('orders')}
                className="text-xs font-bold"
              >
                Track Orders
              </Button>
            </div>
          </div>
        ) : (
          <>
          <div className="md:hidden space-y-4">
          {filteredUpdates.map((item, idx) => {
            const step = getStepProgress(item.order?.status)
            return (
              <motion.div
                key={item.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.04 }}
                className="bg-white dark:bg-gray-900 rounded-2xl p-5 border border-gray-100 dark:border-gray-800 shadow-sm space-y-4 hover:border-emerald-200 transition"
              >
                {/* Top Info */}
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span className="text-xs font-bold text-gray-900 dark:text-gray-100 block">
                      {item.order?.orderNumber || item.title}
                    </span>
                    {item.order?.shippingMethodName && (
                      <span className="text-[11px] text-emerald-700 font-semibold bg-emerald-50 px-2 py-0.5 rounded-md inline-block mt-1">
                        Recorded method: {item.order.shippingMethodName}
                      </span>
                    )}
                  </div>

                  <span className="text-[10px] text-gray-400 dark:text-gray-500 dark:text-gray-400">
                    {new Date(item.timestamp).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
                  </span>
                </div>

                {/* Delivery Pipeline Visualization */}
                <div className="space-y-1.5 pt-1">
                  <div className="grid grid-cols-4 gap-1.5 text-center">
                    {['Confirmed', 'Dispatched', 'In Transit', 'Delivered'].map((stLabel, sIdx) => {
                      const isComplete = step >= sIdx + 1
                      return (
                        <div key={stLabel} className="space-y-1">
                          <div className={`h-1.5 rounded-full transition ${isComplete ? 'bg-emerald-500' : 'bg-gray-100 dark:bg-gray-900'}`} />
                          <span className={`text-[9px] block ${isComplete ? 'font-bold text-emerald-700' : 'text-gray-400 dark:text-gray-500'}`}>
                            {stLabel}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                </div>

                {/* Tracking & Message */}
                <p className="text-xs text-gray-600 dark:text-gray-400 dark:text-gray-500 leading-relaxed">
                  {item.message}
                </p>

                {/* Waybill / Tracking Action */}
                {item.order?.trackingNumber && (
                  <div className="bg-slate-50 dark:bg-background rounded-xl p-2.5 flex items-center justify-between text-xs border border-gray-100 dark:border-gray-800">
                    <span className="text-gray-500 dark:text-gray-400 dark:text-gray-500">
                      Consignment: <strong className="text-gray-800 dark:text-gray-200">{item.order.trackingNumber}</strong>
                    </span>
                    <button
                      onClick={() => copyTracking(item.order!.trackingNumber!, item.id)}
                      className="flex items-center gap-1 text-emerald-600 hover:text-emerald-700 font-bold text-[11px]"
                    >
                      {copiedId === item.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-green-600" /> Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" /> Copy ID
                        </>
                      )}
                    </button>
                  </div>
                )}

                {/* Bottom Actions */}
                <div className="flex items-center justify-between pt-2 border-t border-gray-50 text-xs">
                  {item.order?.estimatedDelivery && (
                    <span className="text-[11px] text-gray-400 dark:text-gray-500 dark:text-gray-400">
                      Recorded estimate: <strong>{new Date(item.order.estimatedDelivery).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</strong>
                    </span>
                  )}

                  {item.order?.orderId && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => navigate('order-detail', { orderId: item.order!.orderId })}
                      className="h-7 text-xs font-bold text-emerald-600 border-emerald-200 hover:bg-emerald-50 ml-auto"
                    >
                      Consignment Details →
                    </Button>
                  )}
                </div>
              </motion.div>
            )
          })}
          </div>

          {/* Desktop table */}
          <div className="hidden md:block bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 rounded-xl overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-red-50/50 text-left">
                  <th className="p-3 text-xs font-semibold text-gray-700 dark:text-gray-300">Order</th>
                  <th className="p-3 text-xs font-semibold text-gray-700 dark:text-gray-300">Latest Update</th>
                  <th className="p-3 text-xs font-semibold text-gray-700 dark:text-gray-300">Status</th>
                  <th className="p-3 text-xs font-semibold text-gray-700 dark:text-gray-300">Consignment</th>
                  <th className="p-3 text-xs font-semibold text-gray-700 dark:text-gray-300">Recorded estimate</th>
                  <th className="p-3 text-xs font-semibold text-gray-700 dark:text-gray-300"></th>
                </tr>
              </thead>
              <tbody>
                {filteredUpdates.map(item => (
                  <tr key={item.id} className="border-t border-gray-100 dark:border-gray-800 hover:bg-red-50/30">
                    <td className="p-3 font-medium text-gray-900 dark:text-gray-100 whitespace-nowrap">{item.order?.orderNumber || item.title}</td>
                    <td className="p-3 text-gray-600 dark:text-gray-400 dark:text-gray-500">{item.message}</td>
                    <td className="p-3">
                      <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md whitespace-nowrap">
                        {item.order?.status || 'Not recorded'}
                      </span>
                    </td>
                    <td className="p-3">
                      {item.order?.trackingNumber ? (
                        <button
                          onClick={() => copyTracking(item.order!.trackingNumber!, item.id)}
                          className="flex items-center gap-1 text-emerald-600 hover:text-emerald-700 font-bold text-[11px]"
                        >
                          {copiedId === item.id ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-green-600" /> Copied
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" /> Copy ID
                            </>
                          )}
                        </button>
                      ) : (
                        <span className="text-gray-400 dark:text-gray-500 dark:text-gray-400">-</span>
                      )}
                    </td>
                    <td className="p-3 text-gray-500 dark:text-gray-400 dark:text-gray-500 whitespace-nowrap">
                      {item.order?.estimatedDelivery
                        ? new Date(item.order.estimatedDelivery).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
                        : '-'}
                    </td>
                    <td className="p-3">
                      {item.order?.orderId && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => navigate('order-detail', { orderId: item.order!.orderId })}
                          className="h-7 text-xs font-bold text-emerald-600 border-emerald-200 hover:bg-emerald-50"
                        >
                          Details
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </div>
    </div>
  )
}

export default DeliveryUpdatesPage
