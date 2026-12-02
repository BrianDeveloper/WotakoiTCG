import { useState } from 'react'
import { ArrowDown, LoaderCircle, Sparkles, Ticket } from 'lucide-react'
import { CardRevealOverlay } from './CardRevealOverlay'
import { useAuth } from '../../auth/useAuth'
import { TradingCard, type TradingCardData } from '../../components/cards/TradingCard'
import { useToast } from '../../components/toast/useToast'
import { apiRequest } from '../../lib/api'
import type { HomeBanner } from './HomeStore'
import { useHomeData } from './useHomeData'

type BannerPool = {
  banner: { slug: string; name: string; kind: string; pool_mode: string }
  rates: Array<{ rarity: string; rate: number }>
  cards: TradingCardData[]
  poolCardCount: number
}

type BannerPull = {
  pull_id: string
  inventory_id: string
  card_id: string
  card_name: string
  card_rarity: string
  card_image_url: string | null
}

const rarityLabels: Record<string, string> = {
  common: 'Común',
  rare: 'Rara',
  epic: 'Épica',
  legendary: 'Legendaria',
  mythic: 'Mítica',
}

function CardFan({ cards }: { cards: TradingCardData[] }) {
  if (cards.length === 0) {
    return (
      <div aria-label="Cartas destacadas próximamente" className="flex items-end justify-center gap-2 py-4">
        {[0, 1, 2].map((index) => (
          <div
            className="panel-grid grid aspect-[2/3] w-[25%] max-w-[118px] place-items-center border-2 border-violet-200/50 bg-[#111522]/90 text-violet-100/50 shadow-[0_4px_0_#000]"
            key={index}
            style={{ transform: `rotate(${(index - 1) * 9}deg) translateY(${index === 1 ? '-8px' : '0'})` }}
          >
            <Sparkles aria-hidden="true" className="h-7 w-7" />
          </div>
        ))}
      </div>
    )
  }

  return (
    <div aria-label="Cartas destacadas del banner" className="flex items-end justify-center gap-0 py-4">
      {cards.slice(0, 4).map((card, index) => (
        <div
          className="w-[28%] max-w-[132px] shrink-0"
          key={card.id}
          style={{
            marginLeft: index === 0 ? 0 : '-2.5%',
            transform: `rotate(${(index - (Math.min(cards.length, 4) - 1) / 2) * 6}deg) translateY(${index % 2 === 0 ? '4px' : '-5px'})`,
            zIndex: index + 1,
          }}
        >
          <TradingCard card={card} compact />
        </div>
      ))}
    </div>
  )
}

export function BannerShowcase({ banner }: { banner: HomeBanner }) {
  const { data, refresh } = useHomeData()
  const { session } = useAuth()
  const showToast = useToast()
  const [pool, setPool] = useState<BannerPool | null>(null)
  const [poolOpen, setPoolOpen] = useState(false)
  const [poolLoading, setPoolLoading] = useState(false)
  const [pulling, setPulling] = useState<1 | 10 | null>(null)
  const [reveal, setReveal] = useState<
    null | { count: 1 | 10; pulls: BannerPull[]; onClose: () => void }
  >(null)

  const togglePool = async () => {
    if (poolOpen) {
      setPoolOpen(false)
      return
    }
    if (!pool && session?.access_token) {
      setPoolLoading(true)
      try {
        const result = await apiRequest<BannerPool>(
          `/api/banners/${encodeURIComponent(banner.slug)}/pool`,
          session.access_token,
        )
        setPool(result)
      } catch (error) {
        console.error('Unable to load banner pool.', error)
        showToast(error instanceof Error ? error.message : 'No se pudo cargar el pool.')
        setPoolLoading(false)
        return
      }
      setPoolLoading(false)
    }
    setPoolOpen(true)
  }

  const pull = async (count: 1 | 10) => {
    if (!session?.access_token) return
    setPulling(count)
    let pulls: BannerPull[] = []
    try {
      const result = await apiRequest<{ pulls: BannerPull[]; pull: BannerPull | null }>(
        `/api/banners/${encodeURIComponent(banner.slug)}/pull`,
        session.access_token,
        {
          method: 'POST',
          body: JSON.stringify({ count }),
        },
      )
      pulls = result.pulls ?? []
      if (pulls.length === 1) {
        const card = pulls[0]
        showToast(`¡Obtuviste ${card.card_name} · ${rarityLabels[card.card_rarity] ?? card.card_rarity}!`)
      } else if (pulls.length > 1) {
        const best = pulls.reduce((current, card) => {
          const currentIndex = Object.keys(rarityLabels).indexOf(current.card_rarity)
          const cardIndex = Object.keys(rarityLabels).indexOf(card.card_rarity)
          return cardIndex > currentIndex ? card : current
        })
        showToast(`¡Obtuviste ${pulls.length} cartas! Mejor: ${best.card_name} · ${rarityLabels[best.card_rarity] ?? best.card_rarity}.`)
      } else {
        showToast('La tirada no devolvió cartas.')
      }
      await refresh()
    } catch (error) {
      console.error('Banner pull failed.', error)
      showToast(error instanceof Error ? error.message : 'No se pudo completar la tirada.')
    } finally {
      setPulling(null)
      if (pulls.length > 0) {
        setReveal({ count, pulls, onClose: () => setReveal(null) })
      }
    }
  }

  const rates = pool?.rates ?? banner.rates
  const rateTotal = rates.reduce((sum, item) => sum + Number(item.rate), 0)
  const canPull = (count: 1 | 10) =>
    data !== null &&
    data.wallet.tickets >= banner.cost_tickets * count &&
    pulling === null

  return (
    <>
    <article className="relative isolate overflow-hidden rounded-2xl border-2 border-black bg-[#171b29] shadow-[0_6px_0_#000]">
      {banner.background_url && (
        <img
          alt=""
          aria-hidden="true"
          className="absolute inset-0 -z-20 h-full w-full object-cover opacity-25"
          src={banner.background_url}
        />
      )}
      <div className="panel-grid absolute inset-0 -z-10 opacity-60" />
      <div className="absolute -right-20 -top-20 -z-10 h-64 w-64 rounded-full bg-violet-400/10 blur-3xl" />

      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 sm:px-6 sm:pt-5">
        <div className="inline-flex items-center gap-2 rounded-full border-2 border-black bg-[#0b0d13]/80 px-2.5 py-1.5 text-[9px] font-black uppercase tracking-[0.18em] text-violet-100">
          <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
          {banner.kind === 'permanent' ? 'Siempre activo' : 'Banner limitado'}
        </div>
        <span className="text-[10px] font-bold text-white/75">
          {banner.poolCardCount} cartas en el pool
        </span>
      </div>

      <div className="px-4 pt-2 sm:px-6">
        <h2 className="font-display text-2xl font-black uppercase leading-tight sm:text-3xl">
          {banner.name}
        </h2>
        {banner.description && (
          <p className="mt-1 max-w-xl text-xs leading-5 text-white/70">{banner.description}</p>
        )}
        <CardFan cards={banner.featuredCards} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t-2 border-black bg-[#0e1119]/90 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3 text-[10px] font-bold text-muted">
          <span className="inline-flex items-center gap-1.5">
            <Ticket aria-hidden="true" className="h-3.5 w-3.5 text-amber-200" />
            {banner.cost_tickets} ticket{banner.cost_tickets === 1 ? '' : 's'}
          </span>
          <span>Sin límite diario</span>
        </div>
        <div className="grid w-full gap-2 sm:w-auto sm:flex sm:items-center">
          <button
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border-2 border-black bg-panel px-3 text-[10px] font-black uppercase text-white shadow-[0_3px_0_#000] hover:bg-panel-raised disabled:opacity-60"
            disabled={poolLoading}
            onClick={() => void togglePool()}
            type="button"
          >
            {poolLoading ? (
              <LoaderCircle aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ArrowDown aria-hidden="true" className={`h-3.5 w-3.5 transition ${poolOpen ? 'rotate-180' : ''}`} />
            )}
            {poolOpen ? 'Cerrar pool' : 'Ver pool / rates'}
          </button>
          <div className="grid grid-cols-2 gap-2 sm:flex">
            {([1, 10] as const).map((count) => (
              <button
                aria-label={count === 1 ? 'Tirar una vez' : 'Tirar diez veces'}
                className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border-2 border-black bg-violet-300 px-4 text-sm font-black text-ink shadow-[0_3px_0_#000] hover:bg-violet-200 disabled:cursor-not-allowed disabled:opacity-40"
                disabled={!canPull(count)}
                key={count}
                onClick={() => void pull(count)}
                type="button"
              >
                {pulling === count ? (
                  <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
                ) : (
                  <Ticket aria-hidden="true" className="h-4 w-4 text-ink" />
                )}
                <span className="tabular-nums">x{count}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {poolOpen && (
        <div className="border-t-2 border-black bg-[#10131d] p-4 sm:p-5">
          <h3 className="font-display text-lg font-black uppercase">Pool y tasas</h3>
          {rates.length === 0 ? (
            <p className="mt-2 text-xs leading-5 text-amber-100">
              Las tasas todavía no están configuradas. El banner no permitirá tiradas hasta que un administrador las defina.
            </p>
          ) : (
            <div className="mt-3 flex flex-wrap gap-2">
              {rates.map((rate) => (
                <span
                  className="border-2 border-black bg-panel px-3 py-2 text-[10px] font-bold text-white"
                  key={rate.rarity}
                >
                  {rarityLabels[rate.rarity] ?? rate.rarity}:{' '}
                  {rateTotal > 0 ? ((Number(rate.rate) / rateTotal) * 100).toFixed(2) : '0.00'}%
                </span>
              ))}
            </div>
          )}
          {pool?.cards && (
            <div className="mt-4 flex flex-wrap gap-2">
              {pool.cards.slice(0, 30).map((card) => (
                <span
                  className="border border-black bg-panel px-2 py-1 text-[10px] text-muted"
                  key={card.id}
                >
                  {card.name}
                </span>
              ))}
              {pool.poolCardCount > 30 && (
                <span className="px-2 py-1 text-[10px] font-bold text-muted">
                  +{pool.poolCardCount - 30} más
                </span>
              )}
              {pool.cards.length === 0 && (
                <span className="text-xs text-muted">El pool aún no tiene cartas elegibles.</span>
              )}
            </div>
          )}
        </div>
      )}
    </article>
    {reveal && (
      <CardRevealOverlay
        canRepeat={canPull(reveal.count)}
        count={reveal.count}
        onClose={reveal.onClose}
        onRepeat={() => {
          setReveal(null)
          void pull(reveal.count)
        }}
        pulls={reveal.pulls}
      />
    )}
    </>
  )
}
