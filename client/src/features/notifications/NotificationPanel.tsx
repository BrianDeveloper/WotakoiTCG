import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Bell,
  CheckCheck,
  ChevronRight,
  Gift,
  LoaderCircle,
  RefreshCw,
  Ticket,
  Trophy,
  type LucideIcon,
} from 'lucide-react'
import { useNotifications } from './useNotifications'
import { notificationVisual } from './notificationMeta'
import type { AppNotification, ReadyAlert, ReadyAlertKind } from './NotificationContext'

const readyVisuals: Record<ReadyAlertKind, { icon: LucideIcon; tone: string }> = {
  drop: { icon: Ticket, tone: 'bg-amber-200 text-ink' },
  daily: { icon: Gift, tone: 'bg-violet-300 text-ink' },
  quest: { icon: Trophy, tone: 'bg-emerald-200 text-ink' },
}

function relativeTime(value: string) {
  const diff = Date.now() - Date.parse(value)
  if (!Number.isFinite(diff) || diff < 60_000) return 'Ahora'
  const minutes = Math.floor(diff / 60_000)
  if (minutes < 60) return `Hace ${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `Hace ${hours} h`
  const days = Math.floor(hours / 24)
  if (days < 7) return `Hace ${days} d`
  return new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short' }).format(
    new Date(value),
  )
}

export function NotificationPanel({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate()
  const {
    notifications,
    readyAlerts,
    unreadCount,
    totalCount,
    loading,
    error,
    refresh,
    markRead,
    markAllRead,
  } = useNotifications()
  const [markingAll, setMarkingAll] = useState(false)
  const hasContent = readyAlerts.length > 0 || notifications.length > 0

  const openNotification = (notification: AppNotification) => {
    if (!notification.read_at) void markRead(notification.id)
    onClose()
    if (notification.href) navigate(notification.href)
  }

  const openReadyAlert = (alert: ReadyAlert) => {
    onClose()
    navigate(alert.href)
  }

  const handleMarkAll = async () => {
    setMarkingAll(true)
    try {
      await markAllRead()
    } finally {
      setMarkingAll(false)
    }
  }

  return (
    <section
      aria-label="Notificaciones"
      className="fixed left-1/2 top-[4.5rem] z-[75] flex max-h-[min(72vh,36rem)] w-[min(24rem,calc(100vw-1.5rem))] -translate-x-1/2 flex-col overflow-hidden rounded-2xl border-2 border-black bg-[#0e1119] shadow-[0_6px_0_#000] sm:absolute sm:left-auto sm:right-0 sm:top-[calc(100%+0.6rem)] sm:translate-x-0"
      id="notification-panel"
      role="dialog"
    >
      <header className="flex shrink-0 items-center justify-between gap-3 border-b-2 border-black bg-[#10131d] px-4 py-3">
        <div className="min-w-0">
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-violet-200">
            Notificaciones
          </p>
          <p className="mt-0.5 text-xs font-bold text-muted">
            {totalCount > 0 ? `${totalCount} pendiente${totalCount === 1 ? '' : 's'}` : 'Todo al día'}
          </p>
        </div>
        <button
          className="inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-lg border-2 border-black bg-panel px-2.5 text-[9px] font-black uppercase text-white transition hover:bg-panel-raised disabled:opacity-40"
          disabled={unreadCount === 0 || markingAll}
          onClick={() => void handleMarkAll()}
          type="button"
        >
          {markingAll ? (
            <LoaderCircle aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <CheckCheck aria-hidden="true" className="h-3.5 w-3.5" />
          )}
          Leer todo
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {error && (
          <div className="border-b-2 border-black bg-rose-950/40 px-4 py-3 text-xs text-rose-100">
            <p>{error}</p>
            <button
              className="mt-2 inline-flex items-center gap-1.5 font-black uppercase underline"
              onClick={() => void refresh()}
              type="button"
            >
              <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
              Reintentar
            </button>
          </div>
        )}

        {readyAlerts.length > 0 && (
          <div>
            <p className="border-b border-white/5 px-4 pb-1 pt-3 text-[9px] font-black uppercase tracking-[0.18em] text-amber-200">
              Listo para reclamar
            </p>
            {readyAlerts.map((alert) => {
              const visual = readyVisuals[alert.kind]
              const Icon = visual.icon
              return (
                <button
                  className="flex w-full items-center gap-3 border-b border-white/5 px-4 py-3 text-left transition hover:bg-panel-raised"
                  key={alert.id}
                  onClick={() => openReadyAlert(alert)}
                  type="button"
                >
                  <span
                    className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg border-2 border-black ${visual.tone}`}
                  >
                    <Icon aria-hidden="true" className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-black text-white">{alert.title}</span>
                    <span className="mt-0.5 block text-[10px] leading-4 text-muted">{alert.body}</span>
                  </span>
                  <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-muted" />
                </button>
              )
            })}
          </div>
        )}

        {notifications.length > 0 && (
          <div>
            <p className="border-b border-white/5 px-4 pb-1 pt-3 text-[9px] font-black uppercase tracking-[0.18em] text-violet-200">
              Actividad
            </p>
            {notifications.map((notification) => {
              const visual = notificationVisual(notification.event_type)
              const Icon = visual.icon
              return (
                <button
                  className={`flex w-full items-start gap-3 border-b border-white/5 px-4 py-3 text-left transition last:border-b-0 hover:bg-panel-raised ${
                    notification.read_at ? 'opacity-75' : 'bg-[#141824]'
                  }`}
                  key={notification.id}
                  onClick={() => openNotification(notification)}
                  type="button"
                >
                  <span
                    className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg border-2 border-black ${visual.tone}`}
                  >
                    <Icon aria-hidden="true" className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-black text-white">{notification.title}</span>
                    {notification.body && (
                      <span className="mt-0.5 block break-words text-[10px] leading-4 text-muted">
                        {notification.body}
                      </span>
                    )}
                    <span className="mt-1 block text-[9px] font-bold uppercase tracking-wide text-muted">
                      {relativeTime(notification.created_at)}
                    </span>
                  </span>
                  {!notification.read_at && (
                    <span
                      aria-label="No leída"
                      className="mt-1 h-2 w-2 shrink-0 rounded-full border border-black bg-rose-300"
                    />
                  )}
                </button>
              )
            })}
          </div>
        )}

        {!hasContent && !error && (
          <div className="grid place-items-center gap-2 px-6 py-10 text-center">
            {loading ? (
              <>
                <LoaderCircle aria-hidden="true" className="h-5 w-5 animate-spin text-violet-200" />
                <p className="text-xs font-bold text-muted">Cargando notificaciones...</p>
              </>
            ) : (
              <>
                <span className="grid h-11 w-11 place-items-center rounded-full border-2 border-black bg-panel text-muted">
                  <Bell aria-hidden="true" className="h-5 w-5" />
                </span>
                <p className="text-sm font-black text-white">Todo al día</p>
                <p className="text-[10px] leading-4 text-muted">
                  Aquí aparecerán solicitudes, intercambios, regalos y subastas.
                </p>
              </>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
