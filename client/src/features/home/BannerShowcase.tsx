import { useState } from 'react'
import { ArrowDown, LoaderCircle, Sparkles, Ticket } from 'lucide-react'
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
  card_name: string
  card_rarity: string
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
  const [pulling, setPulling] = useState(false)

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

  const pull = async () => {
    if (!session?.access_token) return
    setPulling(true)
    try {
      const result = await apiRequest<{ pull: BannerPull }>(
        `/api/banners/${encodeURIComponent(banner.slug)}/pull`,
        session.access_token,
        { method: 'POST' },
      )
      showToast(`¡Obtuviste ${result.pull.card_name} · ${rarityLabels[result.pull.card_rarity] ?? result.pull.card_rarity}!`)
      await refresh()
    } catch (error) {
      console.error('Banner pull failed.', error)
      showToast(error instanceof Error ? error.message : 'No se pudo completar la tirada.')
    } finally {
      setPulling(false)
    }
  }

  const rates = pool?.rates ?? banner.rates
  const rateTotal = rates.reduce((sum, item) => sum + Number(item.rate), 0)
  const pullsToday = data?.pullsToday ?? 0
  const pullsRemaining = Math.min(
    banner.pullsRemaining,
    Math.max(0, 10 - pullsToday),
  )
  const canPull =
    data !== null &&
    data.wallet.tickets >= banner.cost_tickets &&
    pullsRemaining > 0 &&
    !pulling

  return (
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
          <span>{pullsRemaining} tiradas disponibles</span>
        </div>
        <div className="flex w-full gap-2 sm:w-auto">
          <button
            className="inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-lg border-2 border-black bg-panel px-3 text-[10px] font-black uppercase text-white shadow-[0_3px_0_#000] hover:bg-panel-raised disabled:opacity-60 sm:flex-none"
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
          <button
            className="min-h-10 flex-1 rounded-lg border-2 border-black bg-violet-300 px-4 text-[10px] font-black uppercase text-ink shadow-[0_3px_0_#000] hover:bg-violet-200 disabled:cursor-not-allowed disabled:opacity-40 sm:flex-none"
            disabled={!canPull}
            onClick={() => void pull()}
            type="button"
          >
            {pulling
              ? 'Tirando...'
              : pullsRemaining <= 0
                ? 'Límite diario'
                : data && data.wallet.tickets < banner.cost_tickets
                  ? 'Sin tickets'
                  : 'Tirar'}
          </button>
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
  )
}
