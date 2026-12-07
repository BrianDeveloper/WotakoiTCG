import { useCallback, useEffect, useState } from 'react'
import { Gamepad2, LoaderCircle, RefreshCw, Save } from 'lucide-react'
import { useToast } from '../../components/toast/useToast'
import { apiRequest } from '../../lib/api'
import { CollapsibleAdminSection } from './CollapsibleAdminSection'

type MinigameCode = 'guess_character' | 'silhouette_express' | 'memory' | 'series_trivia'
type RewardType = 'coins' | 'tickets' | 'both'

type MinigameConfig = {
  game_code: MinigameCode
  title: string
  description: string
  reward_type: RewardType
  reward_tickets: number
  reward_coins: number
  rounds_count: number
  time_limit_seconds: number
  attempts_limit: number
  pairs_count: number
  is_active: boolean
}

export function AdminMinigamesPanel({
  onToggle,
  open,
  token,
}: {
  onToggle: () => void
  open: boolean
  token: string
}) {
  const showToast = useToast()
  const [configs, setConfigs] = useState<MinigameConfig[]>([])
  const [loading, setLoading] = useState(false)
  const [loadedOnce, setLoadedOnce] = useState(false)
  const [savingCode, setSavingCode] = useState<MinigameCode | null>(null)
  const [error, setError] = useState('')

  const loadConfigs = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const response = await apiRequest<{ minigames: MinigameConfig[] }>('/api/admin/minigames', token)
      setConfigs(response.minigames)
      setLoadedOnce(true)
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : 'No se pudo cargar la configuración de minijuegos.',
      )
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    if (open && !loadedOnce && !loading) {
      void Promise.resolve().then(loadConfigs)
    }
  }, [loadConfigs, loadedOnce, loading, open])

  const updateField = <K extends keyof MinigameConfig>(
    gameCode: MinigameCode,
    field: K,
    value: MinigameConfig[K],
  ) => {
    setConfigs((current) =>
      current.map((item) => (item.game_code === gameCode ? { ...item, [field]: value } : item)),
    )
  }

  const saveConfig = async (config: MinigameConfig) => {
    setSavingCode(config.game_code)
    setError('')
    try {
      const response = await apiRequest<{ minigame: MinigameConfig }>(
        `/api/admin/minigames/${config.game_code}`,
        token,
        {
          method: 'PATCH',
          body: JSON.stringify({
            title: config.title,
            description: config.description,
            reward_type: config.reward_type,
            reward_tickets: config.reward_tickets,
            reward_coins: config.reward_coins,
            rounds_count: config.rounds_count,
            time_limit_seconds: config.time_limit_seconds,
            attempts_limit: config.attempts_limit,
            pairs_count: config.pairs_count,
            is_active: config.is_active,
          }),
        },
      )
      setConfigs((current) =>
        current.map((item) =>
          item.game_code === config.game_code ? response.minigame : item,
        ),
      )
      showToast(`Configuración de ${response.minigame.title} guardada.`)
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : 'No se pudo guardar la configuración del minijuego.',
      )
    } finally {
      setSavingCode(null)
    }
  }

  return (
    <CollapsibleAdminSection
      badge={`${configs.filter((item) => item.is_active).length} activos`}
      icon={<Gamepad2 aria-hidden="true" className="h-5 w-5 text-violet-200" />}
      id="admin-minigames"
      onToggle={onToggle}
      open={open}
      subtitle="Configura premios (monedas, tickets o ambos), rondas, parejas, intentos y tiempo límite por minijuego."
      title="Minijuegos"
    >
      <div className="mb-4 flex justify-end">
        <button
          className="inline-flex min-h-9 items-center gap-2 rounded-xl border-2 border-black bg-[#0b0d13] px-3 text-xs font-black uppercase text-white hover:bg-panel-raised disabled:opacity-50"
          disabled={loading}
          onClick={() => void loadConfigs()}
          type="button"
        >
          {loading ? (
            <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw aria-hidden="true" className="h-4 w-4" />
          )}
          Actualizar
        </button>
      </div>

      {error && (
        <p className="mb-4 border-2 border-rose-950 bg-rose-950/40 px-4 py-3 text-sm text-rose-100">
          {error}
        </p>
      )}

      {loading && !loadedOnce ? (
        <div className="flex items-center gap-2 text-sm text-muted">
          <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
          Cargando minijuegos...
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {configs.map((cfg) => {
            const isSaving = savingCode === cfg.game_code
            return (
              <article
                className="flex flex-col justify-between gap-4 rounded-xl border-2 border-black bg-[#0b0d13] p-4 shadow-[0_3px_0_#000]"
                key={cfg.game_code}
              >
                <div className="grid gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[10px] font-black uppercase tracking-[0.2em] text-violet-200">
                        {cfg.game_code}
                      </p>
                      <h3 className="font-display text-lg font-black uppercase text-white">
                        {cfg.title}
                      </h3>
                    </div>
                    <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-black bg-panel px-2.5 py-1.5 text-xs font-bold text-white">
                      <input
                        checked={cfg.is_active}
                        onChange={(event) =>
                          updateField(cfg.game_code, 'is_active', event.target.checked)
                        }
                        type="checkbox"
                      />
                      Activo
                    </label>
                  </div>

                  <div className="grid gap-2.5 sm:grid-cols-3">
                    <label className="text-[11px] font-bold text-muted">
                      Tipo de recompensa
                      <select
                        className="mt-1 min-h-9 w-full rounded-lg border-2 border-black bg-panel px-2 text-xs font-bold text-white outline-none focus:border-violet-300"
                        onChange={(event) =>
                          updateField(cfg.game_code, 'reward_type', event.target.value as RewardType)
                        }
                        value={cfg.reward_type}
                      >
                        <option value="coins">Solo monedas</option>
                        <option value="tickets">Solo tickets</option>
                        <option value="both">Monedas y tickets</option>
                      </select>
                    </label>

                    <label className="text-[11px] font-bold text-muted">
                      Monedas máx.
                      <input
                        className="mt-1 min-h-9 w-full rounded-lg border-2 border-black bg-panel px-2 text-xs font-black text-white outline-none focus:border-violet-300 disabled:opacity-40"
                        disabled={cfg.reward_type === 'tickets'}
                        max={100000}
                        min={0}
                        onChange={(event) =>
                          updateField(
                            cfg.game_code,
                            'reward_coins',
                            Math.max(0, Number(event.target.value) || 0),
                          )
                        }
                        type="number"
                        value={cfg.reward_coins}
                      />
                    </label>

                    <label className="text-[11px] font-bold text-muted">
                      Tickets máx.
                      <input
                        className="mt-1 min-h-9 w-full rounded-lg border-2 border-black bg-panel px-2 text-xs font-black text-white outline-none focus:border-violet-300 disabled:opacity-40"
                        disabled={cfg.reward_type === 'coins'}
                        max={1000}
                        min={0}
                        onChange={(event) =>
                          updateField(
                            cfg.game_code,
                            'reward_tickets',
                            Math.max(0, Number(event.target.value) || 0),
                          )
                        }
                        type="number"
                        value={cfg.reward_tickets}
                      />
                    </label>
                  </div>

                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {(cfg.game_code === 'silhouette_express' || cfg.game_code === 'series_trivia') && (
                      <label className="text-[11px] font-bold text-muted">
                        Rondas
                        <input
                          className="mt-1 min-h-9 w-full rounded-lg border-2 border-black bg-panel px-2 text-xs font-black text-white outline-none focus:border-violet-300"
                          max={20}
                          min={1}
                          onChange={(event) =>
                            updateField(
                              cfg.game_code,
                              'rounds_count',
                              Math.max(1, Math.min(20, Number(event.target.value) || 1)),
                            )
                          }
                          type="number"
                          value={cfg.rounds_count}
                        />
                      </label>
                    )}

                    {cfg.game_code === 'guess_character' && (
                      <label className="text-[11px] font-bold text-muted">
                        Intentos permitidos
                        <input
                          className="mt-1 min-h-9 w-full rounded-lg border-2 border-black bg-panel px-2 text-xs font-black text-white outline-none focus:border-violet-300"
                          max={15}
                          min={1}
                          onChange={(event) =>
                            updateField(
                              cfg.game_code,
                              'attempts_limit',
                              Math.max(1, Math.min(15, Number(event.target.value) || 1)),
                            )
                          }
                          type="number"
                          value={cfg.attempts_limit}
                        />
                      </label>
                    )}

                    {cfg.game_code === 'memory' && (
                      <label className="text-[11px] font-bold text-muted">
                        Cantidad de parejas (2–12)
                        <input
                          className="mt-1 min-h-9 w-full rounded-lg border-2 border-black bg-panel px-2 text-xs font-black text-white outline-none focus:border-violet-300"
                          max={12}
                          min={2}
                          onChange={(event) =>
                            updateField(
                              cfg.game_code,
                              'pairs_count',
                              Math.max(2, Math.min(12, Number(event.target.value) || 2)),
                            )
                          }
                          type="number"
                          value={cfg.pairs_count}
                        />
                      </label>
                    )}

                    <label className="text-[11px] font-bold text-muted">
                      Tiempo límite (seg, 0 = sin límite)
                      <input
                        className="mt-1 min-h-9 w-full rounded-lg border-2 border-black bg-panel px-2 text-xs font-black text-white outline-none focus:border-violet-300"
                        max={3600}
                        min={0}
                        onChange={(event) =>
                          updateField(
                            cfg.game_code,
                            'time_limit_seconds',
                            Math.max(0, Math.min(3600, Number(event.target.value) || 0)),
                          )
                        }
                        type="number"
                        value={cfg.time_limit_seconds}
                      />
                    </label>
                  </div>
                </div>

                <div className="flex justify-end border-t border-border pt-3">
                  <button
                    className="inline-flex min-h-9 items-center gap-2 rounded-xl border-2 border-black bg-violet-300 px-3.5 text-xs font-black uppercase text-ink shadow-[0_2px_0_#000] disabled:opacity-50"
                    disabled={isSaving}
                    onClick={() => void saveConfig(cfg)}
                    type="button"
                  >
                    {isSaving ? (
                      <LoaderCircle aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save aria-hidden="true" className="h-3.5 w-3.5" />
                    )}
                    {isSaving ? 'Guardando...' : 'Guardar'}
                  </button>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </CollapsibleAdminSection>
  )
}
