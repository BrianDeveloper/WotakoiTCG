import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react'
import { useAuth } from '../../auth/useAuth'
import { useToast } from '../../components/toast/useToast'
import { apiRequest } from '../../lib/api'
import { useHomeData } from '../home/useHomeData'
import {
  NotificationsContext,
  type AppNotification,
  type NotificationsContextValue,
  type ReadyAlert,
} from './NotificationContext'

type NotificationSnapshot = {
  token: string
  notifications: AppNotification[]
  unreadCount: number
}

type NotificationListResponse = {
  notifications: AppNotification[]
  unreadCount: number
}

export function NotificationsProvider({ children }: PropsWithChildren) {
  const { user, session } = useAuth()
  const { data: homeData, refresh: refreshHome } = useHomeData()
  const showToast = useToast()
  const token = session?.access_token ?? ''
  const userId = user?.id ?? ''
  const [snapshot, setSnapshot] = useState<NotificationSnapshot | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const refresh = useCallback(async () => {
    if (!token) {
      setSnapshot(null)
      setLoading(false)
      setError('')
      return
    }

    setLoading(true)
    try {
      const response = await apiRequest<NotificationListResponse>('/api/notifications', token)
      setSnapshot({
        token,
        notifications: response.notifications,
        unreadCount: response.unreadCount,
      })
      setError('')
    } catch (loadError) {
      console.error('Unable to load notifications.', loadError)
      setError(
        loadError instanceof Error
          ? loadError.message
          : 'No se pudieron cargar las notificaciones.',
      )
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    void Promise.resolve().then(refresh)
  }, [refresh])

  useEffect(() => {
    if (!token) return

    const handleVisibility = () => {
      if (document.visibilityState !== 'visible') return
      void refresh()
      void refreshHome()
    }

    document.addEventListener('visibilitychange', handleVisibility)
    return () => document.removeEventListener('visibilitychange', handleVisibility)
  }, [refresh, refreshHome, token])

  useEffect(() => {
    if (!token || !userId) return

    let active = true
    let cleanup = () => {}

    void import('../../lib/supabase')
      .then(({ supabase }) => {
        if (!active || !supabase) return

        const client = supabase
        const channel = client
          .channel(`notifications:${userId}`)
          .on(
            'postgres_changes',
            {
              event: 'INSERT',
              schema: 'public',
              table: 'notifications',
              filter: `user_id=eq.${userId}`,
            },
            (payload) => {
              const notification = payload.new as unknown as AppNotification
              if (!notification?.id) return
              setSnapshot((current) => {
                if (!current || current.token !== token) return current
                if (current.notifications.some((item) => item.id === notification.id)) {
                  return current
                }
                return {
                  ...current,
                  notifications: [notification, ...current.notifications].slice(0, 50),
                  unreadCount: current.unreadCount + 1,
                }
              })
              showToast(notification.title)
            },
          )
          .subscribe((status, channelError) => {
            if (status === 'CHANNEL_ERROR') {
              console.error('Notification realtime channel failed.', channelError)
            }
          })

        cleanup = () => {
          void client.removeChannel(channel)
        }
      })
      .catch((channelError: unknown) => {
        console.error('Unable to start the notification realtime channel.', channelError)
      })

    return () => {
      active = false
      cleanup()
    }
  }, [showToast, token, userId])

  const markRead = useCallback(
    async (id: string) => {
      if (!token) return

      setSnapshot((current) => {
        if (!current) return current
        const target = current.notifications.find((notification) => notification.id === id)
        if (!target || target.read_at) return current
        return {
          ...current,
          notifications: current.notifications.map((notification) =>
            notification.id === id
              ? { ...notification, read_at: new Date().toISOString() }
              : notification,
          ),
          unreadCount: Math.max(0, current.unreadCount - 1),
        }
      })

      try {
        await apiRequest(`/api/notifications/${id}/read`, token, { method: 'PATCH' })
      } catch (markError) {
        console.error('Unable to mark notification as read.', markError)
        await refresh()
      }
    },
    [refresh, token],
  )

  const markAllRead = useCallback(async () => {
    if (!token) return

    const readAt = new Date().toISOString()
    setSnapshot((current) => {
      if (!current) return current
      return {
        ...current,
        notifications: current.notifications.map((notification) => ({
          ...notification,
          read_at: notification.read_at ?? readAt,
        })),
        unreadCount: 0,
      }
    })

    try {
      await apiRequest('/api/notifications/read-all', token, { method: 'POST' })
    } catch (markError) {
      console.error('Unable to mark all notifications as read.', markError)
      await refresh()
    }
  }, [refresh, token])

  const readyAlerts = useMemo<ReadyAlert[]>(() => {
    if (!homeData) return []

    const alerts: ReadyAlert[] = []
    const dropLimitReached = homeData.drop.dailyClaimed >= homeData.drop.dailyLimit
    const dropReady = homeData.drop.pendingTickets > 0 || homeData.drop.secondsToNext === 0

    if (!dropLimitReached && dropReady) {
      const claimable = Math.max(1, homeData.drop.pendingTickets)
      alerts.push({
        id: 'drop-ready',
        kind: 'drop',
        title: 'Tickets listos',
        body:
          claimable >= homeData.drop.maxPending
            ? `Tu drop está lleno con ${claimable} tickets.`
            : `Tienes ${claimable} ticket${claimable === 1 ? '' : 's'} para reclamar en Inicio.`,
        href: '/',
      })
    }

    if (homeData.dailyGift.secondsRemaining <= 0) {
      alerts.push({
        id: 'daily-ready',
        kind: 'daily',
        title: 'Regalo diario listo',
        body: `Reclama ${homeData.dailyGift.tickets} tickets en Inicio.`,
        href: '/',
      })
    }

    const readyQuests = homeData.quests.filter(
      (quest) => !quest.isClaimed && quest.progress >= quest.target,
    )
    if (readyQuests.length > 0) {
      alerts.push({
        id: 'quests-ready',
        kind: 'quest',
        title: 'Misiones por reclamar',
        body:
          readyQuests.length === 1
            ? `"${readyQuests[0].title}" está lista para reclamar.`
            : `Tienes ${readyQuests.length} misiones listas para reclamar.`,
        href: '/',
      })
    }

    return alerts
  }, [homeData])

  const notifications = useMemo(
    () => (snapshot?.token === token ? snapshot.notifications : []),
    [snapshot, token],
  )
  const unreadCount = useMemo(
    () => (snapshot?.token === token ? snapshot.unreadCount : 0),
    [snapshot, token],
  )
  const value = useMemo<NotificationsContextValue>(
    () => ({
      notifications,
      readyAlerts,
      unreadCount,
      totalCount: unreadCount + readyAlerts.length,
      loading: Boolean(token) && loading,
      error,
      refresh,
      markRead,
      markAllRead,
    }),
    [
      error,
      loading,
      markAllRead,
      markRead,
      notifications,
      readyAlerts,
      refresh,
      token,
      unreadCount,
    ],
  )

  return (
    <NotificationsContext.Provider value={value}>
      {children}
    </NotificationsContext.Provider>
  )
}
