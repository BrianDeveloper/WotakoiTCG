import { useState, useCallback, useEffect } from 'react'
import { X, Ticket, AlertCircle } from 'lucide-react'
import { TradingCard, type CardRarity } from '../../components/cards/TradingCard'

export type BannerPull = {
  pull_id: string
  card_name: string
  card_rarity: string
  card_image_url: string | null
  is_duplicate?: boolean
  ticket_bonus?: number
}

export type CardRevealOverlayProps = {
  /** 1 o 10 tiradas */
  count: 1 | 10
  /** Resultado de la tirada (array de pulls) */
  pulls: BannerPull[]
  /** Total de tickets bonus obtenidos por cartas repetidas */
  bonusTickets: number
  /** Saldo de tickets tras la tirada */
  ticketsAfter: number
  /** Callback para cerrar el overlay */
  onClose: () => void
  /** Callback para volver a tirar (solo si hay tickets) */
  onRepeat?: () => void
  /** Indica si se puede volver a tirar (basado en tickets y costo) */
  canRepeat: boolean
}

export function CardRevealOverlay({
  count,
  pulls,
  bonusTickets,
  ticketsAfter,
  onClose,
  onRepeat,
  canRepeat,
}: CardRevealOverlayProps) {
  const [prevPulls, setPrevPulls] = useState(pulls)
  const [revealed, setRevealed] = useState<Set<number>>(new Set())
  const [staggerReveal, setStaggerReveal] = useState(false)

  if (prevPulls !== pulls) {
    setPrevPulls(pulls)
    setRevealed(new Set())
    setStaggerReveal(false)
  }

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  const handleCardClick = useCallback((index: number) => {
    setStaggerReveal(false)
    setRevealed((prev) => {
      if (prev.has(index)) return prev
      const next = new Set(prev)
      next.add(index)
      return next
    })
  }, [])

  const handleRevealAll = useCallback(() => {
    setStaggerReveal(true)
    setRevealed(new Set(pulls.map((_, i) => i)))
  }, [pulls])

  const isSingle = pulls.length === 1
  const allRevealed = pulls.length > 0 && revealed.size === pulls.length
  const totalBonus = pulls.reduce((sum, p) => sum + Number(p.ticket_bonus ?? 0), 0)

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={count === 1 ? 'Resultado de tirada x1' : 'Resultado de tirada x10'}
      className="fixed inset-0 z-[90] flex h-full w-full flex-col items-center overflow-x-hidden overflow-y-auto bg-[#0B0D13]/85 px-4 py-6 pb-8 backdrop-blur-md sm:px-8 sm:py-8 sm:pb-10"
    >
      <button
        aria-label="Cerrar"
        className="fixed right-4 top-4 z-[95] grid h-10 w-10 place-items-center rounded-xl border-2 border-black bg-[#121622] text-white shadow-[0_3px_0_#000] transition hover:bg-[#1b2030] focus:outline-none"
        onClick={onClose}
        type="button"
      >
        <X aria-hidden="true" className="h-4 w-4" />
      </button>

      <div
        className={`mx-auto my-auto flex w-full flex-col text-center ${
          isSingle ? 'max-w-[540px]' : 'max-w-[920px]'
        }`}
      >
        <header className="mx-auto mb-5 w-full text-left sm:mb-6">
          <h2 className="font-display text-2xl font-black uppercase tracking-tight text-white sm:text-3xl">
            {count === 1 ? 'Tirada x1' : 'Tirada x10'}
          </h2>
          <p className="mt-1 text-xs font-semibold text-muted">
            {pulls.length === 1 ? '1 carta obtenida' : `${pulls.length} cartas obtenidas`}
          </p>
          {totalBonus > 0 && (
            <p className="mt-2 inline-flex items-center gap-1.5 rounded-xl border-2 border-black bg-amber-300/10 px-3 py-1.5 text-[10px] font-black text-amber-200 shadow-[0_2px_0_#000]">
              <Ticket aria-hidden="true" className="h-3.5 w-3.5" />
              +{totalBonus} Ticket{sufijo(totalBonus)} de bonus por repetidas
            </p>
          )}
        </header>

        <div
          aria-live="polite"
          className={
            isSingle
              ? 'mx-auto flex w-full justify-center py-2 sm:py-4'
              : 'mx-auto grid w-full grid-cols-2 gap-3 sm:grid-cols-5 sm:gap-3.5 md:gap-5'
          }
        >
          {pulls.map((card, i) => {
            const isRevealed = revealed.has(i)
            const isDuplicate = Boolean(card.is_duplicate)
            const cardData = {
              id: card.pull_id,
              name: card.card_name,
              series_name: '',
              rarity: card.card_rarity as CardRarity,
              image_url: card.card_image_url ?? null,
              is_untradeable: false,
            }

            return (
              <div
                key={card.pull_id}
                className={
                  isSingle
                    ? 'aspect-[2/3] w-[220px] sm:w-[250px]'
                    : 'aspect-[2/3] w-full'
                }
              >
                <button
                  type="button"
                  aria-label={
                    isRevealed
                      ? `${card.card_name}, rareza ${card.card_rarity}${isDuplicate ? ', repetida' : ''}`
                      : `Revelar carta ${i + 1}`
                  }
                  aria-pressed={isRevealed}
                  onClick={() => handleCardClick(i)}
                  className="group relative block h-full w-full cursor-pointer rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-300"
                  style={{ perspective: '1000px' }}
                >
                  <div
                    className={`relative h-full w-full transition-transform duration-500 ease-out ${
                      !isRevealed ? 'group-hover:-translate-y-1.5' : ''
                    }`}
                    style={{
                      transformStyle: 'preserve-3d',
                      transform: isRevealed ? 'rotateY(180deg)' : 'rotateY(0deg)',
                      transitionDelay: staggerReveal ? `${i * 45}ms` : '0ms',
                    }}
                  >
                    <div
                      className="absolute inset-0 h-full w-full"
                      style={{
                        backfaceVisibility: 'hidden',
                        WebkitBackfaceVisibility: 'hidden',
                        transform: 'rotateY(0deg)',
                      }}
                    >
                      <TradingCard
                        card={cardData}
                        className="h-full max-w-none"
                        compact={!isSingle}
                        display="back"
                      />
                    </div>

                    <div
                      className="absolute inset-0 h-full w-full"
                      style={{
                        backfaceVisibility: 'hidden',
                        WebkitBackfaceVisibility: 'hidden',
                        transform: 'rotateY(180deg)',
                      }}
                    >
                      <TradingCard
                        card={cardData}
                        className="h-full max-w-none"
                        compact={!isSingle}
                        display="standard"
                      />
                      {isDuplicate && (
                        <div
                          className="absolute top-2 right-2 z-10 flex items-center gap-1.5 rounded-full border-2 border-black bg-amber-300 px-2 py-1 text-[9px] font-black uppercase text-ink shadow-[0_2px_0_#000] animate-bounce"
                          style={{ animationDuration: '0.6s' }}
                        >
                          <Ticket aria-hidden="true" className="h-3 w-3" />
                          <span>+1</span>
                        </div>
                      )}
                      {isDuplicate && (
                        <div
                          className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-lg border-2 border-black bg-slate-700 px-1.5 py-1 text-[8px] font-bold text-white shadow-[0_2px_0_#000]"
                        >
                          <AlertCircle aria-hidden="true" className="h-3 w-3" />
                          <span className="truncate">Repetida</span>
                        </div>
                      )}
                    </div>
                  </div>
                </button>
              </div>
            )
          })}
        </div>

        <div className="mx-auto mt-7 flex w-full flex-wrap items-center justify-center gap-3 sm:mt-8">
          {!allRevealed ? (
            <>
              <button
                className="min-h-10 rounded-xl border-2 border-black bg-violet-300 px-6 py-2 text-xs font-black uppercase tracking-wide text-ink shadow-[0_3px_0_#000] transition hover:bg-violet-200 active:translate-y-0.5 active:shadow-[0_1px_0_#000]"
                onClick={handleRevealAll}
                type="button"
              >
                {isSingle ? 'Revelar carta' : 'Revelar todas'}
              </button>
              <button
                className="min-h-10 rounded-xl border-2 border-black bg-[#121622] px-5 py-2 text-xs font-black uppercase tracking-wide text-white shadow-[0_3px_0_#000] transition hover:bg-[#1b2030] focus:outline-none"
                onClick={onClose}
                type="button"
              >
                Cerrar
              </button>
            </>
          ) : (
            <>
              {canRepeat && onRepeat && (
                <button
                  className="min-h-10 rounded-xl border-2 border-black bg-violet-300 px-6 py-2 text-xs font-black uppercase tracking-wide text-ink shadow-[0_3px_0_#000] transition hover:bg-violet-200 active:translate-y-0.5 active:shadow-[0_1px_0_#000]"
                  onClick={onRepeat}
                  type="button"
                >
                  Tirar de nuevo
                </button>
              )}
              <button
                className={`min-h-10 rounded-xl border-2 border-black px-6 py-2 text-xs font-black uppercase tracking-wide shadow-[0_3px_0_#000] transition focus:outline-none ${
                  canRepeat && onRepeat
                    ? 'bg-[#121622] text-white hover:bg-[#1b2030]'
                    : 'bg-violet-300 text-ink hover:bg-violet-200'
                }`}
                onClick={onClose}
                type="button"
              >
                Cerrar
              </button>
            </>
          )}
          {bonusTickets > 0 && (
            <div className="ml-3 rounded-xl border-2 border-black bg-amber-300 px-3 py-2 text-[10px] font-black text-ink shadow-[0_2px_0_#000]">
              Tickets: {ticketsAfter}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function sufijo(n: number) {
  return n === 1 ? '' : 's'
}
