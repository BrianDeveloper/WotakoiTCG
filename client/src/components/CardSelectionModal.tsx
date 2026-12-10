import { useCallback, useEffect, useMemo, useRef, useState, type FocusEvent, type FormEvent, type KeyboardEvent } from 'react'
import { Filter, LoaderCircle, Search, X } from 'lucide-react'
import { TradingCard, type CardRarity, type TradingCardData } from '../components/cards/TradingCard'
import { apiRequest } from '../lib/api'

type InventoryCard = TradingCardData & {
  userCardId: string
  is_untradeable: boolean
  is_favorite?: boolean
}

type CardSelectionModalProps = {
  token: string
  open: boolean
  onClose: () => void
  onSelect: (card: InventoryCard) => void
  onClear?: () => void
  eligibleCards: InventoryCard[]
  excludeCardIds?: string[]
  untradeableAllowed?: boolean
  title?: string
  clearable?: boolean
}

export function CardSelectionModal({
  token,
  open,
  onClose,
  onSelect,
  onClear,
  eligibleCards: allEligibleCards,
  excludeCardIds = [],
  untradeableAllowed = false,
  title = 'Seleccionar carta',
  clearable = false,
}: CardSelectionModalProps) {
  const [query, setQuery] = useState('')
  const [rarityFilter, setRarityFilter] = useState<CardRarity | 'all'>('all')
  const [seriesFilter, setSeriesFilter] = useState('all')
  const [loading, setLoading] = useState(false)
  const [selectedCard, setSelectedCard] = useState<InventoryCard | null>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)

  const allSeries = useMemo(
    () => [...new Set(allEligibleCards.map((card) => card.series_name))].sort(),
    [allEligibleCards],
  )

  const filteredCards = useMemo(() => {
    return allEligibleCards.filter((card) => {
      if (excludeCardIds.includes(card.userCardId)) return false
      if (!untradeableAllowed && card.is_untradeable) return false
      const matchesQuery =
        card.name.toLowerCase().includes(query.toLowerCase()) ||
        card.series_name.toLowerCase().includes(query.toLowerCase())
      const matchesRarity = rarityFilter === 'all' || card.rarity === rarityFilter
      const matchesSeries = seriesFilter === 'all' || card.series_name === seriesFilter
      return matchesQuery && matchesRarity && matchesSeries
    })
  }, [allEligibleCards, query, rarityFilter, seriesFilter, excludeCardIds, untradeableAllowed])

  const rarityOptions: Array<{ value: CardRarity; label: string }> = [
    { value: 'mythic', label: 'Mítica' },
    { value: 'legendary', label: 'Legendaria' },
    { value: 'epic', label: 'Épica' },
    { value: 'rare', label: 'Rara' },
    { value: 'common', label: 'Común' },
  ]

  const handleSelect = (card: InventoryCard) => {
    setSelectedCard(card)
    setTimeout(() => {
      onSelect(card)
      onClose()
    }, 100)
  }

  useEffect(() => {
    if (open && searchInputRef.current) {
      searchInputRef.current.focus()
    }
    setSelectedCard(null)
  }, [open])

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      onClose()
    }
  }

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-[100] grid place-items-center overflow-y-auto bg-black/80 p-4 backdrop-blur-sm"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
      onKeyDown={handleKeyDown}
      role="dialog"
      aria-modal="true"
      aria-labelledby="card-selection-modal-title"
    >
      <section
        className="my-auto w-full max-w-2xl overflow-hidden rounded-2xl border-2 border-black bg-panel shadow-[0_8px_0_#000]"
      >
        <header className="flex items-center justify-between gap-3 border-b-2 border-black px-4 py-3 sm:px-5">
          <div>
            <p className="text-[9px] font-black uppercase tracking-[0.2em] text-violet-200">{title}</p>
            <h2 className="mt-1 font-display text-xl font-black uppercase" id="card-selection-modal-title">
              Elige una carta
            </h2>
          </div>
          <button
            aria-label="Cerrar selector de cartas"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full border-2 border-black bg-[#0b0d13] text-muted hover:text-white"
            onClick={onClose}
            type="button"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        </header>

        <div className="grid gap-4 p-4 sm:p-5">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="text-[9px] font-black uppercase tracking-wider text-muted flex flex-col gap-1">
              <span>Buscar</span>
              <input
                className="min-h-10 w-full border-2 border-black bg-[#0b0d13] px-2 text-xs font-medium normal-case text-white outline-none focus:border-violet-300"
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Personaje o serie"
                ref={searchInputRef}
                value={query}
              />
            </label>
            <label className="text-[9px] font-black uppercase tracking-wider text-muted flex flex-col gap-1">
              <span>Rareza</span>
              <select
                className="min-h-10 w-full border-2 border-black bg-[#0b0d13] px-2 text-xs font-medium normal-case text-white outline-none focus:border-violet-300"
                onChange={(event) => setRarityFilter(event.target.value as CardRarity | 'all')}
                value={rarityFilter}
              >
                <option value="all">Todas</option>
                {rarityOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-[9px] font-black uppercase tracking-wider text-muted flex flex-col gap-1">
              <span>Serie</span>
              <select
                className="min-h-10 w-full border-2 border-black bg-[#0b0d13] px-2 text-xs font-medium normal-case text-white outline-none focus:border-violet-300"
                onChange={(event) => setSeriesFilter(event.target.value)}
                value={seriesFilter}
              >
                <option value="all">Todas</option>
                {allSeries.map((series) => (
                  <option key={series} value={series}>
                    {series}
                  </option>
                ))}
              </select>
            </label>
            <button
              className="min-h-10 inline-flex items-center justify-center gap-2 rounded-xl border-2 border-black bg-violet-300 px-3 text-xs font-black uppercase text-ink"
              onClick={() => {
                setQuery('')
                setRarityFilter('all')
                setSeriesFilter('all')
              }}
              type="button"
            >
              <Filter aria-hidden="true" className="h-4 w-4" />
              Limpiar filtros
            </button>
          </div>

          <div className="rounded-xl border-2 border-black bg-[#0b0d13]">
            {loading ? (
              <div className="flex items-center justify-center py-10 text-xs font-black uppercase tracking-wider text-muted">
                <LoaderCircle aria-hidden="true" className="h-5 w-5 animate-spin text-violet-200" />
                Cargando cartas...
              </div>
            ) : filteredCards.length === 0 ? (
              <div className="p-8 text-center text-xs text-muted">
                No se encontraron cartas con esos filtros.
              </div>
            ) : (
              <div className="grid gap-3 p-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                {filteredCards.map((card) => {
                  const isSelected = selectedCard?.userCardId === card.userCardId
                  return (
                    <button
                      aria-pressed={isSelected}
                      className={`relative group overflow-hidden rounded-xl border-2 ${isSelected ? 'border-violet-300 bg-[#1a2030]/50' : 'border-black bg-[#0b0d13]'} shadow-[0_3px_0_#000] hover:border-violet-300`}
                      key={card.userCardId}
                      onClick={() => handleSelect(card)}
                      type="button"
                    >
                      <TradingCard card={card} compact display="image" />
                      <div className="absolute inset-0 flex items-end p-2 bg-gradient-to-t from-black/80 via-transparent to-transparent">
                        <span className="text-xs font-black text-white">
                          {card.name}
                        </span>
                      </div>
                      {card.is_untradeable && !untradeableAllowed && (
                        <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-lg border-2 border-black bg-rose-300 px-1.5 py-1 text-[8px] font-black uppercase tracking-wide text-ink shadow-[0_2px_0_#000]">
                          <span className="h-3 w-3 shrink-0" />
                          <span className="truncate">Intransferible</span>
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {selectedCard && (
            <div className="mt-4 border-t-2 border-black pt-3 flex items-center gap-3">
              <div className="relative flex aspect-[2/3] w-20 shrink-0 overflow-hidden rounded-lg border-2 border-black bg-[#121622]">
                {selectedCard.image_url && (
                  <img
                    alt={selectedCard.name}
                    className="h-full w-full object-cover object-top"
                    src={selectedCard.image_url}
                  />
                )}
                <span className="absolute left-1 top-1 inline-flex items-center justify-center rounded border-2 border-black px-1 font-black text-ink shadow-[0_1px_0_#000] bg-slate-300 text-[8px] h-4 min-w-4">
                  {selectedCard.rarity === 'mythic' ? 'UR' : selectedCard.rarity === 'legendary' ? 'SSR' : selectedCard.rarity === 'epic' ? 'SR' : selectedCard.rarity === 'rare' ? 'R' : 'C'}
                </span>
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-bold text-white">{selectedCard.name}</p>
                <p className="truncate text-[9px] text-muted">{selectedCard.series_name}</p>
              </div>
              <button
                className="min-h-8 shrink-0 border-2 border-black bg-panel px-2 text-[9px] font-black uppercase text-rose-200"
                onClick={() => setSelectedCard(null)}
                type="button"
              >
                Cambiar
              </button>
            </div>
          )}
        </div>

        <footer className="border-t-2 border-black px-4 py-3 sm:px-5 flex justify-end gap-2">
          {clearable && selectedCard && (
            <button
              className="min-h-10 rounded-xl border-2 border-black bg-[#0b0d13] px-4 text-xs font-black uppercase text-rose-200"
              onClick={() => {
                onClear?.()
                onClose()
              }}
              type="button"
            >
              Ninguna
            </button>
          )}
          <button
            className="min-h-10 rounded-xl border-2 border-black bg-[#0b0d13] px-4 text-xs font-black uppercase text-muted"
            onClick={onClose}
            type="button"
          >
            Cancelar
          </button>
          <button
            className={`min-h-10 inline-flex items-center justify-center gap-2 rounded-xl border-2 border-black px-4 text-xs font-black uppercase shadow-[0_3px_0_#000] ${
              selectedCard
                ? 'bg-emerald-200 text-ink'
                : 'bg-[#0b0d13] text-muted disabled:opacity-50 disabled:cursor-not-allowed'
            }`}
            disabled={!selectedCard}
            onClick={() => {
              if (selectedCard) {
                onSelect(selectedCard)
                onClose()
              }
            }}
            type="button"
          >
            Usar esta carta
          </button>
        </footer>
      </section>
    </div>
  )
}
