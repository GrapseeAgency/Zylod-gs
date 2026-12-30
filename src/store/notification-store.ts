import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import {useAuthStore} from '@/store/auth-store'
import type {RfqOutcome} from '@/lib/rfq-notification-route'
import {typedNoticeFields,type RefundTarget,type ComplaintTarget,type ServiceTarget,type RfqRevisionTarget} from '@/lib/notification-destination'

/* ─── Types ─── */

export type NotificationType = 'order-update' | 'new-message' | 'price-drop' | 'verification-status' | 'deal-alert' | 'system' | 'review' | 'promotion'

export interface Notification {
  id: string
  type: string
  title: string
  message: string
  timestamp: string
  isRead: boolean
  actionUrl: string | null
  actionLabel: string | null
  relatedId: string | null
  /** Task 66: exact subOrder for per-shipment deep-links (optional passthrough). */
  relatedShipmentId?: string | null
  /** Task 68-c: exact payments row for payment deep-links (optional passthrough). */
  relatedPaymentId?: string | null
  rfqOutcome?:RfqOutcome|null
  refundTarget?:RefundTarget|null
  complaintTarget?:ComplaintTarget|null
  serviceTarget?:ServiceTarget|null
  rfqRevisionTarget?:RfqRevisionTarget|null
  unavailableTypedTarget?:boolean
  priority: 'low' | 'medium' | 'high'
}

/* ─── Store ─── */

interface NotificationState {
  notifications: Notification[]
  ownerId:string|null
  clearNotifications:()=>void
  unreadCount: number
  loading: boolean

  markAsRead: (notificationId: string) => void
  markAllAsRead: () => void
  fetchNotifications: () => Promise<void>
  /** Task 63: LIVE ingestion from the user's private socket room. */
  ingestLive: (n: Notification) => void
}

let readGeneration=0
export const useNotificationStore = create<NotificationState>()(
  persist(
    (set, get) => ({
      notifications: [],
      ownerId:null,
      clearNotifications:()=>{readGeneration++;set({ownerId:null,notifications:[],unreadCount:0,loading:false})},
      unreadCount: 0,
      loading: false,

      markAsRead: async (notificationId) => {
        if(!get().ownerId||get().ownerId!==useAuthStore.getState().user?.id)return
        set((state) => {
          const changed=state.notifications.some(n=>n.id===notificationId&&!n.isRead)
          const updated = state.notifications.map(n =>
            n.id === notificationId ? { ...n, isRead: true } : n
          )
          return {
            notifications: updated,
            unreadCount:Math.max(0,state.unreadCount-(changed?1:0)),
          }
        })
        // Fire-and-forget the API call
        fetch('/api/notifications', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: notificationId }),
        }).catch(() => {})
      },

      markAllAsRead: async () => {
        if(!get().ownerId||get().ownerId!==useAuthStore.getState().user?.id)return
        set((state) => ({
          notifications: state.notifications.map(n => ({ ...n, isRead: true })),
          unreadCount: 0,
        }))
        fetch('/api/notifications', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ markAll: true }),
        }).catch(() => {})
      },

      ingestLive: (n) =>
        set((state) => {
          const actor=useAuthStore.getState().user?.id
          if(!actor)return state
          if(state.ownerId!==actor)return {ownerId:actor,notifications:[n],unreadCount:n.isRead?0:1}
          // Idempotent by id — a row that already arrived through a fetch
          // must never double-count the unread badge.
          if (state.notifications.some((x) => x.id === n.id)) return state
          return {
            notifications: [n, ...state.notifications].slice(0, 50),
            unreadCount: state.unreadCount + (n.isRead ? 0 : 1),
          }
        }),

      fetchNotifications: async () => {
        const actor=useAuthStore.getState().user?.id
        if(!actor){get().clearNotifications();return}
        const generation=++readGeneration
        if(get().ownerId!==actor)set({ownerId:actor,notifications:[],unreadCount:0,loading:true})
        else set({loading:true})
        const initialIds=new Set(get().notifications.map(n=>n.id))
        const current=()=>generation===readGeneration&&useAuthStore.getState().user?.id===actor
        try {
          const res = await fetch('/api/notifications?limit=50',{credentials:'include'})
          if(!current())return
          if (res.ok) {
            const json = await res.json()
            if(!current())return
            if (json.success) {
              const mapped: Notification[] = (json.data || []).map((n: any) => ({
                id: n.id,
                type: n.type,
                title: n.title,
                message: n.message,
                timestamp: n.timestamp,
                isRead: n.isRead,
                relatedId: n.relatedId,
                relatedShipmentId: n.relatedShipmentId ?? null,
                relatedPaymentId: n.relatedPaymentId ?? null,
                actionUrl: n.actionUrl,
                ...typedNoticeFields(n),
                actionLabel: n.actionLabel,
                priority: n.priority || 'medium',
              }))
              const seen=new Set(mapped.map(n=>n.id))
              const arrived=get().notifications.filter(n=>!initialIds.has(n.id)&&!seen.has(n.id))
              set({
                notifications:[...arrived,...mapped].slice(0,50),
                unreadCount:json.unreadCount??mapped.filter(n=>!n.isRead).length,
                loading:false,
              })
              // A real live event can race a server snapshot. Keep its typed
              // record available and obtain a fresh actual global count.
              if(arrived.length&&current())void get().fetchNotifications()
              return
            }
          }
        } catch {
          // silent
        }
        if(current())set({loading:false})
      },
    }),
    {
      name: 'b2b-notification-storage',
      // Don't persist notifications (they change server-side)
      partialize: () => ({}),
    }
  )
)
