import { useCallback, useEffect, useMemo, useState } from 'react'
import { Gavel, LoaderCircle, Timer, X } from 'lucide-react'
import { useAuth } from '../../auth/useAuth'
import { TradingCard, type TradingCardData } from '../../components/cards/TradingCard'
import { useToast } from '../../components/toast/useToast'
import { apiRequest } from '../../lib/api'
import { useHomeData } from '../home/useHomeData'
import { CardSelectionModal } from '../../components/CardSelectionModal'

type Auction = {
  id: string
  seller_id: string
  user_card_id: string
  starting_price: string
  current_bid: string
  buyout_price: string | null
  highest_bidder_id: string | null
  ends_at: string
  card: TradingCardData
  seller: { id: string; handle: string; display_name: string }
}

type InventoryCard = TradingCardData & {
  userCardId: string
  is_favorite: boolean
  acquired_via: string
  acquired_at: string
}

const durationOptions = [
  { seconds: 3600, label: '1 hora' },
  { seconds: 86400, label: '24 horas' },
  { seconds: 259200, label: '3 días' },
  { seconds: 604800, label: '7 días' },
]

export function AuctionPanel({ standalone = false }: { standalone?: boolean }) {
  const { session, user } = useAuth()
  const { refresh: refreshHome } = useHomeData()
  const showToast = useToast()
  const token = session?.access_token ?? ''
  const [auctions, setAuctions] = useState<Auction[]>([])
  const [inventory, setInventory] = useState<InventoryCard[]>([])
  const [startingPrice, setStartingPrice] = useState('')
  const [buyoutPrice, setBuyoutPrice] = useState('')
  const [duration, setDuration] = useState(86400)
  const [selectedCardId, setSelectedCardId] = useState('')
  const [auctionModalOpen, setAuctionModalOpen] = useState(false)
  const [bidAmounts, setBidAmounts] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [actingId, setActingId] = useState<string | null>(null)
  const [error, setError] = useState('')

  const loadAuctions = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [auctionResult, collection] = await Promise.all([
        apiRequest<{ auctions: Auction[] }>('/api/market/auctions', token),
        apiRequest<{ cards: InventoryCard[] }>('/api/collection', token),
      ])
      setAuctions(auctionResult.auctions)
      setInventory(collection.cards)
    } catch (loadError) {
      console.error('Unable to load auctions.', loadError)
      setError(loadError instanceof Error ? loadError.message : 'No se pudieron cargar las subastas.')
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    void Promise.resolve().then(loadAuctions)
  }, [loadAuctions])

  const activeAuctionCardIds = useMemo(
    () => new Set(auctions.map((auction) => auction.user_card_id)),
    [auctions],
  )
  const eligibleInventory = inventory.filter(
    (card) => !card.is_untradeable && !activeAuctionCardIds.has(card.userCardId),
  )
  const validStartingPrice = /^[1-9]\d{0,14}$/.test(startingPrice)
  const validBuyoutPrice = !buyoutPrice || /^[1-9]\d{0,14}$/.test(buyoutPrice)
  const buyoutAboveStart =
    !buyoutPrice || (validStartingPrice && BigInt(buyoutPrice) >= BigInt(startingPrice))

  const createAuction = async () => {
    if (!selectedCardId || !validStartingPrice || !validBuyoutPrice || !buyoutAboveStart) return
    setCreating(true)
    try {
      await apiRequest<{ auctionId: string }>('/api/market/auctions', token, {
        method: 'POST',
        body: JSON.stringify({
          user_card_id: selectedCardId,
          starting_price: startingPrice,
          buyout_price: buyoutPrice || null,
          duration_seconds: duration,
        }),
      })
      showToast('Subasta publicada.')
      setStartingPrice('')
      setBuyoutPrice('')
      setSelectedCardId('')
      await loadAuctions()
    } catch (createError) {
      console.error('Unable to create auction.', createError)
      showToast(createError instanceof Error ? createError.message : 'No se pudo publicar la subasta.')
    } finally {
      setCreating(false)
    }
  }

  const placeBid = async (auction: Auction) => {
    const amount = bidAmounts[auction.id] ?? ''
    if (!/^[1-9]\d{0,14}$/.test(amount)) return
    setActingId(auction.id)
    try {
      const result = await apiRequest<{ status: string }>(
        `/api/market/auctions/${auction.id}/bids`,
        token,
        { method: 'POST', body: JSON.stringify({ amount }) },
      )
      showToast(
        result.status === 'completed'
          ? '¡Ganaste la subasta por compra inmediata!'
          : 'Oferta registrada. Tus monedas quedan reservadas mientras lideres la subasta.',
      )
      setBidAmounts((current) => ({ ...current, [auction.id]: '' }))
      await Promise.all([loadAuctions(), refreshHome()])
    } catch (bidError) {
      console.error('Unable to place auction bid.', bidError)
      showToast(bidError instanceof Error ? bidError.message : 'No se pudo registrar la oferta.')
    } finally {
      setActingId(null)
    }
  }

  const cancelAuction = async (auction: Auction) => {
    setActingId(auction.id)
    try {
      await apiRequest<{ cancelled: boolean }>(`/api/market/auctions/${auction.id}`, token, {
        method: 'DELETE',
      })
      showToast('Subasta retirada.')
      await loadAuctions()
    } catch (cancelError) {
      console.error('Unable to cancel auction.', cancelError)
      showToast(cancelError instanceof Error ? cancelError.message : 'No se pudo retirar la subasta.')
    } finally {
      setActingId(null)
    }
  }

  return (
    <section className={standalone ? '' : 'mt-10 border-t-2 border-black pt-8'}>
      <div className="mb-5">
        <p className="inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-violet-200">
          <Gavel aria-hidden="true" className="h-4 w-4" />
          Mercado entre jugadores
        </p>
        <h2 className="mt-1 font-display text-2xl font-black uppercase">Subastas</h2>
        <p className="mt-1 text-[10px] leading-4 text-muted">
          Las ofertas se reservan al pujar y se devuelven si otra persona supera tu oferta.
        </p>
      </div>

      {error && (
        <div className="mb-4 border-2 border-rose-950 bg-rose-950/40 p-3 text-xs text-rose-100">
          {error}
          <button className="ml-3 underline" onClick={() => void loadAuctions()} type="button">
            Reintentar
          </button>
        </div>
      )}

      <div className="mb-6 border-2 border-black bg-panel p-4 shadow-[0_5px_0_#000] sm:p-5">
        <h3 className="font-display text-lg font-black uppercase">Crear subasta</h3>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <label className="xl:col-span-2">
            <span className="sr-only">Carta para subastar</span>
            <button
              className="min-h-11 w-full min-w-0 border-2 border-black bg-[#0b0d13] px-3 text-xs font-bold text-left text-white disabled:opacity-50 text-left"
              disabled={eligibleInventory.length === 0}
              onClick={() => {
                if (eligibleInventory.length === 0) return
                setAuctionModalOpen(true)
              }}
              type="button"
            >
              {selectedCardId ? (
                <span className="truncate inline-block max-w-[220px]">
                  {eligibleInventory.find((c) => c.userCardId === selectedCardId)?.name ?? 'Carta elegida'}
                  · {eligibleInventory.find((c) => c.userCardId === selectedCardId)?.series_name}
                </span>
              ) : (
                'Elige una carta elegible'
              )}
            </button>
          </label>
          <label>
            <span className="sr-only">Precio inicial en monedas</span>
            <input
              className="min-h-11 w-full min-w-0 border-2 border-black bg-[#0b0d13] px-3 text-sm text-white outline-none placeholder:text-muted focus:border-violet-300"
              inputMode="numeric"
              onChange={(event) => setStartingPrice(event.target.value)}
              placeholder="Precio inicial"
              value={startingPrice}
            />
          </label>
          <label>
            <span className="sr-only">Compra inmediata opcional</span>
            <input
              className="min-h-11 w-full min-w-0 border-2 border-black bg-[#0b0d13] px-3 text-sm text-white outline-none placeholder:text-muted focus:border-violet-300"
              inputMode="numeric"
              onChange={(event) => setBuyoutPrice(event.target.value)}
              placeholder="Compra inmediata"
              value={buyoutPrice}
            />
          </label>
          <label>
            <span className="sr-only">Duración</span>
            <select
              className="min-h-11 w-full min-w-0 border-2 border-black bg-[#0b0d13] px-3 text-xs font-bold text-white outline-none focus:border-violet-300"
              onChange={(event) => setDuration(Number(event.target.value))}
              value={duration}
            >
              {durationOptions.map((option) => (
                <option key={option.seconds} value={option.seconds}>{option.label}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-[9px] leading-4 text-muted">
            {eligibleInventory.length
              ? `${eligibleInventory.length} cartas elegibles; se excluyen las intransferibles y ofertas activas.`
              : 'No tienes cartas disponibles para subastar.'}
            {!buyoutAboveStart && ' La compra inmediata debe ser igual o mayor al precio inicial.'}
          </p>
          <button
            className="inline-flex min-h-10 items-center justify-center gap-2 border-2 border-black bg-emerald-200 px-4 text-xs font-black uppercase text-ink shadow-[0_3px_0_#000] disabled:cursor-not-allowed disabled:opacity-40"
            disabled={!selectedCardId || !validStartingPrice || !validBuyoutPrice || !buyoutAboveStart || creating}
            onClick={() => void createAuction()}
            type="button"
          >
            {creating ? <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" /> : <Gavel aria-hidden="true" className="h-4 w-4" />}
            Publicar
          </button>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-10 text-xs font-black uppercase tracking-wider text-muted">
          <LoaderCircle aria-hidden="true" className="h-5 w-5 animate-spin text-violet-200" />
          Cargando subastas...
        </div>
      ) : auctions.length === 0 ? (
        <div className="border-2 border-black bg-panel p-6 text-center text-xs text-muted">
          No hay subastas activas ahora.
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-5 lg:grid-cols-4 xl:grid-cols-5">
          {auctions.map((auction) => {
            const isMine = auction.seller_id === user?.id
            const currentBid = Number(auction.current_bid)
            const minimumBid = Math.max(Number(auction.starting_price), currentBid + 1)
            const isLeading = auction.highest_bidder_id === user?.id
            const busy = actingId === auction.id
            return (
              <article className="flex min-w-0 flex-col items-center border-2 border-black bg-panel p-2.5 shadow-[0_4px_0_#000] sm:p-3" key={auction.id}>
                <TradingCard card={auction.card} compact />
                <div className="mt-3 w-full min-w-0">
                  <p className="truncate text-[10px] font-bold text-muted">@{auction.seller.handle}</p>
                  <p className="mt-1 text-xs font-black text-amber-100">
                    {currentBid > 0
                      ? `${currentBid.toLocaleString('es-MX')} monedas`
                      : `Desde ${Number(auction.starting_price).toLocaleString('es-MX')}`}
                  </p>
                  {auction.buyout_price && (
                    <p className="mt-1 text-[9px] font-bold text-muted">
                      Compra inmediata: {Number(auction.buyout_price).toLocaleString('es-MX')}
                    </p>
                  )}
                  <p className="mt-1 inline-flex items-center gap-1 text-[9px] text-muted">
                    <Timer aria-hidden="true" className="h-3 w-3" />
                    <time dateTime={auction.ends_at}>{new Date(auction.ends_at).toLocaleString('es-MX')}</time>
                  </p>
                  {isLeading && <p className="mt-1 text-[9px] font-black uppercase text-emerald-200">Tu oferta lidera</p>}
                </div>
                {isMine ? (
                  <button
                    className="mt-3 inline-flex min-h-9 w-full items-center justify-center gap-1 border-2 border-black bg-[#0b0d13] px-2 text-[9px] font-black uppercase text-rose-200 disabled:opacity-40"
                    disabled={busy || auction.highest_bidder_id !== null}
                    onClick={() => void cancelAuction(auction)}
                    type="button"
                  >
                    {busy ? <LoaderCircle aria-hidden="true" className="h-3.5 w-3.5 animate-spin" /> : <X aria-hidden="true" className="h-3.5 w-3.5" />}
                    {auction.highest_bidder_id ? 'Con ofertas' : 'Retirar'}
                  </button>
                ) : (
                  <div className="mt-3 grid w-full gap-2">
                    <input
                      aria-label={`Tu oferta para ${auction.card.name}`}
                      className="min-h-9 w-full min-w-0 border-2 border-black bg-[#0b0d13] px-2 text-xs text-white outline-none placeholder:text-muted focus:border-violet-300"
                      inputMode="numeric"
                      min={minimumBid}
                      onChange={(event) =>
                        setBidAmounts((current) => ({ ...current, [auction.id]: event.target.value }))
                      }
                      placeholder={`Mín. ${minimumBid}`}
                      value={bidAmounts[auction.id] ?? ''}
                    />
                    <button
                      className="min-h-9 w-full border-2 border-black bg-violet-300 px-2 text-[9px] font-black uppercase text-ink disabled:opacity-40"
                      disabled={busy || !/^[1-9]\d{0,14}$/.test(bidAmounts[auction.id] ?? '')}
                      onClick={() => void placeBid(auction)}
                      type="button"
                    >
                      {busy ? 'Procesando...' : 'Ofertar'}
                    </button>
                  </div>
                )}
              </article>
            )
          })}
        </div>
      )}

      {auctionModalOpen && (
        <CardSelectionModal
          token={token}
          open={auctionModalOpen}
          onClose={() => setAuctionModalOpen(false)}
          onSelect={(card) => {
            setSelectedCardId(card.userCardId)
            setAuctionModalOpen(false)
          }}
          eligibleCards={eligibleInventory.map((card) => ({
            ...card,
            userCardId: card.userCardId,
          }))}
          excludeCardIds={[selectedCardId]}
          untradeableAllowed={false}
          title="Subastar carta"
        />
      )}
    </section>
  )
}
