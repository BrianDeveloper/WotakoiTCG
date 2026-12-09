import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Coins, LoaderCircle, RefreshCw, Save } from 'lucide-react'
import { useToast } from '../../components/toast/useToast'
import { apiRequest } from '../../lib/api'
import { useHomeData } from '../home/useHomeData'
import { CollapsibleAdminSection } from './CollapsibleAdminSection'

type EconomySettings = {
  drop_daily_limit: number
  drop_interval_minutes: number
  drop_max_pending: number
  daily_gift_tickets: number
  pull_history_retention_days: number
  notification_retention_days: number
  updated_at?: string
}

export function AdminEconomyPanel({
  onToggle,
  open,
  token,
}: {
  onToggle: () => void
  open: boolean
  token: string
}) {
  const showToast = useToast()
  const { refresh: refreshHome } = useHomeData()
  const [settings, setSettings] = useState<EconomySettings>({
    drop_daily_limit: 100,
    drop_interval_minutes: 5,
    drop_max_pending: 3,
    daily_gift_tickets: 10,
    pull_history_retention_days: 30,
    notification_retention_days: 30,
  })
  const [loading, setLoading] = useState(false)
  const [loadedOnce, setLoadedOnce] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const loadSettings = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const response = await apiRequest<{ settings: EconomySettings }>('/api/admin/economy', token)
      setSettings(response.settings)
      setLoadedOnce(true)
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : 'No se pudo cargar la configuración de recarga.',
      )
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    if (open && !loadedOnce && !loading) {
      void Promise.resolve().then(loadSettings)
    }
  }, [loadSettings, loadedOnce, loading, open])

  const saveSettings = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSaving(true)
    setError('')
    try {
      const response = await apiRequest<{ settings: EconomySettings }>('/api/admin/economy', token, {
        method: 'PUT',
        body: JSON.stringify({
          drop_daily_limit: settings.drop_daily_limit,
          drop_interval_minutes: settings.drop_interval_minutes,
          drop_max_pending: settings.drop_max_pending,
          daily_gift_tickets: settings.daily_gift_tickets,
          pull_history_retention_days: settings.pull_history_retention_days,
          notification_retention_days: settings.notification_retention_days,
        }),
      })
      setSettings(response.settings)
      await refreshHome()
      showToast('Configuración de recarga y regalo diario guardada.')
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : 'No se pudo guardar la configuración económica.',
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <CollapsibleAdminSection
      badge={`${settings.drop_daily_limit}/día · ${settings.drop_interval_minutes} min`}
      icon={<Coins aria-hidden="true" className="h-5 w-5 text-amber-200" />}
      id="admin-economy"
      onToggle={onToggle}
      open={open}
      subtitle="Define el límite diario exclusivo del Drop de tickets, su intervalo, tope acumulable, regalo diario y retención de datos."
      title="Recarga y economía"
    >
      {error && (
        <p className="mb-4 border-2 border-rose-950 bg-rose-950/40 px-4 py-3 text-sm text-rose-100">
          {error}
        </p>
      )}

      {loading && !loadedOnce ? (
        <div className="flex items-center gap-2 text-sm text-muted">
          <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
          Cargando configuración económica...
        </div>
      ) : (
        <form className="grid gap-4" onSubmit={(event) => void saveSettings(event)}>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="rounded-xl border-2 border-black bg-[#0b0d13] p-3 text-xs font-bold text-muted">
              Límite diario de Drop
              <input
                className="mt-2 min-h-10 w-full rounded-lg border-2 border-black bg-panel px-3 text-sm font-black text-white outline-none focus:border-violet-300"
                max={10000}
                min={1}
                onChange={(event) =>
                  setSettings((prev) => ({
                    ...prev,
                    drop_daily_limit: Math.max(1, Number(event.target.value) || 1),
                  }))
                }
                type="number"
                value={settings.drop_daily_limit}
              />
              <span className="mt-1.5 block text-[10px] font-medium text-muted">
                No limita el saldo total ni otras fuentes.
              </span>
            </label>

            <label className="rounded-xl border-2 border-black bg-[#0b0d13] p-3 text-xs font-bold text-muted">
              Intervalo de recarga (min)
              <input
                className="mt-2 min-h-10 w-full rounded-lg border-2 border-black bg-panel px-3 text-sm font-black text-white outline-none focus:border-violet-300"
                max={1440}
                min={1}
                onChange={(event) =>
                  setSettings((prev) => ({
                    ...prev,
                    drop_interval_minutes: Math.max(1, Number(event.target.value) || 1),
                  }))
                }
                type="number"
                value={settings.drop_interval_minutes}
              />
              <span className="mt-1.5 block text-[10px] font-medium text-muted">
                Minutos por cada ticket generado.
              </span>
            </label>

            <label className="rounded-xl border-2 border-black bg-[#0b0d13] p-3 text-xs font-bold text-muted">
              Capacidad máxima del Drop
              <input
                className="mt-2 min-h-10 w-full rounded-lg border-2 border-black bg-panel px-3 text-sm font-black text-white outline-none focus:border-violet-300"
                max={100}
                min={1}
                onChange={(event) =>
                  setSettings((prev) => ({
                    ...prev,
                    drop_max_pending: Math.max(1, Number(event.target.value) || 1),
                  }))
                }
                type="number"
                value={settings.drop_max_pending}
              />
              <span className="mt-1.5 block text-[10px] font-medium text-muted">
                Tickets que puede guardar antes de pausarse.
              </span>
            </label>

            <label className="rounded-xl border-2 border-black bg-[#0b0d13] p-3 text-xs font-bold text-muted">
              Regalo diario (tickets)
              <input
                className="mt-2 min-h-10 w-full rounded-lg border-2 border-black bg-panel px-3 text-sm font-black text-white outline-none focus:border-violet-300"
                max={1000}
                min={1}
                onChange={(event) =>
                  setSettings((prev) => ({
                    ...prev,
                    daily_gift_tickets: Math.max(1, Number(event.target.value) || 1),
                  }))
                }
                type="number"
                value={settings.daily_gift_tickets}
              />
              <span className="mt-1.5 block text-[10px] font-medium text-muted">
                Tickets otorgados cada 24 horas.
              </span>
            </label>

            <label className="rounded-xl border-2 border-black bg-[#0b0d13] p-3 text-xs font-bold text-muted sm:col-span-2">
              Retención del historial de tiradas (días)
              <input
                className="mt-2 min-h-10 w-full rounded-lg border-2 border-black bg-panel px-3 text-sm font-black text-white outline-none focus:border-violet-300"
                max={365}
                min={1}
                onChange={(event) =>
                  setSettings((prev) => ({
                    ...prev,
                    pull_history_retention_days: Math.max(
                      1,
                      Math.min(365, Number(event.target.value) || 1),
                    ),
                  }))
                }
                type="number"
                value={settings.pull_history_retention_days}
              />
              <span className="mt-1.5 block text-[10px] font-medium text-muted">
                Días antes de que los registros antiguos del historial expiren automáticamente (por defecto 30).
              </span>
            </label>

            <label className="rounded-xl border-2 border-black bg-[#0b0d13] p-3 text-xs font-bold text-muted sm:col-span-2">
              Retención de notificaciones (días)
              <input
                className="mt-2 min-h-10 w-full rounded-lg border-2 border-black bg-panel px-3 text-sm font-black text-white outline-none focus:border-violet-300"
                max={365}
                min={1}
                onChange={(event) =>
                  setSettings((prev) => ({
                    ...prev,
                    notification_retention_days: Math.max(
                      1,
                      Math.min(365, Number(event.target.value) || 1),
                    ),
                  }))
                }
                type="number"
                value={settings.notification_retention_days}
              />
              <span className="mt-1.5 block text-[10px] font-medium text-muted">
                Días antes de que las notificaciones antiguas se eliminen automáticamente (por defecto 30).
              </span>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              className="inline-flex min-h-10 items-center gap-2 rounded-xl border-2 border-black bg-[#0b0d13] px-3 text-xs font-black uppercase text-white hover:bg-panel-raised disabled:opacity-50"
              disabled={loading || saving}
              onClick={() => void loadSettings()}
              type="button"
            >
              <RefreshCw aria-hidden="true" className="h-4 w-4" />
              Recargar
            </button>
            <button
              className="inline-flex min-h-10 items-center gap-2 rounded-xl border-2 border-black bg-amber-200 px-4 text-xs font-black uppercase text-ink shadow-[0_3px_0_#000] disabled:opacity-50"
              disabled={saving}
              type="submit"
            >
              {saving ? (
                <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
              ) : (
                <Save aria-hidden="true" className="h-4 w-4" />
              )}
              {saving ? 'Guardando...' : 'Guardar economía'}
            </button>
          </div>
        </form>
      )}
    </CollapsibleAdminSection>
  )
}
