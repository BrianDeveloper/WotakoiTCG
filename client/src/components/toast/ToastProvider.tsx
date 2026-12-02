import {
  useEffect,
  useCallback,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react'
import { X } from 'lucide-react'
import { ToastContext } from './ToastContext'

type Toast = { id: number; message: string }

function ToastItem({
  toast,
  onClose,
}: {
  toast: Toast
  onClose: (id: number) => void
}) {
  useEffect(() => {
    const timeout = window.setTimeout(() => onClose(toast.id), 2000)
    return () => window.clearTimeout(timeout)
  }, [onClose, toast.id])

  return (
    <button
      aria-label={`Cerrar aviso: ${toast.message}`}
      className="flex w-full items-center justify-between gap-4 border-2 border-black bg-violet-300 px-4 py-3 text-left text-sm font-bold text-ink shadow-[0_4px_0_#000] transition hover:translate-y-0.5 hover:shadow-[0_2px_0_#000]"
      onClick={() => onClose(toast.id)}
      type="button"
    >
      <span>{toast.message}</span>
      <X aria-hidden="true" className="h-4 w-4 shrink-0" />
    </button>
  )
}

export function ToastProvider({ children }: PropsWithChildren) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const closeToast = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id))
  }, [])
  const showToast = useCallback((message: string) => {
    setToasts((current) => [...current, { id: Date.now() + Math.random(), message }])
  }, [])
  const value = useMemo(() => ({ showToast }), [showToast])

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        className="fixed bottom-20 right-4 z-[100] flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-3 lg:bottom-5"
        role="status"
      >
        {toasts.map((toast) => (
          <ToastItem key={toast.id} onClose={closeToast} toast={toast} />
        ))}
      </div>
    </ToastContext.Provider>
  )
}
