'use client'

import {useWebLocale} from '@/lib/web-locale'
import React, { useState, useEffect, useCallback, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useNavigationStore } from '@/store/navigation-store'
import type {RfqOutcome} from '@/lib/rfq-notification-route'
import {typedNoticeDestination,hasTypedNoticeTarget,needsLegacyNoticeVerification,verifiedLegacyNoticeDestination,type RefundTarget,type ComplaintTarget,type ServiceTarget,type RfqRevisionTarget,type NoticeDestination} from '@/lib/notification-destination'
import { useAuthStore } from '@/store/auth-store'
import { useRealtimeRoom } from '@/hooks/use-realtime-room'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { PageLoader } from '@/components/ui/page-loader'
import { AccountGate } from '@/components/shared/account-gate'
import {
  Bell, CheckCheck, Trash2, ArrowLeft, Filter, Search,
  Package, Truck, Tag, TrendingDown, Layers, Shield,
  MessageSquare, RefreshCw, AlertCircle, ChevronRight,
  SlidersHorizontal, Inbox
} from 'lucide-react'

interface NotificationItem {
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
  refundTarget?:RefundTarget|null
  complaintTarget?:ComplaintTarget|null
  serviceTarget?:ServiceTarget|null
  rfqRevisionTarget?:RfqRevisionTarget|null
  unavailableTypedTarget?:boolean
  actionUrl?:string|null
}

export function NotificationsPage(){
  const owner=useAuthStore(s=>s.user?.id),params=useNavigationStore(s=>s.pageParams)
  return <NotificationInbox key={[owner,params?.filter,params?.unreadOnly,params?.startDate,params?.endDate].join(':')}/>
}
function NotificationInbox(){
  const { navigate, goBack, pageParams } = useNavigationStore()
  const {t}=useWebLocale()

  // Task 171: the notification-filter page's Apply lands here as pageParams —
  // a real server-side filter (the rail supports types/unreadOnly/dates now),
  // not the ignored-payload dead end it used to be.
  const [activeFilter, setActiveFilter] = useState<{
    types: string; unreadOnly: boolean; startDate: string; endDate: string
  }>(() => ({
    types: (pageParams?.filter || '').trim(),
    unreadOnly: pageParams?.unreadOnly === 'true',
    startDate: (pageParams?.startDate || '').trim(),
    endDate: (pageParams?.endDate || '').trim(),
  }))
  const filterActive = Boolean(activeFilter.types || activeFilter.unreadOnly || activeFilter.startDate || activeFilter.endDate)

  const { token, user, isAuthenticated } = useAuthStore()

  const [activeTab, setActiveTab] = useState<'all' | 'unread' | 'order' | 'promotion' | 'delivery' | 'system'>('all')
  const [notifications, setNotifications] = useState<NotificationItem[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadError,setLoadError]=useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [sessionExpired, setSessionExpired] = useState(false)
  const clickSeq=useRef(0),listSeq=useRef(0)
  useEffect(()=>()=>{clickSeq.current++;listSeq.current++},[user?.id])

  // Honesty fix: the inbox is YOUR notifications — guests get a gate, never a
  // fabricated "empty inbox".
  useEffect(() => {
    if (isAuthenticated) return
    const t = setTimeout(() => setLoading(false), 1500)
    return () => clearTimeout(t)
  }, [isAuthenticated])

  const fetchNotifications = useCallback(async (pageNum = 1, append = false) => {
    if (!isAuthenticated) return
    const request=++listSeq.current,actor=user?.id
    const current=()=>request===listSeq.current&&useAuthStore.getState().user?.id===actor
    try {
      if (pageNum === 1 && !append) setLoading(true)
      setLoadError('')
      const headers: Record<string, string> = {}
      if (token) headers['Authorization'] = `Bearer ${token}`

      // An applied filter (from the filter page) overrides the tab switcher.
      let url = `/api/notifications?page=${pageNum}&limit=20`
      if (filterActive) {
        if (activeFilter.types) url += `&types=${encodeURIComponent(activeFilter.types)}`
        if (activeFilter.unreadOnly) url += '&unreadOnly=true'
        if (activeFilter.startDate) url += `&startDate=${encodeURIComponent(activeFilter.startDate)}`
        if (activeFilter.endDate) url += `&endDate=${encodeURIComponent(activeFilter.endDate)}`
      } else if (activeTab === 'unread') {
        url += '&unreadOnly=true'
      } else if (activeTab !== 'all') {
        url += `&types=${encodeURIComponent(activeTab)}`
      }

      const res = await fetch(url,{headers,credentials:'include'})
      if(!current())return
      if (res.status === 401 || res.status === 403) { setSessionExpired(true); return }
      const data = await res.json()
      if(!current())return
      if (res.ok && data.success) {
        setNotifications(prev => append ? [...prev, ...(data.data || []).filter((n:NotificationItem)=>!prev.some(old=>old.id===n.id))] : (data.data || []))
        if (data.unreadCount !== undefined) setUnreadCount(data.unreadCount)
        setHasMore((data.pagination?.page || 1) < (data.pagination?.totalPages || 1))
        setPage(data.pagination?.page||pageNum)
      }else setLoadError(data.error||'Notifications unavailable')
    } catch (err) {
      if(current())setLoadError('Notifications unavailable')
      console.error('Failed to fetch notifications:', err)
    } finally {
      if(current()){setLoading(false);setRefreshing(false)}
    }
  },[isAuthenticated,user?.id,token,activeTab,filterActive,activeFilter])

  // Hooks MUST run on every render — kept above the gate early-returns below.
  useEffect(() => {
    setPage(1)
    fetchNotifications(1, false)
  }, [fetchNotifications])

  // Task 62: LIVE delivery — every notification the platform persists lands
  // in the recipient's private user:<id> room as 'notification:new' and this
  // page refetches immediately (no polling loop anywhere).
  const userRoom = user?.id ? `user:${user.id}` : null
  useRealtimeRoom(userRoom ? [userRoom] : [], {
    onEvent: useCallback((msg) => {
      if (msg.event === 'notification:new') {
        fetchNotifications(1, false)
      }
    }, [fetchNotifications]),
  })

  if (sessionExpired) {
    return <AccountGate title="Session expired" message="Your session is no longer valid. Sign in again to view your notifications." />
  }
  if (!loading && !isAuthenticated) {
    return (
      <AccountGate
        title="Sign in to view notifications"
        message="Your inbox shows order, delivery and promotion updates for your own account. Sign in to see yours."
      />
    )
  }

  const handleMarkAllRead = async () => {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (token) headers['Authorization'] = `Bearer ${token}`

      const res = await fetch('/api/notifications/mark-read', {
        method: 'POST',
        headers,
        body: JSON.stringify({ markAll: true }),
      })
      if (res.ok) {
        setNotifications(prev => prev.map(n => ({ ...n, isRead: true })))
        setUnreadCount(0)
      }
    } catch (err) {
      console.error('Failed to mark all as read:', err)
    }
  }

  // Task 64: deep-links — a notification that carries a real relatedId opens
  // its TARGET directly (order / product / shipment) instead of the generic
  // detail page; the row is marked read on the way (fire-and-forget).
  const targetFor=async(notif:NotificationItem):Promise<NoticeDestination>=>{
    const fallback={page:'notification-detail',params:{id:notif.id}}
    const target=typedNoticeDestination(notif,user?.userType)
    if(target)return target
    if(hasTypedNoticeTarget(notif))return fallback
    if(needsLegacyNoticeVerification(notif))return await verifiedLegacyNoticeDestination(notif,user?.userType)??fallback
    if (!notif.relatedId) return { page: 'notification-detail', params: { id: notif.id } }
    switch (notif.type) {
      case 'order':
      case 'payment': return fallback
      case 'delivery':
        // Task 66: a per-shipment delivery notification lands on the ORDER
        // view where that shipment's tracking lives — the generic delivery
        // hub stays the fallback for legacy rows without a shipment id.
        return notif.relatedShipmentId
          ? { page: 'order-detail', params: { orderId: notif.relatedId! } }
          : { page: 'delivery-updates' }
      case 'price_drop':
      case 'back_in_stock':
        return { page: 'product-detail', params: { productId: notif.relatedId } }
      // These references may be coupon claims, earned rewards or referrals, not products.
      case 'promotion': return fallback
      case 'system': return fallback
      default:
        return { page: 'notification-detail', params: { id: notif.id } }
    }
  }

  const openNotification=async(notif:NotificationItem)=>{
    const seq=++clickSeq.current,actor=user?.id,origin=useNavigationStore.getState().currentPage
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (token) headers['Authorization'] = `Bearer ${token}`
      void fetch('/api/notifications', {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ id: notif.id }),
      }).catch(() => {})
    } catch { /* read-state is best-effort; navigation must never block */ }
    if (!notif.isRead) {
      setNotifications(prev => prev.map(n => (n.id === notif.id ? { ...n, isRead: true } : n)))
      setUnreadCount(c => Math.max(0, c - 1))
    }
    const target=await targetFor(notif)
    if(seq!==clickSeq.current||useAuthStore.getState().user?.id!==actor||useNavigationStore.getState().currentPage!==origin)return
    navigate(target.page as never,target.params as never)
  }

  const handleDelete = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation()
    try {
      const headers: Record<string, string> = {}
      if (token) headers['Authorization'] = `Bearer ${token}`

      await fetch(`/api/notifications/${id}`, { method: 'DELETE', headers })
      setNotifications(prev => prev.filter(n => n.id !== id))
    } catch (err) {
      console.error('Failed to delete notification:', err)
    }
  }

  const getTypeIcon = (type: string) => {
    switch (type) {
      case 'order':
        return <Package className="w-5 h-5 text-primary" />
      case 'delivery':
        return <Truck className="w-5 h-5 text-emerald-600" />
      case 'promotion':
        return <Tag className="w-5 h-5 text-amber-600" />
      case 'price_drop':
        return <TrendingDown className="w-5 h-5 text-red-600" />
      case 'back_in_stock':
        return <Layers className="w-5 h-5 text-teal-600" />
      case 'chat':
        return <MessageSquare className="w-5 h-5 text-primary" />
      default:
        return <Bell className="w-5 h-5 text-gray-600 dark:text-gray-400 dark:text-gray-500" />
    }
  }

  const getTypeBg = (type: string) => {
    switch (type) {
      case 'order': return 'bg-primary/5 border-primary/20'
      case 'delivery': return 'bg-emerald-50 border-emerald-100'
      case 'promotion': return 'bg-amber-50 border-amber-100'
      case 'price_drop': return 'bg-red-50 border-red-100'
      case 'back_in_stock': return 'bg-teal-50 border-teal-100'
      case 'chat': return 'bg-primary/5 border-primary/20'
      default: return 'bg-gray-50 dark:bg-gray-950 border-gray-100 dark:border-gray-800'
    }
  }

  const formatTime = (ts: string) => {
    const diff = Date.now() - new Date(ts).getTime()
    const mins = Math.floor(diff / 60000)
    if (mins < 1) return 'Just now'
    if (mins < 60) return `${mins}m ago`
    const hours = Math.floor(mins / 60)
    if (hours < 24) return `${hours}h ago`
    const days = Math.floor(hours / 24)
    if (days < 7) return `${days}d ago`
    return new Date(ts).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
  }

  return (
    <div className="flex flex-col min-h-screen bg-background">
      {/* Sticky Header */}
      <div className="sticky top-0 z-20 bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-800 px-4 py-3.5 flex items-center justify-between shadow-sm">
        <div className="flex items-center gap-3">
          <button onClick={goBack} aria-label={t('Go back')} className="md:hidden min-h-11 min-w-11 flex items-center justify-center rounded-full hover:bg-gray-100 dark:bg-gray-900 dark:hover:bg-gray-800 transition">
            <ArrowLeft className="w-5 h-5 text-gray-700 dark:text-gray-300" />
          </button>
          <div className="flex items-center gap-2">
            <h1 className="font-bold text-gray-900 dark:text-gray-100 text-base md:text-xl">{t('Notifications')}</h1>
            {unreadCount > 0 && (
              <span className="px-2 py-0.5 text-xs font-bold text-white bg-red-600 rounded-full animate-pulse">
                {unreadCount}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button type="button" className="flex min-h-11 min-w-11 items-center justify-center rounded-xl" aria-label={t('Filter notifications')} onClick={()=>navigate('notification-filter',{filter:activeFilter.types,unreadOnly:String(activeFilter.unreadOnly),startDate:activeFilter.startDate,endDate:activeFilter.endDate})}><SlidersHorizontal className="h-4 w-4" aria-hidden/></button>
          <button
            onClick={() => navigate('notification-search')}
            className="p-2 rounded-xl text-gray-600 dark:text-gray-400 dark:text-gray-500 hover:bg-gray-100 dark:bg-gray-900 dark:hover:bg-gray-800 transition"
            title={t('Search notifications')} aria-label={t('Search notifications')}
          >
            <Search className="w-4 h-4" />
          </button>
          <button
            onClick={() => navigate('push-notification-settings')}
            className="p-2 rounded-xl text-gray-600 dark:text-gray-400 dark:text-gray-500 hover:bg-gray-100 dark:bg-gray-900 dark:hover:bg-gray-800 transition"
            title={t('Notification Settings')} aria-label={t('Notification Settings')}
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>
          {unreadCount > 0 && (
            <button
              onClick={handleMarkAllRead}
              aria-label={t('Mark all read')} className="flex items-center gap-1 min-h-11 min-w-11 px-2.5 text-xs font-bold text-red-600 hover:bg-red-50 rounded-lg transition"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t('Mark all read')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-800 px-4 py-2 flex items-center gap-2 overflow-x-auto no-scrollbar">
        {[
          { key: 'all', label: 'All' },
          { key: 'unread', label: 'Unread' },
          { key: 'order', label: 'Orders' },
          { key: 'delivery', label: 'Delivery' },
          { key: 'promotion', label: 'Promos' },
          { key: 'system', label: 'System' },
        ].map(tab => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key as any)}
            aria-pressed={activeTab===tab.key} className={`min-h-11 px-3.5 rounded-full text-xs font-bold whitespace-nowrap transition ${
              activeTab === tab.key
                ? 'bg-red-600 text-white shadow-sm'
                : 'bg-gray-100 dark:bg-gray-900 text-gray-600 dark:text-gray-400 hover:bg-gray-200'
            }`}
          >
            {t(tab.label)}
          </button>
        ))}
      </div>

      {/* Task 171: active filter chip — the filter page's Apply is a REAL
          server-side filter now; show it and let the user clear it. */}
      {filterActive && (
        <div className="bg-amber-50 border-b border-amber-100 px-4 py-2 flex items-center justify-between gap-3">
          <p className="text-[11px] font-semibold text-amber-800 truncate">
            Filter active:{' '}
            {[
              activeFilter.types ? `types: ${activeFilter.types}` : null,
              activeFilter.unreadOnly ? 'unread only' : null,
              activeFilter.startDate ? `from ${activeFilter.startDate}` : null,
              activeFilter.endDate ? `to ${activeFilter.endDate}` : null,
            ].filter(Boolean).join(' · ')}
          </p>
          <button
            onClick={() => { setActiveFilter({ types: '', unreadOnly: false, startDate: '', endDate: '' }); setPage(1) }}
            className="text-[11px] font-bold text-amber-900 hover:underline shrink-0"
          >
            Clear
          </button>
        </div>
      )}

      {/* Notification List Content */}
      <div className="flex-1 px-4 py-4 md:px-6 md:py-6 max-w-3xl mx-auto lg:max-w-5xl w-full space-y-3 md:space-y-4 pb-24 md:pb-8">
        {loading ? (
          <PageLoader className="min-h-0 py-10" />
        ) : loadError&&notifications.length===0 ? (
          <div role="alert" className="space-y-3 rounded-xl border bg-card p-4 text-sm"><p>{t(loadError)}</p><Button variant="outline" className="min-h-11" onClick={()=>void fetchNotifications(1,false)}>{t('Retry')}</Button></div>
        ) : notifications.length === 0 ? (
          <div className="text-center py-16 space-y-3">
            <div className="w-16 h-16 bg-red-50 text-red-600 rounded-3xl flex items-center justify-center mx-auto shadow-inner">
              <Inbox className="w-8 h-8" />
            </div>
            {!isAuthenticated ? (
              <>
                {/* Task 138: signed-out visitors are not "users with zero
                    notifications" — the API answers 401 for them. Saying
                    'No notifications found' implied they had an (empty)
                    inbox; the honest state asks them to sign in. */}
                <h3 className="text-sm font-bold text-gray-900 dark:text-gray-100">Sign in to see your notifications</h3>
                <p className="text-xs text-gray-500 dark:text-gray-400 dark:text-gray-500 max-w-xs mx-auto">
                  Orders, deliveries, price-drop watches, and deal alerts all land here once you are signed in.
                </p>
                <div className="pt-2">
                  <Button size="sm" onClick={() => navigate('login')} className="text-xs font-bold gap-1.5">
                    Sign In
                  </Button>
                </div>
              </>
            ) : (
              <>
                <h3 className="text-sm font-bold text-gray-900 dark:text-gray-100">{t('No notifications found')}</h3>
                <p className="text-xs text-gray-500 dark:text-gray-400 dark:text-gray-500 max-w-xs mx-auto">
                  {t(activeTab === 'unread' ? 'You have caught up on all your alerts.' : 'Orders, deliveries and relevant account updates appear here.')}
                </p>
                <div className="pt-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => fetchNotifications(1, false)}
                    className="text-xs font-bold gap-1.5"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    {t('Refresh')}
                  </Button>
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <AnimatePresence initial={false}>
            {notifications.map((notif, idx) => (
              <motion.div
                key={notif.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, x: -20 }}
                transition={{ duration: 0.15, delay: Math.min(idx * 0.02, 0.2) }}
                data-notification-id={notif.id}
                className={`group relative bg-white dark:bg-gray-900 rounded-2xl border transition shadow-sm hover:shadow hover:border-gray-300 ${
                  !notif.isRead ? 'border-red-200 bg-red-50/20' : 'border-gray-100 dark:border-gray-800'
                }`}
              >
                <button type="button" onClick={()=>void openNotification(notif)} className="text-left w-full flex items-start gap-3 p-4 rounded-2xl focus-visible:outline-2 focus-visible:outline-primary focus-visible:outline-offset-[-2px]" aria-label={notif.title}>
                  <div className={`w-10 h-10 rounded-xl border flex items-center justify-center flex-shrink-0 ${getTypeBg(notif.type)}`}>
                    {getTypeIcon(notif.type)}
                  </div>

                  <div className="flex-1 min-w-0 pr-8">
                    <div className="flex items-center gap-2 mb-0.5">
                      <h4 className={`text-xs sm:text-sm break-words min-w-0 ${!notif.isRead ? 'font-bold text-gray-900 dark:text-gray-100' : 'font-medium text-gray-800 dark:text-gray-200'}`}>
                        {notif.title}
                      </h4>
                      {!notif.isRead && (
                        <span className="w-2 h-2 rounded-full bg-red-600 flex-shrink-0" />
                      )}
                    </div>
                    <p className="text-xs text-gray-600 dark:text-gray-400 dark:text-gray-500 line-clamp-2 leading-relaxed">
                      {notif.message}
                    </p>
                    <div className="flex items-center justify-between mt-2 pt-1 border-t border-gray-50 text-[11px] text-gray-400 dark:text-gray-500 dark:text-gray-400">
                      <span>{formatTime(notif.timestamp)}</span>
                      <span className="capitalize font-semibold text-gray-500 dark:text-gray-400 dark:text-gray-500 flex items-center gap-1 group-hover:text-red-600 transition">
                        {t('View details')} <ChevronRight className="w-3 h-3" />
                      </span>
                    </div>
                  </div>
                </button>

                {/* Delete Button */}
                <button
                  onClick={(e) => handleDelete(notif.id, e)}
                  className="absolute top-2 right-2 min-w-11 min-h-11 flex items-center justify-center text-gray-500 dark:text-gray-500 dark:text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition opacity-100 sm:opacity-70 hover:opacity-100 focus-visible:opacity-100"
                  title={t('Delete notification')} aria-label={t('Delete notification')+': '+notif.title}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </motion.div>
            ))}
          </AnimatePresence>
          </div>
        )}

        {loadError&&notifications.length>0&&<p role="alert" className="text-sm text-destructive">{t(loadError)}</p>}
        {/* Load More Button */}
        {hasMore && !loading && (
          <div className="text-center pt-4">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                const next = page + 1
                fetchNotifications(next, true)
              }}
              className="text-xs font-bold px-6 py-2"
            >
              {t('Load Older Notifications')}
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}

export default NotificationsPage
