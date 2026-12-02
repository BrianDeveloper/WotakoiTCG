import { useCallback, useEffect, useMemo, useState } from 'react'
import { LoaderCircle, Search, Star } from 'lucide-react'
import { useAuth } from '../../auth/useAuth'
import { TradingCard, type CardRarity, type TradingCardData } from '../../components/cards/TradingCard'
import { useToast } from '../../components/toast/useToast'
import { apiRequest } from '../../lib/api'

type CollectionCard = TradingCardData & {
  userCardId: string
  is_favorite: boolean
  acquired_via: string
  acquired_at: string
}

type CollectionResponse = {
  cards: CollectionCard[]
  total: number
  byRarity: Partial<Record<CardRarity, number>>
}

const rarityOptions: Array<{ value: CardRarity; label: string }> = [
  { value: 'mythic', label: 'Mítica' },
  { value: 'legendary', label: 'Legendaria' },
  { value: 'epic', label: 'Épica' },
  { value: 'rare', label: 'Rara' },
  { value: 'common', label: 'Común' },
]

export function CollectionPage() {
  const { session } = useAuth()
  const showToast = useToast()
  const token = session?.access_token ?? ''
  const [cards, setCards] = useState<CollectionCard[]>([])
  const [byRarity, setByRarity] = useState<CollectionResponse['byRarity']>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [rarity, setRarity] = useState<'all' | CardRarity>('all')
  const [favoritesOnly, setFavoritesOnly] = useState(false)
  const [updatingFavorite, setUpdatingFavorite] = useState<string | null>(null)

  const loadCollection = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const result = await apiRequest<CollectionResponse>('/api/collection', token)
      setCards(result.cards)
      setByRarity(result.byRarity)
    } catch (loadError) {
      console.error('Unable to load collection.', loadError)
      setError(loadError instanceof Error ? loadError.message : 'No se pudo cargar la colección.')
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    void Promise.resolve().then(loadCollection)
  }, [loadCollection])

  const filteredCards = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase()
    return cards.filter((card) => {
      if (rarity !== 'all' && card.rarity !== rarity) return false
      if (favoritesOnly && !card.is_favorite) return false
      if (
        normalizedQuery &&
        !`${card.name} ${card.series_name}`.toLocaleLowerCase().includes(normalizedQuery)
      ) {
        return false
      }
      return true
    })
  }, [cards, favoritesOnly, query, rarity])

  const toggleFavorite = async (card: CollectionCard) => {
    setUpdatingFavorite(card.userCardId)
    try {
      const result = await apiRequest<{ id: string; is_favorite: boolean }>(
        `/api/collection/${card.userCardId}/favorite`,
        token,
        {
          method: 'PATCH',
          body: JSON.stringify({ is_favorite: !card.is_favorite }),
        },
      )
      setCards((current) =>
        current.map((item) =>
          item.userCardId === result.id ? { ...item, is_favorite: result.is_favorite } : item,
        ),
      )
      showToast(result.is_favorite ? 'Carta añadida a favoritos.' : 'Carta retirada de favoritos.')
    } catch (favoriteError) {
      console.error('Unable to update favorite.', favoriteError)
      showToast(favoriteError instanceof Error ? favoriteError.message : 'No se pudo actualizar el favorito.')
    } finally {
      setUpdatingFavorite(null)
    }
  }

  return (
    <div className="mx-auto w-full max-w-7xl">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-2 text-[10px] font-black uppercase tracking-[0.22em] text-violet-200">
            Tu catálogo
          </p>
          <h1 className="font-display text-4xl font-black uppercase sm:text-5xl">Colección</h1>
        </div>
        <span className="border-2 border-black bg-panel px-3 py-2 text-xs font-black text-white shadow-[0_3px_0_#000]">
          {cards.length} cartas
        </span>
      </div>

      <section className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-5">
        {rarityOptions.map((option) => (
          <div className="border-2 border-black bg-panel px-3 py-2" key={option.value}>
            <p className="text-[9px] font-black uppercase tracking-wide text-muted">{option.label}</p>
            <p className="mt-1 font-display text-xl font-black">{byRarity[option.value] ?? 0}</p>
          </div>
        ))}
      </section>

      <section className="mb-5 grid gap-3 border-2 border-black bg-panel p-3 sm:grid-cols-[minmax(0,1fr)_180px_auto]">
        <label className="relative min-w-0">
          <span className="sr-only">Buscar por carta o serie</span>
          <Search aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input
            className="min-h-11 w-full min-w-0 border-2 border-black bg-[#0b0d13] pl-9 pr-3 text-sm text-white outline-none placeholder:text-muted focus:border-violet-300"
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar carta o serie"
            value={query}
          />
        </label>
        <label>
          <span className="sr-only">Filtrar por rareza</span>
          <select
            className="min-h-11 w-full border-2 border-black bg-[#0b0d13] px-3 text-xs font-bold text-white outline-none focus:border-violet-300"
            onChange={(event) => setRarity(event.target.value as 'all' | CardRarity)}
            value={rarity}
          >
            <option value="all">Todas las rarezas</option>
            {rarityOptions.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </label>
        <button
          aria-pressed={favoritesOnly}
          className={`min-h-11 border-2 border-black px-4 text-xs font-black uppercase shadow-[0_3px_0_#000] ${
            favoritesOnly ? 'bg-amber-200 text-ink' : 'bg-[#0b0d13] text-muted'
          }`}
          onClick={() => setFavoritesOnly((current) => !current)}
          type="button"
        >
          Solo favoritas
        </button>
      </section>

      {error && (
        <div className="mb-5 border-2 border-rose-950 bg-rose-950/40 p-4 text-sm text-rose-100">
          <p>{error}</p>
          <button
            className="mt-3 border-2 border-black bg-panel px-3 py-2 text-xs font-bold text-white"
            onClick={() => void loadCollection()}
            type="button"
          >
            Reintentar
          </button>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-xs font-black uppercase tracking-wider text-muted">
          <LoaderCircle aria-hidden="true" className="h-5 w-5 animate-spin text-violet-200" />
          Cargando colección...
        </div>
      ) : filteredCards.length === 0 ? (
        <div className="border-2 border-black bg-panel p-8 text-center shadow-[0_4px_0_#000]">
          <p className="font-display text-lg font-black uppercase">
            {cards.length === 0 ? 'Tu colección está vacía' : 'No hay resultados'}
          </p>
          <p className="mt-2 text-xs leading-5 text-muted">
            {cards.length === 0
              ? 'Realiza una tirada en Inicio para conseguir tu primera carta.'
              : 'Prueba con otros filtros o términos de búsqueda.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-5 lg:grid-cols-4 xl:grid-cols-5">
          {filteredCards.map((card) => (
            <div className="relative mx-auto w-full max-w-[190px]" key={card.userCardId}>
              <TradingCard card={card} compact />
              <button
                aria-label={card.is_favorite ? `Quitar ${card.name} de favoritas` : `Marcar ${card.name} como favorita`}
                aria-pressed={card.is_favorite}
                className={`absolute right-2 top-2 z-10 grid h-8 w-8 place-items-center border-2 border-black shadow-[0_2px_0_#000] disabled:opacity-50 ${
                  card.is_favorite ? 'bg-amber-200 text-ink' : 'bg-[#0b0d13]/90 text-white'
                }`}
                disabled={updatingFavorite === card.userCardId}
                onClick={() => void toggleFavorite(card)}
                type="button"
              >
                {updatingFavorite === card.userCardId ? (
                  <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
                ) : (
                  <Star aria-hidden="true" className={`h-4 w-4 ${card.is_favorite ? 'fill-current' : ''}`} />
                )}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
