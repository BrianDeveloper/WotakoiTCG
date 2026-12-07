import { useEffect, useState } from 'react'
import { Clock3, Gift, LoaderCircle, Ticket } from 'lucide-react'
import { useAuth } from '../../auth/useAuth'
import { useToast } from '../../components/toast/useToast'
import { apiRequest } from '../../lib/api'
import { useHomeData } from './useHomeData'
import { BannerShowcase } from './BannerShowcase'
import { PullHistoryPanel } from './PullHistoryPanel'

function useCountdown(seconds: number) {
  const [remaining, setRemaining] = useState(seconds)

  useEffect(() => {
    const expiresAt = Date.now() + seconds * 1000
    const update = () => setRemaining(Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000)))
    update()
    const interval = window.setInterval(update, 1000)
    return () => window.clearInterval(interval)
  }, [seconds])

  return remaining
}

function useCountdownUntil(timestamp: string) {
  const [remaining, setRemaining] = useState(0)

  useEffect(() => {
    const update = () =>
      setRemaining(Math.max(0, Math.ceil((Date.parse(timestamp) - Date.now()) / 1000)))
    update()
    const interval = window.setInterval(update, 1000)
    return () => window.clearInterval(interval)
  }, [timestamp])

  return remaining
}

function formatCountdown(seconds: number, includeHours = false) {
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const remainingSeconds = seconds % 60
  if (includeHours || hours > 0) {
    return [hours, minutes, remainingSeconds].map((part) => String(part).padStart(2, '0')).join(':')
  }
  return `${String(minutes).padStart(2, '0')}:${String(remainingSeconds).padStart(2, '0')}`
}

function TicketRewards() {
  const { data, refresh } = useHomeData()
  const { session } = useAuth()
  const showToast = useToast()
  const dropSeconds = useCountdown(data?.drop.secondsToNext ?? 0)
  const dailySeconds = useCountdown(data?.dailyGift.secondsRemaining ?? 0)
  const [claiming, setClaiming] = useState<'drop' | 'daily' | null>(null)

  if (!data) return null

  const claimTickets = async (type: 'drop' | 'daily') => {
    if (!session?.access_token) return
    setClaiming(type)
    try {
      const path = type === 'drop' ? '/api/tickets/drop/claim' : '/api/tickets/daily/claim'
      const result = await apiRequest<{ ticketsGranted: number }>(path, session.access_token, {
        method: 'POST',
      })
      showToast(`Reclamaste ${result.ticketsGranted} tickets.`)
      await refresh()
    } catch (error) {
      console.error(`Unable to claim ${type} tickets.`, error)
      showToast(error instanceof Error ? error.message : 'No se pudieron reclamar los tickets.')
    } finally {
      setClaiming(null)
    }
  }

  const dropReady = data.drop.pendingTickets > 0 || dropSeconds === 0
  const dailyReady = dailySeconds === 0
  const dropLimitReached = data.drop.dailyClaimed >= data.drop.dailyLimit

  return (
    <section className="rounded-2xl border-2 border-black bg-panel p-4 shadow-[0_4px_0_#000] sm:p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-violet-200">
            Regalos de tickets
          </p>
          <h2 className="mt-1 font-display text-xl font-black uppercase">Recarga y daily</h2>
        </div>
        <span
          className="border-2 border-black bg-[#202538] px-2.5 py-1 text-[10px] font-black text-white"
          title="Tickets reclamados hoy desde el Drop de tickets"
        >
          {data.drop.dailyClaimed} / {data.drop.dailyLimit}
        </span>
      </div>

      <div className="grid gap-3">
        <article className="rounded-xl border-2 border-black bg-[#0e1119] p-3.5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border-2 border-black bg-amber-200 text-ink">
                <Ticket aria-hidden="true" className="h-5 w-5" />
              </span>
              <div>
                <h3 className="text-sm font-black">Drop de tickets</h3>
                <p className="mt-1 text-[10px] leading-4 text-muted">
                  1 cada {data.drop.intervalMinutes} min · guarda hasta {data.drop.maxPending}
                </p>
              </div>
            </div>
            <span className="shrink-0 text-xs font-black tabular-nums text-amber-100">
              {data.drop.pendingTickets >= data.drop.maxPending
                ? `${data.drop.maxPending} listos`
                : `${data.drop.pendingTickets} + ${formatCountdown(dropSeconds)}`}
            </span>
          </div>
          <button
            className="mt-3 min-h-10 w-full rounded-lg border-2 border-black bg-amber-200 px-3 text-xs font-black text-ink shadow-[0_3px_0_#000] disabled:cursor-not-allowed disabled:opacity-40"
            disabled={!dropReady || dropLimitReached || claiming !== null}
            onClick={() => void claimTickets('drop')}
            type="button"
          >
            {claiming === 'drop'
              ? 'Reclamando...'
              : dropLimitReached
                ? 'Límite diario de recarga alcanzado'
                : data.drop.pendingTickets > 0
                  ? `Reclamar ${data.drop.pendingTickets} tickets`
                  : dropReady
                    ? 'Reclamar ticket'
                    : 'En recarga'}
          </button>
        </article>

        <article className="rounded-xl border-2 border-black bg-[#0e1119] p-3.5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border-2 border-black bg-violet-300 text-ink">
                <Gift aria-hidden="true" className="h-5 w-5" />
              </span>
              <div>
                <h3 className="text-sm font-black">Regalo diario</h3>
                <p className="mt-1 text-[10px] leading-4 text-muted">
                  {data.dailyGift.tickets} tickets cada 24 horas
                </p>
              </div>
            </div>
            <span className="shrink-0 text-xs font-black tabular-nums text-violet-100">
              {dailyReady ? 'Listo' : formatCountdown(dailySeconds, true)}
            </span>
          </div>
          <button
            className="mt-3 min-h-10 w-full rounded-lg border-2 border-black bg-violet-300 px-3 text-xs font-black text-ink shadow-[0_3px_0_#000] disabled:cursor-not-allowed disabled:opacity-40"
            disabled={!dailyReady || claiming !== null}
            onClick={() => void claimTickets('daily')}
            type="button"
          >
            {claiming === 'daily'
              ? 'Reclamando...'
              : dailyReady
                ? `Reclamar ${data.dailyGift.tickets} tickets`
                : 'Regresa pronto'}
          </button>
        </article>
      </div>
    </section>
  )
}

function DailyQuests() {
  const { data, refresh } = useHomeData()
  const { session } = useAuth()
  const showToast = useToast()
  const [claimingId, setClaimingId] = useState<string | null>(null)
  const resetSeconds = useCountdownUntil(data?.questResetAt ?? '')

  useEffect(() => {
    if (!data || resetSeconds !== 0 || Date.parse(data.questResetAt) > Date.now()) return
    void refresh()
  }, [data, refresh, resetSeconds])

  if (!data) return null

  const claimQuest = async (questId: string) => {
    if (!session?.access_token) return
    setClaimingId(questId)
    try {
      const result = await apiRequest<{
        reward: { tickets_granted: number; coins_granted: number }
      }>(`/api/quests/${questId}/claim`, session.access_token, { method: 'POST' })
      const rewards = result.reward
      showToast(`Recompensa: ${rewards.tickets_granted} tickets y ${rewards.coins_granted} monedas.`)
      await refresh()
    } catch (error) {
      console.error('Unable to claim daily quest.', error)
      showToast(error instanceof Error ? error.message : 'No se pudo reclamar la misión.')
    } finally {
      setClaimingId(null)
    }
  }

  return (
    <section className="rounded-2xl border-2 border-black bg-panel p-4 shadow-[0_4px_0_#000] sm:p-5">
      <div className="mb-4 flex items-end justify-between gap-2">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-violet-200">
            Recompensas diarias
          </p>
          <h2 className="mt-1 font-display text-xl font-black uppercase">Daily quests</h2>
        </div>
        <span className="inline-flex items-center gap-1 text-[10px] font-bold tabular-nums text-muted">
          <Clock3 aria-hidden="true" className="h-3.5 w-3.5" />
          {formatCountdown(resetSeconds, true)}
        </span>
      </div>

      <div className="grid gap-3">
        {data.quests.map((quest) => {
          const progress = Math.min(quest.progress, quest.target)
          const complete = progress >= quest.target
          return (
            <article className="rounded-xl border-2 border-black bg-[#0e1119] p-3.5" key={quest.id}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="truncate text-sm font-black">{quest.title}</h3>
                  <p className="mt-1 text-[10px] leading-4 text-muted">{quest.description}</p>
                </div>
                <span className="shrink-0 text-[10px] font-black tabular-nums text-white">
                  {progress} / {quest.target}
                </span>
              </div>
              <div className="mt-3 h-2 overflow-hidden border border-black bg-[#242a39]">
                <div
                  className="h-full bg-emerald-200 transition-[width]"
                  style={{ width: `${(progress / quest.target) * 100}%` }}
                />
              </div>
              <div className="mt-3 flex items-center justify-between gap-2">
                <p className="text-[9px] font-black uppercase tracking-wide text-amber-100">
                  {quest.reward_tickets > 0 && `+${quest.reward_tickets} tickets`}
                  {quest.reward_tickets > 0 && quest.reward_coins > 0 && ' · '}
                  {quest.reward_coins > 0 && `+${quest.reward_coins} monedas`}
                </p>
                <button
                  className="min-h-8 shrink-0 border-2 border-black bg-emerald-200 px-3 text-[10px] font-black uppercase text-ink disabled:cursor-not-allowed disabled:bg-[#303545] disabled:text-muted"
                  disabled={!complete || quest.isClaimed || claimingId !== null}
                  onClick={() => void claimQuest(quest.id)}
                  type="button"
                >
                  {claimingId === quest.id
                    ? '...'
                    : quest.isClaimed
                      ? 'Reclamada'
                      : complete
                        ? 'Reclamar'
                        : 'En progreso'}
                </button>
              </div>
            </article>
          )
        })}
      </div>
    </section>
  )
}

export function HomePage() {
  const { data, loading } = useHomeData()

  if (!data && loading) {
    return (
      <div className="mx-auto grid min-h-[50vh] max-w-6xl place-items-center">
        <div className="inline-flex items-center gap-3 text-xs font-black uppercase tracking-[0.18em] text-muted">
          <LoaderCircle aria-hidden="true" className="h-5 w-5 animate-spin text-violet-200" />
          Cargando banners y misiones...
        </div>
      </div>
    )
  }

  if (!data) {
    return (
      <div className="mx-auto max-w-3xl border-2 border-black bg-panel p-6 text-sm leading-6 text-muted shadow-[0_5px_0_#000]">
        No se pudo cargar el inicio. Comprueba que la API está disponible e inténtalo de nuevo.
      </div>
    )
  }

  const permanentBanner = data.banners.find((banner) => banner.kind === 'permanent')
  const limitedBanners = data.banners.filter((banner) => banner.kind === 'limited')

  return (
    <div className="mx-auto w-full max-w-7xl">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-2 text-[10px] font-black uppercase tracking-[0.22em] text-violet-200">
            Tu punto de encuentro
          </p>
          <h1 className="font-display text-4xl font-black uppercase leading-none sm:text-5xl">
            Inicio
          </h1>
        </div>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section className="min-w-0">
          {permanentBanner ? (
            <BannerShowcase banner={permanentBanner} />
          ) : (
            <div className="rounded-2xl border-2 border-black bg-panel p-6 text-sm text-muted shadow-[0_5px_0_#000]">
              El banner permanente aún no está configurado.
            </div>
          )}

          {limitedBanners.length > 0 ? (
            <div className="mt-5 grid gap-5">
              {limitedBanners.map((banner) => (
                <BannerShowcase banner={banner} key={banner.id} />
              ))}
            </div>
          ) : (
            <p className="mt-4 border-l-2 border-violet-300 pl-3 text-xs leading-5 text-muted">
              No hay banners limitados activos por ahora. El banner permanente sigue disponible.
            </p>
          )}

          <PullHistoryPanel
            refreshKey={data.banners
              .map(
                (banner) =>
                  `${banner.id}:${banner.pity?.srCounter ?? 0}:${banner.pity?.ssrCounter ?? 0}:${banner.pity?.urCounter ?? 0}`,
              )
              .join('|')}
          />
        </section>

        <aside className="grid gap-5">
          <TicketRewards />
          <DailyQuests />
          {data.banners.some((banner) => banner.kind === 'limited') && (
            <p className="border-2 border-black bg-[#0e1119] p-3 text-[10px] leading-4 text-muted">
              Tickets de evento: <strong className="text-cyan-100">{data.wallet.event_tokens}</strong>
            </p>
          )}
        </aside>
      </div>
    </div>
  )
}
