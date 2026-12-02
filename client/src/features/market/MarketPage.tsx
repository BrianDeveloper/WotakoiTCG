import { useCallback, useEffect, useMemo, useState } from 'react'
import { Coins, LoaderCircle, Store, Tag, X } from 'lucide-react'
import { useAuth } from '../../auth/useAuth'
import { TradingCard, type TradingCardData } from '../../components/cards/TradingCard'
import { useToast } from '../../components/toast/useToast'
import { apiRequest } from '../../lib/api'
import { useHomeData } from '../home/useHomeData'
import { AuctionPanel } from './AuctionPanel'

type MarketListing = {
  id: string
  seller_id: string
  user_card_id: string
  price_coins: string
  created_at: string
  card: TradingCardData
  seller: { id: string; handle: string; display_name: string }
}

type InventoryCard = TradingCardData & {
  userCardId: string
  is_favorite: boolean
  acquired_via: string
  acquired_at: string
}

export function MarketPage() {
  const { session, user } = useAuth()
  const { data: homeData, refresh: refreshHome } = useHomeData()
  const showToast = useToast()
  const token = session?.access_token ?? ''
  const [listings, setListings] = useState<MarketListing[]>([])
  const [inventory, setInventory] = useState<InventoryCard[]>([])
  const [selectedCardId, setSelectedCardId] = useState('')
  const [priceCoins, setPriceCoins] = useState('')
  const [loading, setLoading] = useState(true)
  const [actingId, setActingId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState('')

  const loadMarket = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [market, collection] = await Promise.all([
        apiRequest<{ listings: MarketListing[] }>('/api/market/listings', token),
        apiRequest<{ cards: InventoryCard[] }>('/api/collection', token),
      ])
      setListings(market.listings)
      setInventory(collection.cards)
    } catch (loadError) {
      console.error('Unable to load marketplace.', loadError)
      setError(loadError instanceof Error ? loadError.message : 'No se pudo cargar el mercado.')
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    void Promise.resolve().then(loadMarket)
  }, [loadMarket])

  const activeUserCardIds = useMemo(
    () => new Set(listings.map((listing) => listing.user_card_id)),
    [listings],
  )
  const eligibleInventory = inventory.filter(
    (card) => !card.is_untradeable && !activeUserCardIds.has(card.userCardId),
  )
  const validPrice = /^[1-9]\d{0,14}$/.test(priceCoins)

  const createListing = async () => {
    if (!selectedCardId || !validPrice) return
    setCreating(true)
    try {
      await apiRequest<{ listingId: string }>('/api/market/listings', token, {
        method: 'POST',
        body: JSON.stringify({ user_card_id: selectedCardId, price_coins: priceCoins }),
      })
      showToast('Carta publicada en el mercado.')
      setSelectedCardId('')
      setPriceCoins('')
      await loadMarket()
    } catch (createError) {
      console.error('Unable to create market listing.', createError)
      showToast(createError instanceof Error ? createError.message : 'No se pudo publicar la carta.')
    } finally {
      setCreating(false)
    }
  }

  const buyListing = async (listing: MarketListing) => {
    setActingId(listing.id)
    try {
      const result = await apiRequest<{ purchase: { coins_paid: string } }>(
        `/api/market/listings/${listing.id}/buy`,
        token,
        { method: 'POST' },
      )
      showToast(`Compra completada por ${Number(result.purchase.coins_paid).toLocaleString('es-MX')} monedas.`)
      await loadMarket()
      await refreshHome()
    } catch (buyError) {
      console.error('Unable to buy market listing.', buyError)
      showToast(buyError instanceof Error ? buyError.message : 'No se pudo completar la compra.')
    } finally {
      setActingId(null)
    }
  }

  const cancelListing = async (listing: MarketListing) => {
    setActingId(listing.id)
    try {
      await apiRequest<{ cancelled: boolean }>(`/api/market/listings/${listing.id}`, token, {
        method: 'DELETE',
      })
      showToast('Publicación retirada.')
      await loadMarket()
    } catch (cancelError) {
      console.error('Unable to cancel market listing.', cancelError)
      showToast(cancelError instanceof Error ? cancelError.message : 'No se pudo retirar la publicación.')
    } finally {
      setActingId(null)
    }
  }

  const myListings = listings.filter((listing) => listing.seller_id === user?.id)

  return (
    <div className="mx-auto w-full max-w-7xl">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-2 inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.22em] text-violet-200">
            <Store aria-hidden="true" className="h-4 w-4" />
            Intercambio entre jugadores
          </p>
          <h1 className="font-display text-4xl font-black uppercase sm:text-5xl">Mercado</h1>
        </div>
        <span className="inline-flex items-center gap-2 border-2 border-black bg-panel px-3 py-2 text-xs font-black text-white shadow-[0_3px_0_#000]">
          <Coins aria-hidden="true" className="h-4 w-4 text-amber-200" />
          {Number(homeData?.wallet.coins ?? 0).toLocaleString('es-MX')} monedas
        </span>
      </div>

      <section className="mb-7 border-2 border-black bg-panel p-4 shadow-[0_5px_0_#000] sm:p-5">
        <div className="mb-4 flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center border-2 border-black bg-[#202538] text-emerald-200">
            <Tag aria-hidden="true" className="h-4 w-4" />
          </span>
          <div>
            <h2 className="font-display text-lg font-black uppercase">Publicar una carta</h2>
            <p className="mt-1 text-[10px] text-muted">Tú defines el precio. Las cartas intransferibles no se pueden vender.</p>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_180px_auto]">
          <label>
            <span className="sr-only">Carta para publicar</span>
            <select
              className="min-h-11 w-full min-w-0 border-2 border-black bg-[#0b0d13] px-3 text-xs font-bold text-white outline-none focus:border-violet-300"
              onChange={(event) => setSelectedCardId(event.target.value)}
              value={selectedCardId}
            >
              <option value="">Elige una carta elegible</option>
              {eligibleInventory.map((card) => (
                <option key={card.userCardId} value={card.userCardId}>
                  {card.name} · {card.series_name} · {card.rarity}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="sr-only">Precio en monedas</span>
            <input
              className="min-h-11 w-full min-w-0 border-2 border-black bg-[#0b0d13] px-3 text-sm text-white outline-none placeholder:text-muted focus:border-violet-300"
              inputMode="numeric"
              onChange={(event) => setPriceCoins(event.target.value)}
              placeholder="Precio en monedas"
              value={priceCoins}
            />
          </label>
          <button
            className="inline-flex min-h-11 items-center justify-center gap-2 border-2 border-black bg-emerald-200 px-4 text-xs font-black uppercase text-ink shadow-[0_3px_0_#000] disabled:cursor-not-allowed disabled:opacity-40"
            disabled={!selectedCardId || !validPrice || creating}
            onClick={() => void createListing()}
            type="button"
          >
            {creating ? <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" /> : <Tag aria-hidden="true" className="h-4 w-4" />}
            Publicar
          </button>
        </div>
        {eligibleInventory.length === 0 && (
          <p className="mt-3 text-[10px] leading-4 text-muted">
            No tienes cartas elegibles disponibles. Las cartas listadas o marcadas como intransferibles se excluyen.
          </p>
        )}
      </section>

      {error && (
        <div className="mb-5 border-2 border-rose-950 bg-rose-950/40 p-4 text-sm text-rose-100">
          <p>{error}</p>
          <button
            className="mt-3 border-2 border-black bg-panel px-3 py-2 text-xs font-bold text-white"
            onClick={() => void loadMarket()}
            type="button"
          >
            Reintentar
          </button>
        </div>
      )}

      <div className="mb-4 flex items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-muted">Ofertas activas</p>
          <h2 className="mt-1 font-display text-2xl font-black uppercase">Cartas disponibles</h2>
        </div>
        <span className="text-xs font-bold text-muted">{listings.length} / 100</span>
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-xs font-black uppercase tracking-wider text-muted">
          <LoaderCircle aria-hidden="true" className="h-5 w-5 animate-spin text-violet-200" />
          Cargando mercado...
        </div>
      ) : listings.length === 0 ? (
        <div className="border-2 border-black bg-panel p-8 text-center shadow-[0_4px_0_#000]">
          <p className="font-display text-lg font-black uppercase">Aún no hay publicaciones</p>
          <p className="mt-2 text-xs text-muted">Vuelve pronto o publica una carta de tu colección.</p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-5 lg:grid-cols-4 xl:grid-cols-5">
          {listings.map((listing) => {
            const isMine = listing.seller_id === user?.id
            const busy = actingId === listing.id
            return (
              <article className="flex min-w-0 flex-col items-center border-2 border-black bg-panel p-2.5 shadow-[0_4px_0_#000] sm:p-3" key={listing.id}>
                <TradingCard card={listing.card} compact />
                <div className="mt-3 w-full min-w-0">
                  <p className="truncate text-[10px] font-bold text-muted">
                    @{listing.seller.handle}
                  </p>
                  <p className="mt-1 truncate text-sm font-black text-amber-100">
                    {Number(listing.price_coins).toLocaleString('es-MX')} monedas
                  </p>
                </div>
                {isMine ? (
                  <button
                    className="mt-3 inline-flex min-h-9 w-full items-center justify-center gap-1 border-2 border-black bg-[#0b0d13] px-2 text-[9px] font-black uppercase text-rose-200 disabled:opacity-50"
                    disabled={busy}
                    onClick={() => void cancelListing(listing)}
                    type="button"
                  >
                    {busy ? <LoaderCircle aria-hidden="true" className="h-3.5 w-3.5 animate-spin" /> : <X aria-hidden="true" className="h-3.5 w-3.5" />}
                    Retirar
                  </button>
                ) : (
                  <button
                    className="mt-3 min-h-9 w-full border-2 border-black bg-violet-300 px-2 text-[9px] font-black uppercase text-ink disabled:opacity-50"
                    disabled={busy || (homeData?.wallet.coins ?? 0) < Number(listing.price_coins)}
                    onClick={() => void buyListing(listing)}
                    type="button"
                  >
                    {busy ? 'Comprando...' : (homeData?.wallet.coins ?? 0) < Number(listing.price_coins) ? 'Saldo insuficiente' : 'Comprar'}
                  </button>
                )}
              </article>
            )
          })}
        </div>
      )}

      {myListings.length > 0 && (
        <p className="mt-6 text-[10px] leading-5 text-muted">
          Tienes {myListings.length} publicación{myListings.length === 1 ? '' : 'es'} activa{myListings.length === 1 ? '' : 's'} en el mercado.
        </p>
      )}
      <AuctionPanel />
    </div>
  )
}
