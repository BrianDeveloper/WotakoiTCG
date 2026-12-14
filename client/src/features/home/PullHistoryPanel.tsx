import { useCallback, useEffect, useState } from 'react'
import { ChevronDown, ChevronUp, Clock3, History, LoaderCircle, RefreshCw, Ticket } from 'lucide-react'
import { useAuth } from '../../auth/useAuth'
import { TradingCard, type CardRarity, type TradingCardData } from '../../components/cards/TradingCard'
import { apiRequest } from '../../lib/api'

type PullHistoryCardSnapshot = {
  cardId: string
  inventoryId?: string
  name: string
  seriesName: string
  rarity: CardRarity
  imageUrl: string | null
  pityTriggered?: string | null
}

type PullHistoryEntry = {
  id: string
  bannerId: string | null
  bannerName: string
  pullCount: number
  ticketsSpent: number
  rarityCounts: Partial<Record<CardRarity, number>>
  cards: PullHistoryCardSnapshot[]
  source: string
  createdAt: string
  expiresAt: string
}

type PullHistoryResponse = {
  retentionDays: number
  entries: PullHistoryEntry[]
}

const rarityBadges: Array<{
  key: CardRarity
  short: string
  className: string
}> = [
  { key: 'mythic', short: 'UR', className: 'bg-rose-300 text-ink' },
  { key: 'legendary', short: 'SSR', className: 'bg-amber-300 text-ink' },
  { key: 'epic', short: 'SR', className: 'bg-[#c4b5fd] text-ink' },
  { key: 'rare', short: 'R', className: 'bg-sky-300 text-ink' },
  { key: 'common', short: 'C', className: 'bg-slate-300 text-ink' },
]

function formatPullDate(iso: string): string {
  const timestamp = Date.parse(iso)
  if (Number.isNaN(timestamp)) return ''
  return new Intl.DateTimeFormat('es-ES', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(timestamp)
}

function formatExpirationLabel(expiresIso: string): string {
  const expiresMs = Date.parse(expiresIso)
  if (Number.isNaN(expiresMs)) return ''
  const diffMs = expiresMs - Date.now()
  if (diffMs <= 0) return 'Expira pronto'
  const days = Math.ceil(diffMs / (24 * 60 * 60 * 1000))
  return days === 1 ? 'Expira en 1 día' : `Expira en ${days} días`
}

function toTradingCard(snapshot: PullHistoryCardSnapshot): TradingCardData {
  return {
    id: snapshot.cardId,
    name: snapshot.name,
    series_name: snapshot.seriesName || 'Colección',
    rarity: snapshot.rarity,
    image_url: snapshot.imageUrl,
    is_untradeable: false,
  }
}

export function PullHistoryPanel({ refreshKey }: { refreshKey: string }) {
  const { session } = useAuth()
  const token = session?.access_token ?? ''
  const [hidden, setHidden] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [retentionDays, setRetentionDays] = useState(30)
  const [entries, setEntries] = useState<PullHistoryEntry[]>([])
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set())

  const loadHistory = useCallback(async () => {
    if (!token) return
    setLoading(true)
    setError('')
    try {
      const response = await apiRequest<PullHistoryResponse>('/api/pulls/history', token)
      setRetentionDays(response.retentionDays)
      setEntries(response.entries)
    } catch (loadError) {
      console.error('Unable to load pull history.', loadError)
      setError(
        loadError instanceof Error
          ? loadError.message
          : 'No se pudo cargar el historial de tiradas.',
      )
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    void Promise.resolve().then(loadHistory)
  }, [loadHistory, refreshKey])

  const toggleExpanded = (id: string) => {
    setExpandedIds((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <section
      aria-label="Historial de tiradas"
      className="mt-5 rounded-2xl border-2 border-black bg-panel p-4 shadow-[0_6px_0_#000] sm:p-5"
    >
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="grid h-8 w-8 place-items-center rounded-lg border-2 border-black bg-[#202538] text-violet-200">
            <History aria-hidden="true" className="h-4 w-4" />
          </span>
          <div>
            <h2 className="font-display text-lg font-black uppercase text-white sm:text-xl">
              Historial de tiradas
            </h2>
          </div>
        </div>

        <button
          aria-expanded={!hidden}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border-2 border-black bg-[#0e1119] px-3 text-xs font-black text-white shadow-[0_2px_0_#000] hover:bg-panel-raised"
          onClick={() => setHidden((prev) => !prev)}
          type="button"
        >
          {hidden ? 'Mostrar' : 'Ocultar'}
          {hidden ? (
            <ChevronDown aria-hidden="true" className="h-3.5 w-3.5" />
          ) : (
            <ChevronUp aria-hidden="true" className="h-3.5 w-3.5" />
          )}
        </button>
      </header>

      {!hidden && (
        <div className="mt-4">
          {error && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-rose-950 bg-rose-950/40 px-4 py-3 text-xs text-rose-100">
              <span>{error}</span>
              <button
                className="inline-flex items-center gap-1.5 rounded-lg border border-black bg-[#0b0d13] px-2.5 py-1 text-[11px] font-black text-white"
                onClick={() => void loadHistory()}
                type="button"
              >
                <RefreshCw aria-hidden="true" className="h-3 w-3" />
                Reintentar
              </button>
            </div>
          )}

          {loading && entries.length === 0 ? (
            <div className="flex items-center gap-2 rounded-xl border-2 border-black bg-[#0e1119] px-4 py-5 text-xs font-bold text-muted">
              <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin text-violet-200" />
              Cargando historial de tiradas...
            </div>
          ) : entries.length === 0 ? (
            <div className="rounded-xl border-2 border-dashed border-border bg-[#0e1119]/70 px-4 py-6 text-center text-xs text-muted">
              Aún no tienes tiradas recientes registradas. Cuando abras un sobre en cualquier banner aparecerán aquí.
            </div>
          ) : (
            <div className="scroll-dark grid max-h-[420px] gap-2.5 overflow-y-auto pb-1 pr-1.5 sm:max-h-[460px]">
              {entries.map((entry) => {
                const isExpanded = expandedIds.has(entry.id)
                const nonZeroRarities = rarityBadges.filter(
                  (badge) => Number(entry.rarityCounts[badge.key] ?? 0) > 0,
                )
                return (
                  <article
                    className="overflow-hidden rounded-xl border-2 border-black bg-[#0e1119] shadow-[0_3px_0_#000]"
                    key={entry.id}
                  >
                    <div className="flex items-center justify-between gap-3 px-3.5 py-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border-2 border-black bg-[#171b29] text-white/85">
                          <Ticket aria-hidden="true" className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-black text-white">
                              Tirada x{entry.pullCount}
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {nonZeroRarities.map((badge) => (
                                <span
                                  className="inline-flex items-center gap-1 text-xs font-black tabular-nums text-white"
                                  key={badge.key}
                                >
                                  <span
                                    className={`rounded px-1.5 py-0.5 text-[10px] font-black leading-none border border-black ${badge.className}`}
                                  >
                                    {badge.short}
                                  </span>
                                  <span>×{entry.rarityCounts[badge.key]}</span>
                                </span>
                              ))}
                            </div>
                          </div>

                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted">
                            <span>{formatPullDate(entry.createdAt)}</span>
                            <span className="rounded border border-black bg-[#1a1f30] px-1.5 py-0.5 text-[10px] font-bold uppercase text-white/85">
                              {entry.source}
                            </span>
                            <span className="truncate font-bold text-violet-200">
                              {entry.bannerName}
                            </span>
                            <span>
                              · {entry.ticketsSpent}{' '}
                              {entry.ticketsSpent === 1 ? 'ticket usado' : 'tickets usados'}
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Clock3 aria-hidden="true" className="h-3 w-3" />
                              {formatExpirationLabel(entry.expiresAt)}
                            </span>
                          </div>
                        </div>
                      </div>

                      <button
                        aria-expanded={isExpanded}
                        aria-label={
                          isExpanded
                            ? 'Ocultar cartas de esta tirada'
                            : 'Ver cartas de esta tirada'
                        }
                        className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border-2 border-black bg-[#171b29] text-white hover:bg-panel-raised"
                        onClick={() => toggleExpanded(entry.id)}
                        type="button"
                      >
                        <ChevronDown
                          aria-hidden="true"
                          className={`h-4 w-4 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                        />
                      </button>
                    </div>

                    {isExpanded && (
                      <div className="border-t-2 border-black bg-[#0b0d13] p-3.5">
                        {entry.cards.length === 0 ? (
                          <p className="text-xs text-muted">
                            No hay detalle de cartas disponible para esta tirada.
                          </p>
                        ) : (
                          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 md:grid-cols-5">
                            {entry.cards.map((card, index) => (
                              <div
                                className="relative"
                                key={card.inventoryId ?? `${entry.id}-${card.cardId}-${index}`}
                              >
                                <TradingCard card={toTradingCard(card)} compact />
                                {card.pityTriggered && (
                                  <span className="mt-1 block truncate text-center text-[9px] font-black uppercase text-amber-200">
                                    {card.pityTriggered === 'ur_hard'
                                      ? 'Pity UR'
                                      : card.pityTriggered === 'ssr_hard'
                                        ? 'Pity SSR'
                                        : card.pityTriggered === 'sr_hard'
                                          ? 'Pity SR'
                                          : card.pityTriggered === 'ur_soft'
                                            ? 'Soft UR'
                                            : card.pityTriggered === 'ssr_soft'
                                              ? 'Soft SSR'
                                              : card.pityTriggered === 'sr_soft'
                                                ? 'Soft SR'
                                                : 'Soft Pity'}
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                )
              })}
            </div>
          )}

          <p className="mt-3 text-[11px] text-muted">
            Los registros del historial se conservan durante {retentionDays}{' '}
            {retentionDays === 1 ? 'día' : 'días'}.
          </p>
        </div>
      )}
    </section>
  )
}
