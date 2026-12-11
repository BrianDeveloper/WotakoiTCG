import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  ArrowLeft,
  Award,
  BarChart3,
  BookOpen,
  Layers3,
  LoaderCircle,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import { useAuth } from '../../auth/useAuth'
import { TradingCard, type CardRarity, type TradingCardData } from '../../components/cards/TradingCard'
import { useToast } from '../../components/toast/useToast'
import { apiRequest } from '../../lib/api'
import { SocialPanel } from '../profile/SocialPanel'

type CollectionCard = TradingCardData & {
  userCardId: string
  is_favorite: boolean
  acquired_via: string
  acquired_at: string
}

type GroupedCollectionCard = {
  card: CollectionCard
  copies: CollectionCard[]
  count: number
  isFavorite: boolean
  newestAcquiredAt: number
  oldestAcquiredAt: number
}

type CollectionResponse = {
  cards: CollectionCard[]
  total: number
  byRarity: Partial<Record<CardRarity, number>>
  catalogSeriesCounts?: Record<string, number>
}

type CustomAlbum = {
  id: string
  name: string
  description: string
  cardIds: string[]
  createdAt: string
  updatedAt: string
}

type ProfileItem = {
  id: string
  itemType: 'title' | 'avatar_frame' | 'card_frame'
  name: string
  description: string
  displayText: string | null
  imageUrl: string | null
  color: string
  isActive: boolean
  isEquipped: boolean
  acquiredAt: string
  acquiredVia: string
}

type EquippedItem = {
  itemType: 'title' | 'avatar_frame' | 'card_frame'
  itemId: string
  name: string
  displayText: string | null
  imageUrl: string | null
  color: string
}

type CollectionTab = 'showcase' | 'stats' | 'collection' | 'albums' | 'inventory' | 'friends'
type InventoryFilter = 'all' | 'tradeable' | 'untradeable' | 'duplicates' | 'favorites'
type SortOption = 'newest' | 'oldest' | 'name' | 'series' | 'rarity' | 'copies'

type ActiveAlbumView =
  | null
  | { kind: 'franchise'; seriesName: string }
  | { kind: 'custom'; albumId: string }

const rarityOptions: Array<{ value: CardRarity; label: string; short: string; pillClass: string }> = [
  { value: 'common', label: 'Común', short: 'C', pillClass: 'bg-slate-300 text-ink' },
  { value: 'rare', label: 'Rara', short: 'R', pillClass: 'bg-sky-300 text-ink' },
  { value: 'epic', label: 'Épica', short: 'SR', pillClass: 'bg-[#c4b5fd] text-ink' },
  { value: 'legendary', label: 'Legendaria', short: 'SSR', pillClass: 'bg-amber-300 text-ink' },
  { value: 'mythic', label: 'Mítica', short: 'UR', pillClass: 'bg-rose-300 text-ink' },
]

const rarityRank: Record<CardRarity, number> = {
  mythic: 0,
  legendary: 1,
  epic: 2,
  rare: 3,
  common: 4,
}

export function CollectionPage() {
  const { session, user } = useAuth()
  const showToast = useToast()
  const token = session?.access_token ?? ''
  const [cards, setCards] = useState<CollectionCard[]>([])
  const [byRarity, setByRarity] = useState<CollectionResponse['byRarity']>({})
  const [catalogSeriesCounts, setCatalogSeriesCounts] = useState<Record<string, number>>({})
  const [albums, setAlbums] = useState<CustomAlbum[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  // Inventory state
  const [inventoryItems, setInventoryItems] = useState<ProfileItem[]>([])
  const [equippedItems, setEquippedItems] = useState<EquippedItem[]>([])
  const [equipping, setEquipping] = useState<string | null>(null)

  // Navigation
  const [activeTab, setActiveTab] = useState<CollectionTab>('collection')
  const [activeAlbumView, setActiveAlbumView] = useState<ActiveAlbumView>(null)

  // Lumina-style Filters
  const [query, setQuery] = useState('')
  const [seriesQuery, setSeriesQuery] = useState('')
  const [selectedSeries, setSelectedSeries] = useState('all')
  const [selectedRarities, setSelectedRarities] = useState<Set<CardRarity>>(new Set())
  const [inventoryFilter, setInventoryFilter] = useState<InventoryFilter>('all')
  const [sortBy, setSortBy] = useState<SortOption>('newest')

  // Álbumes filters
  const [albumStatusFilter, setAlbumStatusFilter] = useState<'all' | 'in_progress' | 'completed'>('all')
  const [albumSortBy, setAlbumSortBy] = useState<'pct' | 'name'>('pct')

  const [updatingFavorite, setUpdatingFavorite] = useState<string | null>(null)

  // Custom album modal state
  const [albumModalOpen, setAlbumModalOpen] = useState(false)
  const [editingAlbumId, setEditingAlbumId] = useState<string | null>(null)
  const [albumName, setAlbumName] = useState('')
  const [albumDescription, setAlbumDescription] = useState('')
  const [albumCardIds, setAlbumCardIds] = useState<string[]>([])
  const [albumPickerQuery, setAlbumPickerQuery] = useState('')
  const [savingAlbum, setSavingAlbum] = useState(false)

  const loadCollection = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [collectionRes, albumsRes, itemsRes, equippedRes] = await Promise.all([
        apiRequest<CollectionResponse>('/api/collection', token),
        apiRequest<{ albums: CustomAlbum[] }>('/api/collection/albums', token),
        apiRequest<{ items: ProfileItem[] }>('/api/inventory/items', token),
        apiRequest<{ equipped: EquippedItem[] }>('/api/inventory/equipped', token),
      ])
      setCards(collectionRes.cards)
      setByRarity(collectionRes.byRarity)
      setCatalogSeriesCounts(collectionRes.catalogSeriesCounts ?? {})
      setAlbums(albumsRes.albums)
      setInventoryItems(itemsRes.items)
      setEquippedItems(equippedRes.equipped)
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

  const groupedCards = useMemo<GroupedCollectionCard[]>(() => {
    const groups = new Map<string, CollectionCard[]>()
    for (const card of cards) {
      const existing = groups.get(card.id)
      if (existing) existing.push(card)
      else groups.set(card.id, [card])
    }

    return Array.from(groups.values()).map((copies) => {
      const favoriteCopy = copies.find((copy) => copy.is_favorite)
      const primary = favoriteCopy ?? copies[0]
      const timestamps = copies.map((copy) => Date.parse(copy.acquired_at) || 0)
      return {
        card: primary,
        copies,
        count: copies.length,
        isFavorite: copies.some((copy) => copy.is_favorite),
        newestAcquiredAt: Math.max(...timestamps),
        oldestAcquiredAt: Math.min(...timestamps),
      }
    })
  }, [cards])

  const groupedById = useMemo(
    () => new Map(groupedCards.map((group) => [group.card.id, group])),
    [groupedCards],
  )

  const seriesOptions = useMemo(() => {
    const counts = new Map<string, number>()
    for (const group of groupedCards) {
      const series = group.card.series_name.trim()
      if (series) counts.set(series, (counts.get(series) ?? 0) + 1)
    }
    return [...counts.entries()]
      .sort((a, b) => a[0].localeCompare(b[0], 'es'))
      .map(([series, ownedUnique]) => ({
        series,
        ownedUnique,
        catalogTotal: catalogSeriesCounts[series] ?? ownedUnique,
      }))
  }, [catalogSeriesCounts, groupedCards])

  const filteredCards = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase()
    const normalizedSeriesQuery = seriesQuery.trim().toLocaleLowerCase()
    const filtered = groupedCards.filter((group) => {
      const { card } = group
      if (selectedRarities.size > 0 && !selectedRarities.has(card.rarity)) return false
      if (selectedSeries !== 'all' && card.series_name.trim() !== selectedSeries) return false
      if (inventoryFilter === 'tradeable' && card.is_untradeable) return false
      if (inventoryFilter === 'untradeable' && !card.is_untradeable) return false
      if (inventoryFilter === 'duplicates' && group.count <= 1) return false
      if (inventoryFilter === 'favorites' && !group.isFavorite) return false
      if (normalizedQuery && !card.name.toLocaleLowerCase().includes(normalizedQuery)) return false
      if (normalizedSeriesQuery && !card.series_name.toLocaleLowerCase().includes(normalizedSeriesQuery)) return false
      return true
    })
    return filtered.sort((first, second) => {
      if (sortBy === 'name') return first.card.name.localeCompare(second.card.name, 'es')
      if (sortBy === 'series') return first.card.series_name.localeCompare(second.card.series_name, 'es')
      if (sortBy === 'rarity') return rarityRank[first.card.rarity] - rarityRank[second.card.rarity]
      if (sortBy === 'copies') return second.count - first.count
      return sortBy === 'newest'
        ? second.newestAcquiredAt - first.newestAcquiredAt
        : first.oldestAcquiredAt - second.oldestAcquiredAt
    })
  }, [groupedCards, inventoryFilter, query, selectedRarities, selectedSeries, seriesQuery, sortBy])

  const showcaseFavorites = useMemo(
    () => groupedCards.filter((group) => group.isFavorite),
    [groupedCards],
  )

  const showcaseTopCards = useMemo(
    () =>
      [...groupedCards]
        .sort((a, b) => {
          const diff = rarityRank[a.card.rarity] - rarityRank[b.card.rarity]
          return diff !== 0 ? diff : b.newestAcquiredAt - a.newestAcquiredAt
        })
        .slice(0, 10),
    [groupedCards],
  )

  const franchiseAlbums = useMemo(() => {
    const bySeries = new Map<string, GroupedCollectionCard[]>()
    for (const group of groupedCards) {
      const series = group.card.series_name.trim() || 'Otras'
      const list = bySeries.get(series) ?? []
      list.push(group)
      bySeries.set(series, list)
    }
    let albums = [...bySeries.entries()]
      .map(([series, groups]) => {
        const sorted = [...groups].sort((a, b) => rarityRank[a.card.rarity] - rarityRank[b.card.rarity])
        const cover = sorted.find((item) => item.card.image_url)?.card.image_url ?? null
        const catalogTotal = catalogSeriesCounts[series] ?? groups.length
        const pct = Math.min(100, Math.round((groups.length / catalogTotal) * 100))
        return {
          series,
          groups: sorted,
          ownedUnique: groups.length,
          totalCopies: groups.reduce((sum, item) => sum + item.count, 0),
          catalogTotal: Math.max(catalogTotal, groups.length),
          cover,
          pct,
        }
      })

    // Filter by completion status
    if (albumStatusFilter === 'in_progress') {
      albums = albums.filter((a) => a.pct > 0 && a.pct < 100)
    } else if (albumStatusFilter === 'completed') {
      albums = albums.filter((a) => a.pct >= 100)
    }

    // Sort
    if (albumSortBy === 'name') {
      albums.sort((a, b) => a.series.localeCompare(b.series, 'es'))
    } else {
      albums.sort((a, b) => b.pct - a.pct || a.series.localeCompare(b.series, 'es'))
    }

    return albums
  }, [catalogSeriesCounts, groupedCards, albumStatusFilter, albumSortBy])

  const toggleRarityFilter = (rarity: CardRarity) => {
    setSelectedRarities((current) => {
      const next = new Set(current)
      if (next.has(rarity)) next.delete(rarity)
      else next.add(rarity)
      return next
    })
  }

  const clearFilters = () => {
    setQuery('')
    setSeriesQuery('')
    setSelectedSeries('all')
    setSelectedRarities(new Set())
    setInventoryFilter('all')
    setSortBy('newest')
  }

  const toggleFavorite = async (group: GroupedCollectionCard) => {
    const nextFavorite = !group.isFavorite
    const targets = nextFavorite
      ? [group.card]
      : group.copies.filter((copy) => copy.is_favorite)
    if (targets.length === 0) return

    setUpdatingFavorite(group.card.id)
    try {
      const results = await Promise.all(
        targets.map((target) =>
          apiRequest<{ id: string; is_favorite: boolean }>(
            `/api/collection/${target.userCardId}/favorite`,
            token,
            {
              method: 'PATCH',
              body: JSON.stringify({ is_favorite: nextFavorite }),
            },
          ),
        ),
      )
      const updates = new Map(results.map((result) => [result.id, result.is_favorite]))
      setCards((current) =>
        current.map((item) =>
          updates.has(item.userCardId) ? { ...item, is_favorite: updates.get(item.userCardId)! } : item,
        ),
      )
      showToast(nextFavorite ? 'Carta añadida a favoritas.' : 'Carta retirada de favoritas.')
    } catch (favoriteError) {
      console.error('Unable to update favorite.', favoriteError)
      showToast(favoriteError instanceof Error ? favoriteError.message : 'No se pudo actualizar el favorito.')
    } finally {
      setUpdatingFavorite(null)
    }
  }

  const equipItem = async (item: ProfileItem) => {
    setEquipping(item.id)
    try {
      await apiRequest<{ equipped: boolean }>('/api/inventory/equip', token, {
        method: 'PATCH',
        body: JSON.stringify({ item_type: item.itemType, item_id: item.id }),
      })
      setInventoryItems((current) =>
        current.map((i) =>
          i.id === item.id ? { ...i, isEquipped: true } : i,
        ),
      )
      setEquippedItems((current) => {
        const existing = current.find((e) => e.itemType === item.itemType)
        if (existing) {
          return current.map((e) =>
            e.itemType === item.itemType
              ? { ...e, itemId: item.id, name: item.name, displayText: item.displayText, imageUrl: item.imageUrl, color: item.color }
              : e,
          )
        }
        return [...current, {
          itemType: item.itemType,
          itemId: item.id,
          name: item.name,
          displayText: item.displayText,
          imageUrl: item.imageUrl,
          color: item.color,
        }]
      })
      showToast(item.itemType === 'title' ? `Título equipado: ${item.displayText ?? item.name}` : 'Ítem equipado.')
    } catch (equipError) {
      console.error('Unable to equip item.', equipError)
      showToast(equipError instanceof Error ? equipError.message : 'No se pudo equipar el ítem.')
    } finally {
      setEquipping(null)
    }
  }

  const unequipItem = async (itemType: 'title' | 'avatar_frame' | 'card_frame') => {
    setEquipping(itemType)
    try {
      await apiRequest<{ unequipped: boolean }>('/api/inventory/unequip', token, {
        method: 'PATCH',
        body: JSON.stringify({ item_type: itemType }),
      })
      setInventoryItems((current) =>
        current.map((i) => (i.itemType === itemType ? { ...i, isEquipped: false } : i)),
      )
      setEquippedItems((current) => current.filter((e) => e.itemType !== itemType))
      showToast('Ítem desequipado.')
    } catch (unequipError) {
      console.error('Unable to unequip item.', unequipError)
      showToast(unequipError instanceof Error ? unequipError.message : 'No se pudo desequipar el ítem.')
    } finally {
      setEquipping(null)
    }
  }

  const openCreateAlbumModal = () => {
    setEditingAlbumId(null)
    setAlbumName('')
    setAlbumDescription('')
    setAlbumCardIds([])
    setAlbumPickerQuery('')
    setAlbumModalOpen(true)
  }

  const openEditAlbumModal = (album: CustomAlbum) => {
    setEditingAlbumId(album.id)
    setAlbumName(album.name)
    setAlbumDescription(album.description)
    setAlbumCardIds(album.cardIds)
    setAlbumPickerQuery('')
    setAlbumModalOpen(true)
  }

  const saveCustomAlbum = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!albumName.trim()) return
    setSavingAlbum(true)
    try {
      const payload = {
        name: albumName.trim(),
        description: albumDescription.trim(),
        cardIds: albumCardIds,
      }
      if (editingAlbumId) {
        const res = await apiRequest<{ album: CustomAlbum }>(`/api/collection/albums/${editingAlbumId}`, token, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        })
        setAlbums((current) => current.map((item) => (item.id === editingAlbumId ? res.album : item)))
        showToast('Álbum actualizado.')
      } else {
        const res = await apiRequest<{ album: CustomAlbum }>('/api/collection/albums', token, {
          method: 'POST',
          body: JSON.stringify(payload),
        })
        setAlbums((current) => [res.album, ...current])
        showToast('Álbum creado.')
      }
      setAlbumModalOpen(false)
    } catch (albumError) {
      console.error('Unable to save album.', albumError)
      showToast(albumError instanceof Error ? albumError.message : 'No se pudo guardar el álbum.')
    } finally {
      setSavingAlbum(false)
    }
  }

  const deleteCustomAlbum = async (album: CustomAlbum) => {
    if (!window.confirm(`¿Eliminar el álbum "${album.name}"?`)) return
    try {
      await apiRequest<{ deleted: boolean }>(`/api/collection/albums/${album.id}`, token, {
        method: 'DELETE',
      })
      setAlbums((current) => current.filter((item) => item.id !== album.id))
      if (activeAlbumView?.kind === 'custom' && activeAlbumView.albumId === album.id) {
        setActiveAlbumView(null)
      }
      showToast('Álbum eliminado.')
    } catch (albumError) {
      console.error('Unable to delete album.', albumError)
      showToast(albumError instanceof Error ? albumError.message : 'No se pudo eliminar el álbum.')
    }
  }

  const toggleAlbumPickerCard = (cardId: string) => {
    setAlbumCardIds((current) =>
      current.includes(cardId) ? current.filter((id) => id !== cardId) : [...current, cardId],
    )
  }

  const albumPickerOptions = useMemo(() => {
    const q = albumPickerQuery.trim().toLocaleLowerCase()
    return groupedCards.filter((group) => {
      if (!q) return true
      return `${group.card.name} ${group.card.series_name}`.toLocaleLowerCase().includes(q)
    })
  }, [albumPickerQuery, groupedCards])

  const activeFranchiseAlbum = activeAlbumView?.kind === 'franchise'
    ? franchiseAlbums.find((item) => item.series === activeAlbumView.seriesName) ?? null
    : null
  const activeCustomAlbum = activeAlbumView?.kind === 'custom'
    ? albums.find((item) => item.id === activeAlbumView.albumId) ?? null
    : null

  const hasActiveFilters = Boolean(
    query
    || seriesQuery
    || selectedSeries !== 'all'
    || selectedRarities.size > 0
    || inventoryFilter !== 'all',
  )

  return (
    <div className="mx-auto w-full max-w-7xl">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-1.5 text-[10px] font-black uppercase tracking-[0.22em] text-violet-200">
            Tu catálogo
          </p>
          <h1 className="font-display text-4xl font-black uppercase sm:text-5xl">Colección</h1>
        </div>
        <span className="rounded-xl border-2 border-black bg-panel px-3 py-2 text-xs font-black text-white shadow-[0_3px_0_#000]">
          {groupedCards.length} únicas · {cards.length} cartas
        </span>
      </div>

      {/* Secondary Submenu Bar (Lumina-style below header) */}
      <nav
        aria-label="Submenú de colección"
        className="mb-5 flex flex-wrap items-center gap-1.5 rounded-2xl border-2 border-black bg-panel p-2 shadow-[0_4px_0_#000]"
      >
        {([
          { id: 'showcase', label: 'Escaparate', Icon: Sparkles },
          { id: 'stats', label: 'Estadísticas', Icon: BarChart3 },
          { id: 'collection', label: 'Colección', Icon: Layers3 },
          { id: 'albums', label: 'Álbumes', Icon: BookOpen },
          { id: 'inventory', label: 'Inventario', Icon: Award },
          { id: 'friends', label: 'Amigos', Icon: Users },
        ] as const).map(({ id, label, Icon }) => {
          const isActive = activeTab === id
          return (
            <button
              aria-current={isActive ? 'page' : undefined}
              className={`inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-xl border-2 px-3.5 text-xs font-black uppercase transition sm:flex-none ${
                isActive
                  ? 'border-black bg-violet-300 text-ink shadow-[0_2px_0_#000]'
                  : 'border-transparent bg-transparent text-muted hover:bg-[#191f30] hover:text-white'
              }`}
              key={id}
              onClick={() => {
                setActiveTab(id)
                if (id !== 'albums') setActiveAlbumView(null)
              }}
              type="button"
            >
              <Icon aria-hidden="true" className="h-4 w-4" />
              {label}
            </button>
          )
        })}
      </nav>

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
      ) : (
        <>
          {/* -------------------- TAB: ESCAPARATE (SHOWCASE) -------------------- */}
          {activeTab === 'showcase' && (
            <div className="grid gap-6">
              <section className="rounded-2xl border-2 border-black bg-panel p-4 shadow-[0_4px_0_#000] sm:p-6">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-2xl font-black uppercase text-white">
                      Cartas favoritas ({showcaseFavorites.length})
                    </h2>
                    <p className="mt-0.5 text-xs text-muted">
                      Marca cualquier carta con estrella para exhibirla en tu escaparate personal.
                    </p>
                  </div>
                  <button
                    className="min-h-9 rounded-xl border-2 border-black bg-[#0b0d13] px-3 text-[10px] font-black uppercase text-violet-200 hover:bg-violet-300 hover:text-ink"
                    onClick={() => setActiveTab('collection')}
                    type="button"
                  >
                    Ir a colección
                  </button>
                </div>

                {showcaseFavorites.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-black bg-[#0b0d13] p-6 text-center text-xs text-muted">
                    Todavía no has marcado ninguna carta como favorita. Pulsa la estrella sobre tus cartas favoritas en Colección.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-5 lg:grid-cols-4 xl:grid-cols-5">
                    {showcaseFavorites.map((group) => (
                      <div className="mx-auto w-full max-w-[190px]" key={`fav-${group.card.id}`}>
                        <TradingCard
                          card={group.card}
                          compact
                          copyCount={group.count}
                          favoriteBusy={updatingFavorite === group.card.id}
                          isFavorite={group.isFavorite}
                          onToggleFavorite={() => void toggleFavorite(group)}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="rounded-2xl border-2 border-black bg-panel p-4 shadow-[0_4px_0_#000] sm:p-6">
                <div className="mb-4">
                  <h2 className="font-display text-2xl font-black uppercase text-white">
                    Destacadas por rareza
                  </h2>
                  <p className="mt-0.5 text-xs text-muted">
                    Tus cartas de mayor rareza en el club.
                  </p>
                </div>
                {showcaseTopCards.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-black bg-[#0b0d13] p-6 text-center text-xs text-muted">
                    Tu colección aún está vacía.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-5 lg:grid-cols-4 xl:grid-cols-5">
                    {showcaseTopCards.map((group) => (
                      <div className="mx-auto w-full max-w-[190px]" key={`top-${group.card.id}`}>
                        <TradingCard
                          card={group.card}
                          compact
                          copyCount={group.count}
                          favoriteBusy={updatingFavorite === group.card.id}
                          isFavorite={group.isFavorite}
                          onToggleFavorite={() => void toggleFavorite(group)}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* -------------------- TAB: ESTADÍSTICAS (STATS) -------------------- */}
          {activeTab === 'stats' && (
            <div className="grid gap-5">
              <section
                aria-label="Estadísticas de colección"
                className="grid grid-cols-2 gap-3 rounded-2xl border-2 border-black bg-panel p-4 shadow-[0_4px_0_#000] sm:grid-cols-4 lg:grid-cols-8"
              >
                {rarityOptions.map((option) => (
                  <div className="rounded-xl border-2 border-black bg-[#0e1119] px-3 py-3" key={option.value}>
                    <p className="text-[9px] font-black uppercase tracking-wide text-muted">{option.label}</p>
                    <p className="mt-1 font-display text-xl font-black">{byRarity[option.value] ?? 0}</p>
                  </div>
                ))}
                <div className="rounded-xl border-2 border-black bg-[#0e1119] px-3 py-3">
                  <p className="text-[9px] font-black uppercase tracking-wide text-muted">Únicas</p>
                  <p className="mt-1 font-display text-xl font-black text-violet-200">{groupedCards.length}</p>
                </div>
                <div className="rounded-xl border-2 border-black bg-[#0e1119] px-3 py-3">
                  <p className="text-[9px] font-black uppercase tracking-wide text-muted">Copias totales</p>
                  <p className="mt-1 font-display text-xl font-black">{cards.length}</p>
                </div>
                <div className="rounded-xl border-2 border-black bg-[#0e1119] px-3 py-3">
                  <p className="text-[9px] font-black uppercase tracking-wide text-muted">Repetidas</p>
                  <p className="mt-1 font-display text-xl font-black text-amber-200">
                    {cards.filter((card) => duplicateCardIds.has(card.id)).length}
                  </p>
                </div>
              </section>

              <section className="rounded-2xl border-2 border-black bg-panel p-4 shadow-[0_4px_0_#000] sm:p-5">
                <h2 className="mb-4 font-display text-xl font-black uppercase text-white">
                  Progreso por franquicia ({franchiseAlbums.length})
                </h2>
                {franchiseAlbums.length === 0 ? (
                  <p className="text-xs text-muted">Aún no tienes cartas registradas.</p>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {franchiseAlbums.map((item) => {
                      const pct = Math.min(100, Math.round((item.ownedUnique / item.catalogTotal) * 100))
                      return (
                        <button
                          className="rounded-xl border-2 border-black bg-[#0e1119] p-3 text-left transition hover:border-violet-300"
                          key={item.series}
                          onClick={() => {
                            setActiveTab('albums')
                            setActiveAlbumView({ kind: 'franchise', seriesName: item.series })
                          }}
                          type="button"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-xs font-black text-white">{item.series}</span>
                            <span className="shrink-0 text-[10px] font-black text-violet-200 tabular-nums">
                              {item.ownedUnique} / {item.catalogTotal} ({pct}%)
                            </span>
                          </div>
                          <div className="mt-2 h-2 w-full overflow-hidden rounded-full border border-black bg-[#171c2b]">
                            <div
                              className="h-full bg-violet-300"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </button>
                      )
                    })}
                  </div>
                )}
              </section>
            </div>
          )}

          {/* -------------------- TAB: COLECCIÓN (CARD COLLECTION) -------------------- */}
          {activeTab === 'collection' && (
            <>
              <section className="mb-5 grid gap-3 rounded-2xl border-2 border-black bg-panel p-3.5 shadow-[0_4px_0_#000] sm:p-4">
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                  <label className="relative min-w-0">
                    <span className="sr-only">Buscar personaje</span>
                    <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
                    <input
                      className="min-h-10 w-full min-w-0 rounded-xl border-2 border-black bg-[#0b0d13] pl-9 pr-3 text-xs font-medium text-white outline-none placeholder:text-muted focus:border-violet-300"
                      onChange={(event) => setQuery(event.target.value)}
                      placeholder="Buscar personaje..."
                      value={query}
                    />
                  </label>
                  <label className="relative min-w-0">
                    <span className="sr-only">Buscar franquicia o serie</span>
                    <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
                    <input
                      className="min-h-10 w-full min-w-0 rounded-xl border-2 border-black bg-[#0b0d13] pl-9 pr-3 text-xs font-medium text-white outline-none placeholder:text-muted focus:border-violet-300"
                      onChange={(event) => setSeriesQuery(event.target.value)}
                      placeholder="Buscar serie / franquicia..."
                      value={seriesQuery}
                    />
                  </label>
                  <label>
                    <span className="sr-only">Filtrar por franquicia</span>
                    <select
                      className="min-h-10 w-full rounded-xl border-2 border-black bg-[#0b0d13] px-3 text-xs font-bold text-white outline-none focus:border-violet-300"
                      onChange={(event) => setSelectedSeries(event.target.value)}
                      value={selectedSeries}
                    >
                      <option value="all">Todas las franquicias ({seriesOptions.length})</option>
                      {seriesOptions.map((option) => (
                        <option key={option.series} value={option.series}>
                          {option.series} ({option.ownedUnique}/{option.catalogTotal})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span className="sr-only">Filtrar por estado</span>
                    <select
                      className="min-h-10 w-full rounded-xl border-2 border-black bg-[#0b0d13] px-3 text-xs font-bold text-white outline-none focus:border-violet-300"
                      onChange={(event) => setInventoryFilter(event.target.value as InventoryFilter)}
                      value={inventoryFilter}
                    >
                      <option value="all">Todo el inventario</option>
                      <option value="tradeable">Intercambiables</option>
                      <option value="untradeable">Intransferibles</option>
                      <option value="duplicates">Duplicadas (x2+)</option>
                      <option value="favorites">Favoritas</option>
                    </select>
                  </label>
                </div>

                {/* Lumina-style pills row */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      className={`min-h-8 rounded-full border-2 border-black px-3 text-[10px] font-black uppercase ${
                        selectedRarities.size === 0 ? 'bg-violet-300 text-ink' : 'bg-[#0b0d13] text-muted hover:text-white'
                      }`}
                      onClick={() => setSelectedRarities(new Set())}
                      type="button"
                    >
                      Todas
                    </button>
                    {rarityOptions.map((option) => {
                      const active = selectedRarities.has(option.value)
                      return (
                        <button
                          aria-pressed={active}
                          className={`min-h-8 rounded-full border-2 border-black px-3 text-[10px] font-black uppercase transition ${
                            active ? option.pillClass : 'bg-[#0b0d13] text-muted hover:text-white'
                          }`}
                          key={option.value}
                          onClick={() => toggleRarityFilter(option.value)}
                          type="button"
                        >
                          {option.short}
                        </button>
                      )
                    })}
                    <button
                      aria-pressed={inventoryFilter === 'duplicates'}
                      className={`min-h-8 rounded-full border-2 border-black px-3 text-[10px] font-black uppercase ${
                        inventoryFilter === 'duplicates' ? 'bg-emerald-200 text-ink' : 'bg-[#0b0d13] text-muted hover:text-white'
                      }`}
                      onClick={() => setInventoryFilter((current) => (current === 'duplicates' ? 'all' : 'duplicates'))}
                      type="button"
                    >
                      Repetidas
                    </button>
                    <button
                      aria-pressed={inventoryFilter === 'favorites'}
                      className={`inline-flex min-h-8 items-center gap-1 rounded-full border-2 border-black px-3 text-[10px] font-black uppercase ${
                        inventoryFilter === 'favorites' ? 'bg-amber-200 text-ink' : 'bg-[#0b0d13] text-muted hover:text-white'
                      }`}
                      onClick={() => setInventoryFilter((current) => (current === 'favorites' ? 'all' : 'favorites'))}
                      type="button"
                    >
                      <Star aria-hidden="true" className="h-3 w-3" />
                      Favoritas
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <label>
                      <span className="sr-only">Ordenar colección</span>
                      <select
                        className="min-h-9 rounded-xl border-2 border-black bg-[#0b0d13] px-3 text-xs font-bold text-white outline-none focus:border-violet-300"
                        onChange={(event) => setSortBy(event.target.value as SortOption)}
                        value={sortBy}
                      >
                        <option value="newest">Más recientes</option>
                        <option value="oldest">Más antiguas</option>
                        <option value="name">Nombre A→Z</option>
                        <option value="series">Franquicia A→Z</option>
                        <option value="rarity">Rareza</option>
                        <option value="copies">Más copias</option>
                      </select>
                    </label>
                    <button
                      aria-label="Actualizar colección"
                      className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl border-2 border-black bg-[#0b0d13] px-3 text-[10px] font-black uppercase text-white hover:bg-[#191f30] disabled:opacity-50"
                      disabled={loading}
                      onClick={() => void loadCollection()}
                      type="button"
                    >
                      <RefreshCw aria-hidden="true" className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                      Actualizar
                    </button>
                    {hasActiveFilters && (
                      <button
                        className="min-h-9 rounded-xl border-2 border-black bg-rose-950/60 px-3 text-[10px] font-black uppercase text-rose-100 hover:bg-rose-300 hover:text-ink"
                        onClick={clearFilters}
                        type="button"
                      >
                        Limpiar
                      </button>
                    )}
                  </div>
                </div>

                <p aria-live="polite" className="text-[10px] font-bold text-muted">
                  {filteredCards.length} de {groupedCards.length} carta(s) única(s) · {cards.length} copia(s) totales
                </p>
              </section>

              {filteredCards.length === 0 ? (
                <div className="rounded-2xl border-2 border-black bg-panel p-8 text-center shadow-[0_4px_0_#000]">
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
                  {filteredCards.map((group) => (
                    <div className="mx-auto w-full max-w-[190px]" key={group.card.id}>
                      <TradingCard
                        card={group.card}
                        compact
                        copyCount={group.count}
                        favoriteBusy={updatingFavorite === group.card.id}
                        isFavorite={group.isFavorite}
                        onToggleFavorite={() => void toggleFavorite(group)}
                      />
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {/* -------------------- TAB: ÁLBUMES (ALBUMS) -------------------- */}
          {activeTab === 'albums' && (
            <div className="grid gap-6">
              {activeFranchiseAlbum ? (
                <section className="rounded-2xl border-2 border-black bg-panel p-4 shadow-[0_4px_0_#000] sm:p-6">
                  <button
                    className="mb-4 inline-flex items-center gap-2 text-xs font-black uppercase text-violet-200 hover:text-white"
                    onClick={() => setActiveAlbumView(null)}
                    type="button"
                  >
                    <ArrowLeft aria-hidden="true" className="h-4 w-4" />
                    Volver a álbumes
                  </button>
                  <div className="mb-5 flex flex-wrap items-end justify-between gap-3 border-b-2 border-black pb-4">
                    <div>
                      <p className="text-[10px] font-black uppercase tracking-[0.2em] text-violet-200">
                        Álbum por franquicia
                      </p>
                      <h2 className="mt-1 font-display text-2xl font-black uppercase sm:text-3xl">
                        {activeFranchiseAlbum.series}
                      </h2>
                    </div>
                    <span className="rounded-xl border-2 border-black bg-[#0b0d13] px-3 py-1.5 text-xs font-black text-amber-200 tabular-nums">
                      {activeFranchiseAlbum.ownedUnique} / {activeFranchiseAlbum.catalogTotal} cartas únicas ({activeFranchiseAlbum.totalCopies} copias)
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-5 lg:grid-cols-4 xl:grid-cols-5">
                    {activeFranchiseAlbum.groups.map((group) => (
                      <div className="mx-auto w-full max-w-[190px]" key={`fr-card-${group.card.id}`}>
                        <TradingCard
                          card={group.card}
                          compact
                          copyCount={group.count}
                          favoriteBusy={updatingFavorite === group.card.id}
                          isFavorite={group.isFavorite}
                          onToggleFavorite={() => void toggleFavorite(group)}
                        />
                      </div>
                    ))}
                  </div>
                </section>
              ) : activeCustomAlbum ? (
                <section className="rounded-2xl border-2 border-black bg-panel p-4 shadow-[0_4px_0_#000] sm:p-6">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                    <button
                      className="inline-flex items-center gap-2 text-xs font-black uppercase text-violet-200 hover:text-white"
                      onClick={() => setActiveAlbumView(null)}
                      type="button"
                    >
                      <ArrowLeft aria-hidden="true" className="h-4 w-4" />
                      Volver a álbumes
                    </button>
                    <div className="flex gap-2">
                      <button
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border-2 border-black bg-[#0b0d13] px-3 text-[10px] font-black uppercase text-white hover:bg-violet-300 hover:text-ink"
                        onClick={() => openEditAlbumModal(activeCustomAlbum)}
                        type="button"
                      >
                        <Pencil aria-hidden="true" className="h-3.5 w-3.5" />
                        Editar álbum
                      </button>
                      <button
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border-2 border-black bg-[#0b0d13] px-3 text-[10px] font-black uppercase text-rose-200 hover:bg-rose-300 hover:text-ink"
                        onClick={() => void deleteCustomAlbum(activeCustomAlbum)}
                        type="button"
                      >
                        <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                        Eliminar
                      </button>
                    </div>
                  </div>
                  <div className="mb-5 border-b-2 border-black pb-4">
                    <p className="text-[10px] font-black uppercase tracking-[0.2em] text-emerald-200">
                      Álbum personalizado
                    </p>
                    <h2 className="mt-1 font-display text-2xl font-black uppercase sm:text-3xl">
                      {activeCustomAlbum.name}
                    </h2>
                    {activeCustomAlbum.description && (
                      <p className="mt-1 text-xs text-muted">{activeCustomAlbum.description}</p>
                    )}
                  </div>
                  {activeCustomAlbum.cardIds.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-black bg-[#0b0d13] p-6 text-center text-xs text-muted">
                      Este álbum aún no tiene cartas. Pulsa &ldquo;Editar álbum&rdquo; para añadir tus cartas favoritas.
                    </p>
                  ) : (
                    <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-5 lg:grid-cols-4 xl:grid-cols-5">
                      {activeCustomAlbum.cardIds
                        .map((cardId) => groupedById.get(cardId))
                        .filter((group): group is GroupedCollectionCard => Boolean(group))
                        .map((group) => (
                          <div className="mx-auto w-full max-w-[190px]" key={`custom-card-${group.card.id}`}>
                            <TradingCard
                              card={group.card}
                              compact
                              copyCount={group.count}
                              favoriteBusy={updatingFavorite === group.card.id}
                              isFavorite={group.isFavorite}
                              onToggleFavorite={() => void toggleFavorite(group)}
                            />
                          </div>
                        ))}
                    </div>
                  )}
                </section>
              ) : (
                <>
                  {/* Custom user albums */}
                  <section className="rounded-2xl border-2 border-black bg-panel p-4 shadow-[0_4px_0_#000] sm:p-5">
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="font-display text-2xl font-black uppercase text-white">
                          Mis álbumes ({albums.length})
                        </h2>
                        <p className="mt-0.5 text-xs text-muted">
                          Crea colecciones personalizadas con las cartas que más te gusten.
                        </p>
                      </div>
                      <button
                        className="inline-flex min-h-10 items-center gap-2 rounded-xl border-2 border-black bg-violet-300 px-4 text-xs font-black uppercase text-ink shadow-[0_3px_0_#000] hover:bg-violet-200"
                        onClick={openCreateAlbumModal}
                        type="button"
                      >
                        <Plus aria-hidden="true" className="h-4 w-4" />
                        Crear álbum
                      </button>
                    </div>

                    {albums.length === 0 ? (
                      <p className="rounded-xl border border-dashed border-black bg-[#0b0d13] p-5 text-center text-xs text-muted">
                        Aún no creaste álbumes propios. Pulsa &ldquo;Crear álbum&rdquo; para organizar tus cartas favoritas por temática.
                      </p>
                    ) : (
                      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        {albums.map((album) => {
                          const albumCards = album.cardIds
                            .map((id) => groupedById.get(id))
                            .filter((item): item is GroupedCollectionCard => Boolean(item))
                          const coverUrl = albumCards.find((item) => item.card.image_url)?.card.image_url ?? null
                          return (
                            <article
                              className="flex flex-col overflow-hidden rounded-2xl border-2 border-black bg-[#0e1119] shadow-[0_4px_0_#000]"
                              key={album.id}
                            >
                              <button
                                className="group relative flex h-28 items-end justify-between overflow-hidden bg-gradient-to-br from-[#231942] to-[#111626] bg-cover bg-center p-3 text-left"
                                onClick={() => setActiveAlbumView({ kind: 'custom', albumId: album.id })}
                                style={coverUrl
                                  ? { backgroundImage: `linear-gradient(#0b0d1377,#0b0d13ee), url(${JSON.stringify(coverUrl)})` }
                                  : undefined}
                                type="button"
                              >
                                <div className="min-w-0">
                                  <h3 className="truncate font-display text-xl font-black uppercase text-white group-hover:text-violet-200">
                                    {album.name}
                                  </h3>
                                  <p className="text-[10px] font-bold text-violet-200">
                                    {albumCards.length} carta(s)
                                  </p>
                                </div>
                              </button>
                              <div className="flex items-center justify-between gap-2 border-t-2 border-black p-3">
                                <p className="min-w-0 flex-1 truncate text-[11px] text-muted">
                                  {album.description || 'Sin descripción'}
                                </p>
                                <div className="flex shrink-0 gap-1.5">
                                  <button
                                    aria-label={`Editar álbum ${album.name}`}
                                    className="grid h-8 w-8 place-items-center rounded-lg border-2 border-black bg-panel text-muted hover:text-white"
                                    onClick={() => openEditAlbumModal(album)}
                                    type="button"
                                  >
                                    <Pencil aria-hidden="true" className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    aria-label={`Eliminar álbum ${album.name}`}
                                    className="grid h-8 w-8 place-items-center rounded-lg border-2 border-black bg-panel text-rose-200 hover:bg-rose-300 hover:text-ink"
                                    onClick={() => void deleteCustomAlbum(album)}
                                    type="button"
                                  >
                                    <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>
                            </article>
                          )
                        })}
                      </div>
                    )}
                  </section>

                  {/* Default Franchise Albums */}
                  <section className="rounded-2xl border-2 border-black bg-panel p-4 shadow-[0_4px_0_#000] sm:p-5">
                    <div className="mb-4">
                      <h2 className="font-display text-2xl font-black uppercase text-white">
                        Álbumes por franquicia ({franchiseAlbums.length})
                      </h2>
                      <p className="mt-0.5 text-xs text-muted">
                        Organizados automáticamente según las series de tus cartas.
                      </p>
                    </div>

                    <div className="mb-4 grid gap-2 sm:grid-cols-4 items-end">
                      <label className="flex flex-col gap-1">
                        <span className="text-[9px] font-black uppercase text-muted">Estado</span>
                        <select
                          className="min-h-10 w-full rounded-xl border-2 border-black bg-[#0b0d13] px-3 text-xs font-bold text-white outline-none focus:border-violet-300"
                          onChange={(event) => setAlbumStatusFilter(event.target.value as any)}
                          value={albumStatusFilter}
                        >
                          <option value="all">Todos</option>
                          <option value="in_progress">En progreso</option>
                          <option value="completed">Completados</option>
                        </select>
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-[9px] font-black uppercase text-muted">Ordenar</span>
                        <select
                          className="min-h-10 w-full rounded-xl border-2 border-black bg-[#0b0d13] px-3 text-xs font-bold text-white outline-none focus:border-violet-300"
                          onChange={(event) => setAlbumSortBy(event.target.value as any)}
                          value={albumSortBy}
                        >
                          <option value="pct">% completado</option>
                          <option value="name">Alfabético</option>
                        </select>
                      </label>
                    </div>

                    {franchiseAlbums.length === 0 ? (
                      <p className="rounded-xl border border-dashed border-black bg-[#0b0d13] p-5 text-center text-xs text-muted">
                        Consigue tus primeras cartas para desbloquear álbumes de franquicias.
                      </p>
                    ) : (
                      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        {franchiseAlbums.map((album) => {
                          const pct = Math.min(100, Math.round((album.ownedUnique / album.catalogTotal) * 100))
                          return (
                            <button
                              className="group flex flex-col overflow-hidden rounded-2xl border-2 border-black bg-[#0e1119] text-left shadow-[0_4px_0_#000] transition hover:-translate-y-0.5"
                              key={album.series}
                              onClick={() => setActiveAlbumView({ kind: 'franchise', seriesName: album.series })}
                              type="button"
                            >
                              <div
                                className="relative flex h-28 w-full items-end justify-between overflow-hidden bg-gradient-to-br from-[#19223b] to-[#0f1320] bg-cover bg-center p-3"
                                style={album.cover
                                  ? { backgroundImage: `linear-gradient(#0b0d1377,#0b0d13ee), url(${JSON.stringify(album.cover)})` }
                                  : undefined}
                              >
                                <div className="min-w-0">
                                  <h3 className="truncate font-display text-xl font-black uppercase text-white group-hover:text-violet-200">
                                    {album.series}
                                  </h3>
                                  <p className="text-[10px] font-bold text-amber-200 tabular-nums">
                                    {album.ownedUnique} / {album.catalogTotal} cartas ({pct}%)
                                  </p>
                                </div>
                              </div>
                              <div className="w-full border-t-2 border-black px-3 py-2.5">
                                <div className="h-2 w-full overflow-hidden rounded-full border border-black bg-[#171c2b]">
                                  <div className="h-full bg-violet-300" style={{ width: `${pct}%` }} />
                                </div>
                              </div>
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </section>
                </>
              )}
            </div>
          )}

          {/* -------------------- TAB: INVENTARIO -------------------- */}
          {activeTab === 'inventory' && (
            <div className="grid gap-6">
              <section className="rounded-2xl border-2 border-black bg-panel p-4 shadow-[0_4px_0_#000] sm:p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-2xl font-black uppercase text-white">
                      Inventario de ítems equipables
                    </h2>
                    <p className="mt-0.5 text-xs text-muted">
                      Títulos y marcos que posees. Equipa uno por tipo para mostrarlo en tu perfil.
                    </p>
                  </div>
                </div>

                {inventoryItems.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-black bg-[#0b0d13] p-6 text-center text-xs text-muted">
                    No tienes ítems equipables todavía. Los títulos se obtienen completando hitos de franquicia.
                  </p>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {inventoryItems.map((item) => {
                      const equipped = equippedItems.find((e) => e.itemType === item.itemType)
                      const isEquipped = Boolean(equipped && equipped.itemId === item.id)
                      return (
                        <article
                          className="group relative flex flex-col overflow-hidden rounded-2xl border-2 border-black bg-[#0e1119] shadow-[0_4px_0_#000] transition hover:border-violet-300"
                          key={item.id}
                        >
                          <div className="flex items-center justify-between p-3">
                            <div className="flex-1 min-w-0">
                              <h3 className="truncate font-bold text-white">{item.name}</h3>
                              <p className="text-[9px] uppercase tracking-wider text-muted">
                                {item.itemType === 'title' ? 'Título' : item.itemType.replace('_', ' ')}
                              </p>
                              {item.displayText && (
                                <p className="mt-1 text-xs font-black text-violet-200 truncate">
                                  “{item.displayText}”
                                </p>
                              )}
                            </div>
                            <div className="flex shrink-0 gap-1">
                              {isEquipped ? (
                                <button
                                  className="grid h-8 w-8 place-items-center rounded-xl border-2 border-black bg-rose-950/60 px-2 text-[9px] font-black uppercase text-rose-200 hover:bg-rose-300 hover:text-ink"
                                  disabled={equipping === item.id}
                                  onClick={() => void unequipItem(item.itemType)}
                                  title="Desequipar"
                                  type="button"
                                >
                                  <X aria-hidden="true" className="h-3.5 w-3.5" />
                                </button>
                              ) : (
                                <button
                                  className={`grid h-8 w-8 place-items-center rounded-xl border-2 border-black px-2 text-[9px] font-black uppercase transition ${
                                    isEquipped
                                      ? 'bg-violet-300 text-ink'
                                      : 'bg-[#171c2b] text-muted hover:bg-violet-300 hover:text-ink disabled:opacity-50'
                                  }`}
                                  disabled={equipping === item.id}
                                  onClick={() => void equipItem(item)}
                                  title="Equipar"
                                  type="button"
                                >
                                  {equipping === item.id ? (
                                    <LoaderCircle aria-hidden="true" className="h-3 w-3 animate-spin" />
                                  ) : (
                                    <span className="text-[8px]">Equip</span>
                                  )}
                                </button>
                              )}
                            </div>
                          </div>
                          <div className="border-t-2 border-black p-3">
                            {item.description ? (
                              <p className="text-[10px] leading-5 text-muted">{item.description}</p>
                            ) : (
                              <p className="text-[10px] text-muted">Sin descripción.</p>
                            )}
                          </div>
                          <footer className="border-t-2 border-black px-3 py-2 flex items-center justify-between text-[9px]">
                            <span className={`rounded border px-1.5 py-0.5 ${isEquipped ? 'bg-emerald-900 text-emerald-200 border-emerald-500' : 'bg-[#171c2b] text-muted border-transparent'}`}>
                              {isEquipped ? 'Equipado' : 'Disponible'}
                            </span>
                            <span className="text-muted">{item.acquiredVia}</span>
                          </footer>
                        </article>
                      )
                    })}
                  </div>
                )}
              </section>

              {/* Equipped items summary */}
              {equippedItems.length > 0 && (
                <section className="rounded-2xl border-2 border-black bg-panel p-4 shadow-[0_4px_0_#000] sm:p-5">
                  <h3 className="mb-3 font-display text-xl font-black uppercase text-white">Equipado actualmente</h3>
                  <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
                    {equippedItems.map((item) => (
                      <div
                        key={`${item.itemType}-${item.itemId}`}
                        className="rounded-xl border-2 border-black bg-[#0e1119] p-3 shadow-[0_3px_0_#000]"
                      >
                        <p className="text-[9px] uppercase tracking-wider text-muted mb-1">
                          {item.itemType === 'title' ? 'Título' : item.itemType.replace('_', ' ')}
                        </p>
                        <div className="inline-flex items-center gap-2 rounded-lg border-2 border-black bg-[#0b0d13] px-2.5 py-1">
                          <span
                            className="text-xs font-bold"
                            style={{ color: item.color }}
                          >
                            {item.displayText ?? item.name}
                          </span>
                          <button
                            className="shrink-0 rounded-lg border-2 border-black bg-[#0b0d13] px-1.5 text-[9px] font-black uppercase text-rose-200 hover:bg-rose-300 hover:text-ink"
                            onClick={() => void unequipItem(item.itemType)}
                            type="button"
                          >
                            Quitar
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}

          {/* -------------------- TAB: AMIGOS (FRIENDS) -------------------- */}
          {activeTab === 'friends' && (user?.id ?? session?.user.id) && (
            <SocialPanel
              embedded
              onInventoryChanged={() => void loadCollection()}
              ownCards={cards.map((card) => ({ ...card, inventoryId: card.userCardId }))}
              token={token}
              userId={(user?.id ?? session?.user.id)!}
            />
          )}
        </>
      )}

      {/* Modal: Create / Edit Custom Album */}
      {albumModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/80 p-3 sm:p-6"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !savingAlbum) {
              setAlbumModalOpen(false)
            }
          }}
        >
          <section
            aria-labelledby="album-modal-title"
            aria-modal="true"
            className="my-auto max-h-[calc(100dvh-1.5rem)] w-full max-w-2xl overflow-y-auto rounded-2xl border-2 border-black bg-panel p-5 shadow-[0_8px_0_#000] sm:p-6"
            role="dialog"
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-2xl font-black uppercase text-white" id="album-modal-title">
                  {editingAlbumId ? 'Editar álbum' : 'Nuevo álbum personalizado'}
                </h2>
                <p className="mt-1 text-xs text-muted">
                  Elige un nombre y selecciona las cartas de tu colección que quieras incluir.
                </p>
              </div>
              <button
                aria-label="Cerrar modal"
                className="grid h-9 w-9 place-items-center rounded-xl border-2 border-black text-muted hover:text-white"
                disabled={savingAlbum}
                onClick={() => setAlbumModalOpen(false)}
                type="button"
              >
                <X aria-hidden="true" className="h-4 w-4" />
              </button>
            </div>

            <form className="grid gap-4" onSubmit={(event) => void saveCustomAlbum(event)}>
              <label className="text-[10px] font-black uppercase tracking-wider text-muted">
                Nombre del álbum
                <input
                  className="mt-1.5 min-h-11 w-full rounded-xl border-2 border-black bg-[#0b0d13] px-3 text-sm font-bold text-white outline-none focus:border-violet-300"
                  maxLength={80}
                  onChange={(event) => setAlbumName(event.target.value)}
                  placeholder="Ej: Mis favoritas de Naruto"
                  required
                  value={albumName}
                />
              </label>

              <label className="text-[10px] font-black uppercase tracking-wider text-muted">
                Descripción (opcional)
                <input
                  className="mt-1.5 min-h-10 w-full rounded-xl border-2 border-black bg-[#0b0d13] px-3 text-xs font-medium text-white outline-none focus:border-violet-300"
                  maxLength={300}
                  onChange={(event) => setAlbumDescription(event.target.value)}
                  placeholder="Breve descripción de tu álbum..."
                  value={albumDescription}
                />
              </label>

              <div className="rounded-xl border-2 border-black bg-[#0b0d13] p-3">
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[10px] font-black uppercase tracking-wider text-violet-200">
                    Cartas en el álbum ({albumCardIds.length} seleccionadas)
                  </p>
                  <input
                    className="min-h-8 w-full rounded-lg border border-black bg-panel px-2.5 text-xs text-white outline-none placeholder:text-muted focus:border-violet-300 sm:w-56"
                    onChange={(event) => setAlbumPickerQuery(event.target.value)}
                    placeholder="Filtrar tus cartas..."
                    value={albumPickerQuery}
                  />
                </div>
                {groupedCards.length === 0 ? (
                  <p className="py-3 text-xs text-muted">No tienes cartas en tu colección todavía.</p>
                ) : (
                  <div className="grid max-h-56 gap-1.5 overflow-y-auto pr-1">
                    {albumPickerOptions.map((group) => {
                      const checked = albumCardIds.includes(group.card.id)
                      const rarityMeta = rarityOptions.find((option) => option.value === group.card.rarity)
                      return (
                        <label
                          className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-white hover:bg-[#171c2b]"
                          key={`pick-${group.card.id}`}
                        >
                          <input
                            checked={checked}
                            className="h-4 w-4 accent-violet-300"
                            onChange={() => toggleAlbumPickerCard(group.card.id)}
                            type="checkbox"
                          />
                          <span className={`rounded px-1.5 py-0.5 text-[8px] font-black ${rarityMeta?.pillClass ?? 'bg-slate-300 text-ink'}`}>
                            {rarityMeta?.short ?? group.card.rarity}
                          </span>
                          <span className="min-w-0 flex-1 truncate font-bold">{group.card.name}</span>
                          <span className="shrink-0 text-[10px] text-muted">{group.card.series_name}</span>
                        </label>
                      )
                    })}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap justify-end gap-2">
                <button
                  className="min-h-10 rounded-xl border-2 border-black bg-[#0b0d13] px-4 text-xs font-black uppercase text-muted hover:text-white"
                  disabled={savingAlbum}
                  onClick={() => setAlbumModalOpen(false)}
                  type="button"
                >
                  Cancelar
                </button>
                <button
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl border-2 border-black bg-violet-300 px-5 text-xs font-black uppercase text-ink shadow-[0_3px_0_#000] disabled:opacity-50"
                  disabled={savingAlbum || !albumName.trim()}
                  type="submit"
                >
                  {savingAlbum && <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />}
                  {savingAlbum ? 'Guardando...' : editingAlbumId ? 'Guardar álbum' : 'Crear álbum'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  )
}
