import { useEffect, useRef, useState } from 'react'
import { Bell } from 'lucide-react'
import { useNotifications } from './useNotifications'
import { NotificationPanel } from './NotificationPanel'

export function NotificationBell() {
  const { totalCount } = useNotifications()
  const [open, setOpen] = useState(false)
  const wrapperRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return

    const handlePointer = (event: MouseEvent | TouchEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }

    document.addEventListener('mousedown', handlePointer)
    document.addEventListener('touchstart', handlePointer)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handlePointer)
      document.removeEventListener('touchstart', handlePointer)
      document.removeEventListener('keydown', handleKey)
    }
  }, [open])

  return (
    <div className="relative shrink-0" ref={wrapperRef}>
      <button
        aria-controls="notification-panel"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={totalCount > 0 ? `Notificaciones, ${totalCount} pendientes` : 'Notificaciones'}
        className="relative grid h-9 w-9 shrink-0 place-items-center rounded-full border-2 border-black bg-panel text-muted shadow-[0_3px_0_#000] transition hover:bg-violet-300 hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-200"
        onClick={() => setOpen((current) => !current)}
        title="Notificaciones"
        type="button"
      >
        <Bell aria-hidden="true" className="h-4 w-4" />
        {totalCount > 0 && (
          <span className="absolute -right-1.5 -top-1.5 grid min-h-4 min-w-4 place-items-center rounded-full border border-black bg-rose-300 px-1 text-[9px] font-black leading-none text-ink">
            {totalCount > 9 ? '9+' : totalCount}
          </span>
        )}
      </button>
      {open && <NotificationPanel onClose={() => setOpen(false)} />}
    </div>
  )
}
