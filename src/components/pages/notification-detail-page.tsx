'use client'

import React, { useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import { useNavigationStore } from '@/store/navigation-store'
import {rfqOutcomeLink,readRfqOutcome,type RfqOutcome} from '@/lib/rfq-notification-route'
import {useWebLocale} from '@/lib/web-locale'
import { useAuthStore } from '@/store/auth-store'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import {
  ArrowLeft, Bell, Package, Truck, Tag, TrendingDown,
  Layers, MessageSquare, Trash2, ExternalLink, Clock,
  CheckCircle2, AlertTriangle, Share2
} from 'lucide-react'

interface NotificationDetail {
  id: string
  type: string
  title: string
  message: string
  timestamp: string
  isRead: boolean
  relatedId?: string | null
  relatedShipmentId?: string | null
  /** Task 68-c: the exact payments row a payment notification is about. */
  relatedPaymentId?: string | null
  rfqOutcome?:RfqOutcome|null
}

export function NotificationDetailPage() {
  const { navigate, goBack, pageParams } = useNavigationStore()
  const {t}=useWebLocale()
  const { token, user } = useAuthStore()

  const notificationId = pageParams?.id || ''
  const [notification, setNotification] = useState<NotificationDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [detailError,setDetailError]=useState('')
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    if (!notificationId) {
      setLoading(false)
      return
    }

    const controller=new AbortController()
    const fetchDetail = async () => {
      try {
        setLoading(true);setNotification(null);setDetailError('')
        const headers: Record<string, string> = {}
        if (token) headers['Authorization'] = `Bearer ${token}`

        const res = await fetch(`/api/notifications/${encodeURIComponent(notificationId)}`, { headers,credentials:'include',signal:controller.signal })
        const data = await res.json().catch(()=>null)
        if(controller.signal.aborted)return
        if (res.ok&&data?.success&&data.data) setNotification(data.data)
        else setDetailError(data?.error||'Notification unavailable')
      } catch (err) {
        if(!controller.signal.aborted)setDetailError('Notification unavailable')
      } finally {
        if(!controller.signal.aborted)setLoading(false)
      }
    }

    fetchDetail()
    return()=>controller.abort()
  }, [notificationId, token])

  const handleDelete = async () => {
    if (!notificationId) return
    try {
      setDeleting(true)
      const headers: Record<string, string> = {}
      if (token) headers['Authorization'] = `Bearer ${token}`

      await fetch(`/api/notifications/${notificationId}`, { method: 'DELETE', headers })
      goBack()
    } catch (err) {
      console.error('Failed to delete notification:', err)
    } finally {
      setDeleting(false)
    }
  }

  const handleAction = () => {
    if (!notification) return
    const target=rfqOutcomeLink(notification.rfqOutcome,user?.userType)
    if(target){navigate(target.page,target.params);return}
    if(notification.rfqOutcome){navigate('notifications');return}

    switch (notification.type) {
      case 'order':
        if (notification.relatedId) {
          navigate('order-detail', { orderId: notification.relatedId })
        } else {
          navigate('orders')
        }
        break
      case 'payment':
        // Task 68-c: payment notifications open the order view; when the row
        // carries the exact payments id, the matching chip highlights there.
        if (notification.relatedId) {
          navigate(
            'order-detail',
            notification.relatedPaymentId
              ? { orderId: notification.relatedId, payment: notification.relatedPaymentId }
              : { orderId: notification.relatedId }
          )
        } else {
          navigate('orders')
        }
        break
      case 'delivery':
        // Task 66: per-shipment delivery notifications land on the ORDER
        // view where that shipment's tracking lives; legacy rows (no
        // shipment id) keep the generic delivery hub.
        if (notification.relatedShipmentId && notification.relatedId) {
          navigate('order-detail', { orderId: notification.relatedId })
        } else if (notification.relatedId) {
          navigate('delivery-updates')
        } else {
          navigate('orders')
        }
        break
      case 'price_drop':
        if (notification.relatedId) {
          navigate('product-detail', { productId: notification.relatedId })
        } else {
          navigate('price-drop-alerts')
        }
        break
      case 'back_in_stock':
        if (notification.relatedId) {
          navigate('product-detail', { productId: notification.relatedId })
        } else {
          navigate('back-in-stock-alerts')
        }
        break
      case 'promotion':
        if (notification.relatedId) {
          navigate('product-detail', { productId: notification.relatedId })
        } else {
          navigate('promo-notifications')
        }
        break
      case 'system':
        // Task 75/76: a support reply carries the thread id — land on the
        // filer's OWN registry (buyer page 404s for sellers, vice versa).
        if (notification.relatedId) {
          if (user?.userType === 'supplier') {
            navigate('seller-ticket-detail', { id: notification.relatedId })
          } else {
            navigate('ticket-detail', { id: notification.relatedId })
          }
        } else {
          navigate('notifications')
        }
        break
      default:
        navigate('notifications')
    }
  }

  const getActionLabel = () => {
    if(rfqOutcomeLink(notification?.rfqOutcome,user?.userType))return t('View this RFQ quote')
    switch (notification?.type) {
      case 'order': return 'View Order Details →'
      case 'delivery': return 'Track Shipment →'
      case 'price_drop': return 'View Discounted Product →'
      case 'back_in_stock': return 'Order Now While in Stock →'
      case 'promotion': return 'Explore Promotion →'
      default: return 'Explore Platform →'
    }
  }

  const getTypeIcon = (type: string) => {
    switch (type) {
      case 'order': return <Package className="w-6 h-6 text-primary" />
      case 'delivery': return <Truck className="w-6 h-6 text-emerald-600" />
      case 'promotion': return <Tag className="w-6 h-6 text-amber-600" />
      case 'price_drop': return <TrendingDown className="w-6 h-6 text-red-600" />
      case 'back_in_stock': return <Layers className="w-6 h-6 text-teal-600" />
      default: return <Bell className="w-6 h-6 text-gray-600 dark:text-gray-400 dark:text-gray-500" />
    }
  }

  const getTypeHeaderBg = (type: string) => {
    switch (type) {
      case 'order': return 'from-primary to-primary/90'
      case 'delivery': return 'from-emerald-600 to-teal-700'
      case 'promotion': return 'from-amber-600 to-orange-700'
      case 'price_drop': return 'from-red-600 to-rose-700'
      case 'back_in_stock': return 'from-teal-600 to-cyan-700'
      default: return 'from-neutral-800 to-neutral-900'
    }
  }

  return (
    <div className="flex flex-col min-h-screen bg-background">
      {/* Header */}
      <div className="sticky top-0 z-20 bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-800 px-4 py-3.5 flex items-center justify-between shadow-sm md:hidden">
        <div className="flex items-center gap-3">
          <button onClick={goBack} className="p-1.5 rounded-full hover:bg-gray-100 dark:bg-gray-900 dark:hover:bg-gray-800 transition">
            <ArrowLeft className="w-5 h-5 text-gray-700 dark:text-gray-300" />
          </button>
          <span className="font-bold text-gray-900 dark:text-gray-100 text-base">Notification Detail</span>
        </div>

        {notification && (
          <button
            onClick={handleDelete}
            disabled={deleting}
            className="p-2 text-gray-400 dark:text-gray-500 dark:text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition"
            title="Delete notification"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Body */}
      <div className="flex-1 px-4 py-6 md:px-6 md:py-8 max-w-2xl mx-auto lg:max-w-3xl w-full space-y-6 md:space-y-8 pb-24 md:pb-8">
        {loading ? (
          <div className="space-y-4 animate-pulse">
            <Skeleton className="h-32 w-full rounded-3xl" />
            <Skeleton className="h-6 w-3/4 rounded" />
            <Skeleton className="h-24 w-full rounded-2xl" />
          </div>
        ) : !notification ? (
          <div className="text-center py-16 space-y-3">
            <AlertTriangle className="w-12 h-12 text-amber-500 mx-auto" />
            <h3 className="font-bold text-gray-900 dark:text-gray-100 text-base">Notification not found</h3>
            <p className="text-sm text-muted-foreground" role="alert">{detailError||t('Notification unavailable')}</p>
            <Button onClick={goBack} variant="outline" size="sm">Go Back</Button>
          </div>
        ) : (
          <>
            {/* Type Header Banner */}
            <div className={`bg-gradient-to-r ${getTypeHeaderBg(notification.type)} rounded-3xl p-6 text-white shadow-md space-y-3`}>
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider bg-white dark:bg-gray-900/20 px-2.5 py-0.5 rounded-full backdrop-blur-sm">
                  {notification.type.replace('_', ' ')}
                </span>
                <span className="text-xs text-white/80 flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  {new Date(notification.timestamp).toLocaleString('en-GB', {
                    day: 'numeric', month: 'short', year: 'numeric',
                    hour: '2-digit', minute: '2-digit'
                  })}
                </span>
              </div>
              <h1 className="text-lg sm:text-xl md:text-2xl font-bold leading-snug">{notification.title}</h1>
            </div>

            {/* Notification Full Content Card */}
            <div className="bg-white dark:bg-gray-900 rounded-3xl p-6 border border-gray-100 dark:border-gray-800 shadow-sm space-y-4">
              <h2 className="text-xs font-bold text-gray-400 dark:text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                Full Message Body
              </h2>
              <p className="text-sm text-gray-800 dark:text-gray-200 leading-relaxed whitespace-pre-wrap">
                {notification.message}
              </p>

              {readRfqOutcome(notification.rfqOutcome)&&<div className="rounded-lg border p-3 space-y-1 text-sm" data-testid="rfq-notification-outcome"><p className="font-semibold">{t('RFQ quote revision')}: {notification.rfqOutcome!.revision}</p><p>{t(notification.rfqOutcome!.reason==='accepted'?'Quote accepted':notification.rfqOutcome!.reason==='declined'?'Quote declined':'Quote not selected')}</p></div>}
              {/* Status Badge */}
              <div className="pt-3 border-t border-gray-100 dark:border-gray-800 flex items-center justify-between text-xs">
                <span className="text-gray-400 dark:text-gray-500 dark:text-gray-400">Read Status</span>
                <span className="flex items-center gap-1 font-bold text-muted-foreground">
                  {notification.isRead?<><CheckCircle2 className="w-4 h-4" aria-hidden/>{t('Read')}</>:t('Unread')}
                </span>
              </div>
            </div>

            {/* Action CTA */}
            <div className="flex flex-col md:flex-row gap-3 pt-2">
              <Button
                onClick={handleAction}
                className="w-full md:w-auto md:flex-1 py-3.5 bg-red-600 hover:bg-red-700 text-white font-bold rounded-2xl shadow-md transition text-xs sm:text-sm"
              >
                {getActionLabel()}
              </Button>
              <Button
                variant="outline"
                onClick={() => navigate('notifications')}
                className="w-full md:w-auto md:flex-1 py-3 rounded-2xl text-xs font-bold"
              >
                Back to All Notifications
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

export default NotificationDetailPage
