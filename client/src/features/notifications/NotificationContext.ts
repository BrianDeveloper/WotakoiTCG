import { createContext } from 'react'

export type NotificationEventType =
  | 'friend_request'
  | 'friend_accepted'
  | 'friend_declined'
  | 'trade_offer'
  | 'trade_accepted'
  | 'trade_declined'
  | 'trade_cancelled'
  | 'trade_expired'
  | 'gift_received'
  | 'auction_bid'
  | 'auction_outbid'
  | 'auction_won'
  | 'auction_sold'
  | 'auction_expired'
  | 'auction_cancelled'
  | 'system'

export type AppNotification = {
  id: string
  event_type: NotificationEventType
  title: string
  body: string
  href: string | null
  actor_id: string | null
  metadata: Record<string, unknown>
  read_at: string | null
  created_at: string
  expires_at: string
}

export type ReadyAlertKind = 'drop' | 'daily' | 'quest'

export type ReadyAlert = {
  id: string
  kind: ReadyAlertKind
  title: string
  body: string
  href: string
}

export type NotificationsContextValue = {
  notifications: AppNotification[]
  readyAlerts: ReadyAlert[]
  unreadCount: number
  totalCount: number
  loading: boolean
  error: string
  refresh: () => Promise<void>
  markRead: (id: string) => Promise<void>
  markAllRead: () => Promise<void>
}

export const NotificationsContext = createContext<NotificationsContextValue | null>(null)
