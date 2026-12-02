import { useCallback, useEffect, useMemo, useState } from 'react'
import { BarChart3, Heart, Layers3, LoaderCircle, RefreshCw, Search, Star } from 'lucide-react'
import { Link } from 'react-router-dom'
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

type CollectionTab = 'collection' | 'favorites' | 'stats'
type InventoryFilter = 'all' | 'tradeable' | 'untradeable' | 'duplicates'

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
  const [activeTab, setActiveTab] = useState<CollectionTab>('collection')
  const [inventoryFilter, setInventoryFilter] = useState<InventoryFilter>('all')
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'name' | 'series' | 'rarity'>('newest')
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

  const duplicateCardIds = useMemo(() => {
    const counts = new Map<string, number>()
    for (const card of cards) counts.set(card.id, (counts.get(card.id) ?? 0) + 1)
    return new Set([...counts].filter(([, count]) => count > 1).map(([id]) => id))
  }, [cards])

  const filteredCards = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase()
    const filtered = cards.filter((card) => {
      if (rarity !== 'all' && card.rarity !== rarity) return false
      if (activeTab === 'favorites' && !card.is_favorite) return false
      if (inventoryFilter === 'tradeable' && card.is_untradeable) return false
      if (inventoryFilter === 'untradeable' && !card.is_untradeable) return false
      if (inventoryFilter === 'duplicates' && !duplicateCardIds.has(card.id)) return false
      if (
        normalizedQuery &&
        !`${card.name} ${card.series_name}`.toLocaleLowerCase().includes(normalizedQuery)
      ) {
        return false
      }
      return true
    })
    return filtered.sort((first, second) => {
      if (sortBy === 'name') return first.name.localeCompare(second.name, 'es')
      if (sortBy === 'series') return first.series_name.localeCompare(second.series_name, 'es')
      if (sortBy === 'rarity') return rarityOptions.findIndex((item) => item.value === first.rarity)
        - rarityOptions.findIndex((item) => item.value === second.rarity)
      const dateDifference = Date.parse(second.acquired_at) - Date.parse(first.acquired_at)
      return sortBy === 'newest' ? dateDifference : -dateDifference
    })
  }, [activeTab, cards, duplicateCardIds, inventoryFilter, query, rarity, sortBy])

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
        <span className="rounded-xl border-2 border-black bg-panel px-3 py-2 text-xs font-black text-white shadow-[0_3px_0_#000]">
          {cards.length} cartas
        </span>
      </div>

      <nav aria-label="Secciones de colección" className="mb-5 flex flex-wrap gap-2 rounded-2xl border-2 border-black bg-panel p-2 shadow-[0_4px_0_#000]">
        {([
          { id: 'collection', label: 'Colección', Icon: Layers3 },
          { id: 'favorites', label: 'Favoritas', Icon: Heart },
          { id: 'stats', label: 'Stats', Icon: BarChart3 },
        ] as const).map(({ id, label, Icon }) => (
          <button
            aria-current={activeTab === id ? 'page' : undefined}
            className={`inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-xl border-2 border-black px-3 text-xs font-black uppercase shadow-[0_2px_0_#000] sm:flex-none ${
              activeTab === id ? 'bg-violet-300 text-ink' : 'bg-[#0b0d13] text-muted hover:text-white'
            }`}
            key={id}
            onClick={() => setActiveTab(id)}
            type="button"
          >
            <Icon aria-hidden="true" className="h-4 w-4" />
            {label}
          </button>
        ))}
        <Link
          className="inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-xl border-2 border-black bg-[#0b0d13] px-3 text-xs font-black uppercase text-muted shadow-[0_2px_0_#000] hover:text-white sm:flex-none"
          to="/profile?section=friends"
        >
          Amigos
        </Link>
      </nav>

      {activeTab === 'stats' && (
        <section aria-label="Estadísticas de colección" className="mb-5 grid grid-cols-2 gap-2 rounded-2xl border-2 border-black bg-panel p-3 shadow-[0_4px_0_#000] sm:grid-cols-4 lg:grid-cols-7">
          {rarityOptions.map((option) => (
            <div className="rounded-xl border-2 border-black bg-[#0e1119] px-3 py-3" key={option.value}>
              <p className="text-[9px] font-black uppercase tracking-wide text-muted">{option.label}</p>
              <p className="mt-1 font-display text-xl font-black">{byRarity[option.value] ?? 0}</p>
            </div>
          ))}
          <div className="rounded-xl border-2 border-black bg-[#0e1119] px-3 py-3">
            <p className="text-[9px] font-black uppercase tracking-wide text-muted">Total</p>
            <p className="mt-1 font-display text-xl font-black">{cards.length}</p>
          </div>
          <div className="rounded-xl border-2 border-black bg-[#0e1119] px-3 py-3">
            <p className="text-[9px] font-black uppercase tracking-wide text-muted">Cartas duplicadas</p>
            <p className="mt-1 font-display text-xl font-black">
              {cards.filter((card) => duplicateCardIds.has(card.id)).length}
            </p>
          </div>
        </section>
      )}

      {activeTab !== 'stats' && (
        <section className="mb-5 grid gap-3 rounded-2xl border-2 border-black bg-panel p-3 shadow-[0_4px_0_#000]">
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
            <label className="relative min-w-0">
              <span className="sr-only">Buscar por carta o serie</span>
              <Search aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <input
                className="min-h-11 w-full min-w-0 rounded-xl border-2 border-black bg-[#0b0d13] pl-9 pr-3 text-sm text-white outline-none placeholder:text-muted focus:border-violet-300"
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Buscar personaje o serie"
                value={query}
              />
            </label>
            <button
              aria-label="Actualizar colección"
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border-2 border-black bg-[#0b0d13] px-4 text-xs font-black uppercase text-white shadow-[0_2px_0_#000] disabled:opacity-50"
              disabled={loading}
              onClick={() => void loadCollection()}
              type="button"
            >
              <RefreshCw aria-hidden="true" className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              Actualizar
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <label>
              <span className="sr-only">Filtrar por rareza</span>
              <select
                className="min-h-11 w-full rounded-xl border-2 border-black bg-[#0b0d13] px-3 text-xs font-bold text-white outline-none focus:border-violet-300"
                onChange={(event) => setRarity(event.target.value as 'all' | CardRarity)}
                value={rarity}
              >
                <option value="all">Todas las rarezas</option>
                {rarityOptions.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </label>
            <label>
              <span className="sr-only">Filtrar por estado transferible</span>
              <select
                className="min-h-11 w-full rounded-xl border-2 border-black bg-[#0b0d13] px-3 text-xs font-bold text-white outline-none focus:border-violet-300"
                onChange={(event) => setInventoryFilter(event.target.value as InventoryFilter)}
                value={inventoryFilter}
              >
                <option value="all">Todo el inventario</option>
                <option value="tradeable">Intercambiables</option>
                <option value="untradeable">Intransferibles</option>
                <option value="duplicates">Duplicados</option>
              </select>
            </label>
            <label>
              <span className="sr-only">Ordenar colección</span>
              <select
                className="min-h-11 w-full rounded-xl border-2 border-black bg-[#0b0d13] px-3 text-xs font-bold text-white outline-none focus:border-violet-300"
                onChange={(event) => setSortBy(event.target.value as typeof sortBy)}
                value={sortBy}
              >
                <option value="newest">Más recientes</option>
                <option value="oldest">Más antiguas</option>
                <option value="name">Nombre A-Z</option>
                <option value="series">Serie A-Z</option>
                <option value="rarity">Rareza</option>
              </select>
            </label>
          </div>
          <p aria-live="polite" className="text-[10px] font-bold text-muted">
            {filteredCards.length} de {cards.length} carta(s)
          </p>
        </section>
      )}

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

      {activeTab === 'stats' ? null : loading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-xs font-black uppercase tracking-wider text-muted">
          <LoaderCircle aria-hidden="true" className="h-5 w-5 animate-spin text-violet-200" />
          Cargando colección...
        </div>
      ) : filteredCards.length === 0 ? (
        <div className="rounded-2xl border-2 border-black bg-panel p-8 text-center shadow-[0_4px_0_#000]">
          <p className="font-display text-lg font-black uppercase">
            {activeTab === 'favorites'
              ? 'Aún no tienes favoritas'
              : cards.length === 0 ? 'Tu colección está vacía' : 'No hay resultados'}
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
                className={`absolute right-2 top-2 z-10 grid h-8 w-8 place-items-center rounded-lg border-2 border-black shadow-[0_2px_0_#000] disabled:opacity-50 ${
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
