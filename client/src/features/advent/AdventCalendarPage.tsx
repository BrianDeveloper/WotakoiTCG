import { useCallback, useEffect, useRef, useState } from 'react'
import {
  CalendarDays,
  Check,
  Clock3,
  Coins,
  Gift,
  LockKeyhole,
  LoaderCircle,
  Snowflake,
  Sparkles,
  Ticket,
} from 'lucide-react'
import { useAuth } from '../../auth/useAuth'
import { useToast } from '../../components/toast/useToast'
import { apiRequest } from '../../lib/api'
import { useHomeData } from '../home/useHomeData'

type AdventDay = {
  day: number
  rewardTickets: number
  rewardCoins: number
  backgroundUrl: string | null
  isAvailable: boolean
  isClaimed: boolean
  canClaim: boolean
  canAfford: boolean
  claimedAt: string | null
}

type AdventClaim = {
  day: number
  tickets: number
  coins: number
  claimedAt: string
}

type AdventCalendarData = {
  year: number
  eventActive: boolean
  currentDay: number | null
  nextAvailableAt: string | null
  eventEndsAt: string
  wallet: { tickets: number; coins: number }
  progress: { claimed: number; total: number; available: number; pending: number }
  days: AdventDay[]
  claimedRewards: AdventClaim[]
}

const daySizeClasses: Record<number, string> = {
  1: 'col-span-2 row-span-2',
  6: 'col-span-2',
  10: 'row-span-2',
  15: 'col-span-2 row-span-2',
  18: 'col-span-2',
  24: 'col-span-2',
  25: 'col-span-2',
  31: 'col-span-2 row-span-2',
}

const festiveDayClasses: Record<number, string> = {
  1: 'from-rose-950 to-[#27151d]',
  6: 'from-emerald-950 to-[#14221f]',
  10: 'from-amber-950 to-[#292218]',
  15: 'from-rose-950 to-[#27151d]',
  18: 'from-emerald-950 to-[#14221f]',
  24: 'from-amber-950 to-[#292218]',
  25: 'from-rose-950 to-[#27151d]',
  31: 'from-amber-900 to-[#292218]',
}

function formatCountdown(seconds: number) {
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const remainingSeconds = seconds % 60
  const clock = [hours, minutes, remainingSeconds]
    .map((part) => String(part).padStart(2, '0'))
    .join(':')
  return days > 0 ? `${days}d ${clock}` : clock
}

function RewardAmounts({ day, compact = false }: { day: AdventDay; compact?: boolean }) {
  return (
    <span className={`flex flex-wrap items-center gap-x-2 gap-y-1 ${compact ? 'text-[9px]' : 'text-[10px]'}`}>
      {day.rewardTickets > 0 && (
        <span className="inline-flex items-center gap-1 font-black text-amber-100">
          <Ticket aria-hidden="true" className="h-3 w-3 shrink-0" />
          +{day.rewardTickets}
        </span>
      )}
      {day.rewardCoins > 0 && (
        <span className="inline-flex items-center gap-1 font-black text-yellow-200">
          <Coins aria-hidden="true" className="h-3 w-3 shrink-0" />
          +{day.rewardCoins}
        </span>
      )}
    </span>
  )
}

export function AdventCalendarPage() {
  const { session } = useAuth()
  const { refresh: refreshHome } = useHomeData()
  const showToast = useToast()
  const token = session?.access_token ?? ''
  const [data, setData] = useState<AdventCalendarData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [claimingDay, setClaimingDay] = useState<number | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const refreshedForRef = useRef<string | null>(null)

  const loadCalendar = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const result = await apiRequest<AdventCalendarData>('/api/advent-calendar', token)
      setData(result)
    } catch (loadError) {
      console.error('Unable to load advent calendar.', loadError)
      setError(loadError instanceof Error ? loadError.message : 'No se pudo cargar el calendario.')
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    void Promise.resolve().then(loadCalendar)
  }, [loadCalendar])

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(interval)
  }, [])

  const secondsUntilNextDay = data?.nextAvailableAt
    ? Math.max(0, Math.ceil((Date.parse(data.nextAvailableAt) - now) / 1000))
    : null
  const secondsUntilClose = data?.eventActive && !data.nextAvailableAt
    ? Math.max(0, Math.ceil((Date.parse(data.eventEndsAt) - now) / 1000))
    : null

  useEffect(() => {
    const nextAvailableAt = data?.nextAvailableAt
    if (
      !nextAvailableAt ||
      secondsUntilNextDay !== 0 ||
      refreshedForRef.current === nextAvailableAt
    ) return
    refreshedForRef.current = nextAvailableAt
    void Promise.resolve().then(loadCalendar)
  }, [data?.nextAvailableAt, loadCalendar, secondsUntilNextDay])

  const claimDay = async (day: AdventDay) => {
    if (!day.canClaim || !day.canAfford || claimingDay !== null) return
    setClaimingDay(day.day)
    try {
      const result = await apiRequest<{
        reward: {
          day_of_month: number
          tickets_granted: number
          coins_granted: number
        }
      }>(`/api/advent-calendar/${day.day}/claim`, token, { method: 'POST' })
      const rewards = [
        result.reward.tickets_granted > 0 && `+${result.reward.tickets_granted} tickets`,
        result.reward.coins_granted > 0 && `+${result.reward.coins_granted} monedas`,
      ].filter(Boolean).join(' · ')
      showToast(`Día ${day.day} reclamado: ${rewards}.`)
      await Promise.all([loadCalendar(), refreshHome()])
    } catch (claimError) {
      console.error('Unable to claim advent calendar reward.', claimError)
      showToast(claimError instanceof Error ? claimError.message : 'No se pudo reclamar la casilla.')
    } finally {
      setClaimingDay(null)
    }
  }

  if (loading && !data) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center gap-2 text-xs font-black uppercase tracking-wider text-muted">
        <LoaderCircle aria-hidden="true" className="h-5 w-5 animate-spin text-emerald-200" />
        Cargando calendario...
      </div>
    )
  }

  if (!data) {
    return (
      <div className="mx-auto max-w-3xl rounded-2xl border-2 border-rose-950 bg-rose-950/40 p-5 text-sm text-rose-100">
        <p>{error || 'No se pudo cargar el calendario de adviento.'}</p>
        <button
          className="mt-3 min-h-10 rounded-xl border-2 border-black bg-panel px-3 text-xs font-bold text-white"
          onClick={() => void loadCalendar()}
          type="button"
        >
          Reintentar
        </button>
      </div>
    )
  }

  const nextClaimableDay = data.days.find((day) => day.canClaim && day.canAfford)
  const progressPercent = Math.min(100, (data.progress.claimed / data.progress.total) * 100)
  const hasTicketCapacityIssue = data.days.some((day) => day.canClaim && !day.canAfford)

  return (
    <div className="mx-auto w-full min-w-0 max-w-7xl">
      <header className="relative mb-5 overflow-hidden rounded-2xl border-2 border-black bg-[#121622] p-5 shadow-[0_4px_0_#000] sm:p-7">
        <div aria-hidden="true" className="pointer-events-none absolute -right-4 -top-8 rotate-12 text-emerald-100/10">
          <Snowflake className="h-40 w-40 sm:h-56 sm:w-56" />
        </div>
        <div className="relative flex min-w-0 items-start gap-3">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl border-2 border-black bg-rose-300 text-ink shadow-[0_3px_0_#000] sm:h-14 sm:w-14">
            <CalendarDays aria-hidden="true" className="h-6 w-6 sm:h-7 sm:w-7" />
          </span>
          <div className="min-w-0">
            <p className="text-[9px] font-black uppercase tracking-[0.2em] text-emerald-200 sm:text-[10px]">
              Temporada festiva · {data.year}
            </p>
            <h1 className="mt-1 font-display text-2xl font-black uppercase sm:text-3xl">
              Calendario de Adviento
            </h1>
            <p className="mt-2 max-w-2xl text-xs leading-5 text-muted sm:text-sm">
              31 días, 31 regalos. Abre hoy o recupera cualquier casilla de diciembre que aún no hayas reclamado.
            </p>
          </div>
        </div>
      </header>

      {error && (
        <p className="mb-5 rounded-xl border-2 border-rose-950 bg-rose-950/40 px-4 py-3 text-sm text-rose-100">
          {error}
        </p>
      )}

      <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section
          aria-label={`Casillas del calendario de adviento de ${data.year}`}
          className="min-w-0 rounded-2xl border-2 border-black bg-[#121622] p-3 shadow-[0_4px_0_#000] sm:p-5"
        >
          <div className="mb-4 flex flex-wrap items-end justify-between gap-2 px-1">
            <div>
              <p className="text-[9px] font-black uppercase tracking-[0.2em] text-rose-200">Tablero de diciembre</p>
              <h2 className="mt-1 font-display text-lg font-black uppercase sm:text-xl">Elige una casilla</h2>
            </div>
            <span className="rounded-full border-2 border-black bg-[#0b0d13] px-3 py-1 text-[9px] font-black uppercase text-muted">
              {data.eventActive ? `Día ${data.currentDay} de 31` : 'Próxima temporada'}
            </span>
          </div>

          <div className="grid auto-rows-[82px] grid-flow-dense grid-cols-4 gap-2 sm:auto-rows-[90px] sm:grid-cols-6 sm:gap-2.5 xl:grid-cols-8">
            {data.days.map((day) => {
              const isLocked = !day.isAvailable
              const isClaiming = claimingDay === day.day
              const tone = festiveDayClasses[day.day] ?? 'from-[#202638] to-[#151a27]'
              const stateClass = day.isClaimed
                ? 'border-emerald-950 bg-gradient-to-br from-emerald-950 to-[#14221f]'
                : isLocked
                  ? `bg-gradient-to-br ${tone} opacity-65 grayscale-[0.35]`
                  : day.canAfford
                    ? `bg-gradient-to-br ${tone} ring-1 ring-amber-100/30 hover:-translate-y-0.5 hover:brightness-125`
                    : `bg-gradient-to-br ${tone} opacity-75`

              return (
                <button
                  aria-label={
                    day.isClaimed
                      ? `Día ${day.day}, reclamado`
                      : isLocked
                        ? `Día ${day.day}, bloqueado`
                        : day.canAfford
                          ? `Abrir día ${day.day}`
                          : `Día ${day.day}, libera espacio en tus tickets para reclamar`
                  }
                  className={`group relative flex min-h-0 min-w-0 flex-col justify-between overflow-hidden rounded-xl border-2 border-black p-2 text-left text-white shadow-[0_3px_0_#000] transition sm:p-3 ${
                    daySizeClasses[day.day] ?? ''
                  } ${stateClass} disabled:cursor-default`}
                  disabled={!day.canClaim || !day.canAfford || claimingDay !== null}
                  key={day.day}
                  onClick={() => void claimDay(day)}
                  style={day.backgroundUrl
                    ? { backgroundImage: `linear-gradient(#0b0d13aa,#0b0d13cc), url(${JSON.stringify(day.backgroundUrl)})` }
                    : undefined}
                  type="button"
                >
                  <span aria-hidden="true" className="pointer-events-none absolute -bottom-5 -right-4 opacity-[0.08]">
                    {day.day === 31 ? <Sparkles className="h-20 w-20" /> : <Snowflake className="h-14 w-14" />}
                  </span>
                  <span className="relative flex items-center justify-between gap-1">
                    <span className="font-display text-xl font-black leading-none sm:text-2xl">
                      {String(day.day).padStart(2, '0')}
                    </span>
                    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-black/70 bg-black/20">
                      {isClaiming ? (
                        <LoaderCircle aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                      ) : day.isClaimed ? (
                        <Check aria-hidden="true" className="h-3.5 w-3.5 text-emerald-200" />
                      ) : isLocked ? (
                        <LockKeyhole aria-hidden="true" className="h-3.5 w-3.5 text-slate-300" />
                      ) : (
                        <Gift aria-hidden="true" className="h-3.5 w-3.5 text-amber-100" />
                      )}
                    </span>
                  </span>

                  <span className="relative grid gap-1">
                    {day.isClaimed ? (
                      <>
                        <span className="text-[8px] font-black uppercase tracking-wide text-emerald-100">Reclamado</span>
                        <RewardAmounts compact day={day} />
                      </>
                    ) : isLocked ? (
                      <span className="text-[8px] font-black uppercase tracking-wide text-white/60">Cerrado</span>
                    ) : (
                      <>
                        <span className="text-[8px] font-black uppercase tracking-wide text-amber-100">
                          {isClaiming ? 'Abriendo...' : day.canAfford ? 'Abrir regalo' : 'Libera tickets'}
                        </span>
                        <RewardAmounts compact day={day} />
                      </>
                    )}
                  </span>
                </button>
              )
            })}
          </div>
          <p className="mt-4 flex items-start gap-2 px-1 text-[10px] leading-4 text-muted">
            <LockKeyhole aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-200" />
            Las casillas se habilitan según UTC. Los días anteriores del mes siguen disponibles hasta el cierre del evento.
          </p>
        </section>

        <aside className="grid min-w-0 gap-5">
          <section className="rounded-2xl border-2 border-black bg-[#121622] p-4 shadow-[0_4px_0_#000] sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[9px] font-black uppercase tracking-[0.2em] text-emerald-200">Tu progreso</p>
                <h2 className="mt-1 font-display text-lg font-black uppercase">
                  {data.eventActive
                    ? data.progress.pending > 0
                      ? `${data.progress.pending} por abrir`
                      : 'Vas al día'
                    : 'Aún no comienza'}
                </h2>
              </div>
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border-2 border-black bg-emerald-200 text-ink">
                <Gift aria-hidden="true" className="h-5 w-5" />
              </span>
            </div>

            <div className="mt-4 flex items-end justify-between gap-2">
              <span className="text-xs font-bold text-muted">Casillas reclamadas</span>
              <span className="text-sm font-black tabular-nums">{data.progress.claimed} / {data.progress.total}</span>
            </div>
            <div
              aria-label={`${data.progress.claimed} de ${data.progress.total} casillas reclamadas`}
              className="mt-2 h-3 overflow-hidden rounded-full border-2 border-black bg-[#0b0d13]"
              role="progressbar"
              aria-valuemax={data.progress.total}
              aria-valuemin={0}
              aria-valuenow={data.progress.claimed}
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-emerald-300 via-lime-200 to-amber-200 transition-[width]"
                style={{ width: `${progressPercent}%` }}
              />
            </div>

            <div className="mt-4 rounded-xl border-2 border-black bg-[#0b0d13] p-3">
              <p className="flex items-center gap-2 text-[9px] font-black uppercase tracking-wider text-muted">
                <Clock3 aria-hidden="true" className="h-3.5 w-3.5 text-amber-100" />
                {data.eventActive && secondsUntilNextDay !== null
                  ? 'Siguiente casilla en'
                  : data.eventActive
                    ? 'Cierre del evento en'
                    : 'Apertura del calendario'}
              </p>
              <p className="mt-1 font-display text-xl font-black tabular-nums text-white">
                {secondsUntilNextDay !== null
                  ? formatCountdown(secondsUntilNextDay)
                  : secondsUntilClose !== null
                    ? formatCountdown(secondsUntilClose)
                    : `1 dic ${data.year}`}
              </p>
              <p className="mt-1 text-[9px] leading-4 text-muted">
                {data.eventActive
                  ? `Cierra el 31 de diciembre de ${data.year} a las 23:59 UTC.`
                  : 'El evento se abre el 1 de diciembre y termina el día 31.'}
              </p>
            </div>

            {nextClaimableDay && (
              <button
                className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border-2 border-black bg-rose-300 px-3 text-xs font-black uppercase text-ink shadow-[0_3px_0_#000] transition hover:brightness-110 disabled:opacity-50"
                disabled={claimingDay !== null}
                onClick={() => void claimDay(nextClaimableDay)}
                type="button"
              >
                {claimingDay === nextClaimableDay.day
                  ? <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
                  : <Gift aria-hidden="true" className="h-4 w-4" />}
                Abrir día {nextClaimableDay.day}
              </button>
            )}
            {data.eventActive && data.progress.pending === 0 && (
              <p className="mt-3 rounded-xl border-2 border-black bg-emerald-950/40 px-3 py-2 text-[10px] font-bold leading-4 text-emerald-100">
                {data.currentDay === 31
                  ? 'Ya reclamaste todas las casillas disponibles del evento.'
                  : 'No tienes regalos pendientes por ahora. Vuelve cuando se habilite la siguiente casilla.'}
              </p>
            )}
            {hasTicketCapacityIssue && (
              <p className="mt-3 rounded-xl border-2 border-black bg-amber-950/40 px-3 py-2 text-[10px] font-bold leading-4 text-amber-100">
                Tu billetera necesita espacio para tickets. Gasta algunos y vuelve a reclamar; ninguna casilla se pierde antes del cierre.
              </p>
            )}
          </section>

          <section className="min-w-0 rounded-2xl border-2 border-black bg-[#121622] p-4 shadow-[0_4px_0_#000] sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-[9px] font-black uppercase tracking-[0.2em] text-rose-200">Tu colección de regalos</p>
                <h2 className="mt-1 font-display text-lg font-black uppercase">Reclamados</h2>
              </div>
              <span className="rounded-full border-2 border-black bg-[#0b0d13] px-2.5 py-1 text-[10px] font-black tabular-nums">
                {data.claimedRewards.length}
              </span>
            </div>

            {data.claimedRewards.length > 0 ? (
              <ol className="mt-4 grid max-h-72 gap-2 overflow-y-auto pr-1">
                {data.claimedRewards.map((claim) => (
                  <li
                    className="flex min-w-0 items-center justify-between gap-2 rounded-xl border-2 border-black bg-[#0e1119] px-3 py-2.5"
                    key={claim.day}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border-2 border-black bg-emerald-950 text-[10px] font-black text-emerald-100">
                        {String(claim.day).padStart(2, '0')}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-[10px] font-black">Dic {claim.day}</span>
                        <span className="block text-[8px] text-muted">
                          {new Date(claim.claimedAt).toLocaleDateString('es-MX', { timeZone: 'UTC' })}
                        </span>
                      </span>
                    </span>
                    <span className="grid shrink-0 justify-items-end gap-1">
                      {claim.tickets > 0 && (
                        <span className="inline-flex items-center gap-1 text-[9px] font-black text-amber-100">
                          <Ticket aria-hidden="true" className="h-3 w-3" />+{claim.tickets}
                        </span>
                      )}
                      {claim.coins > 0 && (
                        <span className="inline-flex items-center gap-1 text-[9px] font-black text-yellow-200">
                          <Coins aria-hidden="true" className="h-3 w-3" />+{claim.coins}
                        </span>
                      )}
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <div className="mt-4 rounded-xl border-2 border-dashed border-black bg-[#0e1119] px-3 py-6 text-center">
                <Sparkles aria-hidden="true" className="mx-auto h-5 w-5 text-amber-100" />
                <p className="mt-2 text-[10px] font-bold text-muted">Tus premios aparecerán aquí al abrir una casilla.</p>
              </div>
            )}

            <p className="mt-4 flex items-start gap-2 border-t-2 border-black pt-3 text-[9px] leading-4 text-muted">
              <Check aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-200" />
              Todos reciben los mismos premios diarios. Puedes abrir los regalos disponibles hasta el 31 de diciembre, 23:59 UTC.
            </p>
          </section>
        </aside>
      </div>
    </div>
  )
}
