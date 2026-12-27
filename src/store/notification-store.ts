import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import {readRfqOutcome,type RfqOutcome} from '@/lib/rfq-notification-route'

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
  priority: 'low' | 'medium' | 'high'
}

/* ─── Store ─── */

interface NotificationState {
  notifications: Notification[]
  unreadCount: number
  loading: boolean

  markAsRead: (notificationId: string) => void
  markAllAsRead: () => void
  fetchNotifications: () => Promise<void>
  /** Task 63: LIVE ingestion from the user's private socket room. */
  ingestLive: (n: Notification) => void
}

export const useNotificationStore = create<NotificationState>()(
  persist(
    (set, get) => ({
      notifications: [],
      unreadCount: 0,
      loading: false,

      markAsRead: async (notificationId) => {
        set((state) => {
          const updated = state.notifications.map(n =>
            n.id === notificationId ? { ...n, isRead: true } : n
          )
          return {
            notifications: updated,
            unreadCount: updated.filter(n => !n.isRead).length,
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
          // Idempotent by id — a row that already arrived through a fetch
          // must never double-count the unread badge.
          if (state.notifications.some((x) => x.id === n.id)) return state
          return {
            notifications: [n, ...state.notifications].slice(0, 50),
            unreadCount: state.unreadCount + (n.isRead ? 0 : 1),
          }
        }),

      fetchNotifications: async () => {
        set({ loading: true })
        try {
          const res = await fetch('/api/notifications?limit=50')
          if (res.ok) {
            const json = await res.json()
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
                rfqOutcome:readRfqOutcome(n.rfqOutcome),
                actionLabel: n.actionLabel,
                priority: n.priority || 'medium',
              }))
              set({
                notifications: mapped,
                unreadCount: json.unreadCount ?? mapped.filter(n => !n.isRead).length,
                loading: false,
              })
              return
            }
          }
        } catch {
          // silent
        }
        set({ loading: false })
      },
    }),
    {
      name: 'b2b-notification-storage',
      // Don't persist notifications (they change server-side)
      partialize: () => ({}),
    }
  )
)
