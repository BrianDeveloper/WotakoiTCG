import { useCallback, useEffect, useMemo, useState, type Dispatch, type FormEvent, type SetStateAction } from 'react'
import { Bug, CalendarDays, Coins, ExternalLink, Gamepad2, Layers3, ListChecks, LoaderCircle, LockKeyhole, Medal, Pencil, Plus, RefreshCw, Search, ShieldCheck, Sparkles, Trash2, Users, X } from 'lucide-react'
import { TradingCard, type CardRarity, type TradingCardData } from '../../components/cards/TradingCard'
import { useAuth } from '../../auth/useAuth'
import { useToast } from '../../components/toast/useToast'
import { apiRequest } from '../../lib/api'
import { AdminBannersPanel } from './AdminBannersPanel'
import { AdminAdventCalendarPanel } from './AdminAdventCalendarPanel'
import { AdminEconomyPanel } from './AdminEconomyPanel'
import { AdminMinigamesPanel } from './AdminMinigamesPanel'
import { AdminMedalsPanel } from './AdminMedalsPanel'
import { AdminQuestsPanel } from './AdminQuestsPanel'
import { AdminReportsPanel } from './AdminReportsPanel'
import { AdminUsersPanel } from './AdminUsersPanel'
import { CollapsibleAdminSection } from './CollapsibleAdminSection'

type AdminCard = TradingCardData & {
  slug: string
  description: string
  is_active: boolean
  created_at: string
}

type CatalogSource =
  | 'anilist'
  | 'mal'
  | 'fandom_es'
  | 'fandom_en'
  | 'giantbomb'
  | 'wikipedia'
  | 'tvmaze'
  | 'theaudiodb'

type CatalogResult = {
  id: string
  name: string
  series: string
  description: string
  imageUrl: string | null
  source: CatalogSource
  slug: string
  sourceUrl: string | null
}

type FandomWikiCandidate = {
  id: string
  host: string
  name: string
  series: string
  sourceUrl: string
  categoryTitle?: string
}

type SearchType = 'series' | 'movie' | 'videogame' | 'music_artist' | 'character'

const sourceOptionsByType: Record<SearchType, { value: CatalogSource; label: string }[]> = {
  series: [
    { value: 'anilist', label: 'AniList GraphQL' },
    { value: 'mal', label: 'MyAnimeList API v2' },
    { value: 'tvmaze', label: 'TVMaze' },
    { value: 'fandom_es', label: 'Fandom wiki (Español)' },
    { value: 'fandom_en', label: 'Fandom wiki (Inglés)' },
  ],
  movie: [
    { value: 'fandom_es', label: 'Fandom wiki (Español)' },
    { value: 'fandom_en', label: 'Fandom wiki (Inglés)' },
    { value: 'wikipedia', label: 'Wikipedia (ES / EN)' },
  ],
  videogame: [
    { value: 'giantbomb', label: 'Giant Bomb (Personajes)' },
    { value: 'fandom_en', label: 'Fandom wiki (Inglés)' },
    { value: 'fandom_es', label: 'Fandom wiki (Español)' },
    { value: 'wikipedia', label: 'Wikipedia (ES / EN)' },
  ],
  music_artist: [
    { value: 'theaudiodb', label: 'TheAudioDB' },
    { value: 'wikipedia', label: 'Wikipedia (ES / EN)' },
  ],
  character: [
    { value: 'anilist', label: 'AniList (Personajes)' },
    { value: 'giantbomb', label: 'Giant Bomb (Personajes)' },
    { value: 'fandom_en', label: 'Fandom wiki (Inglés)' },
    { value: 'fandom_es', label: 'Fandom wiki (Español)' },
    { value: 'wikipedia', label: 'Wikipedia (ES / EN)' },
  ],
}

const typeOptions: Array<{ value: SearchType; label: string }> = [
  { value: 'series', label: 'Serie o anime' },
  { value: 'movie', label: 'Película' },
  { value: 'videogame', label: 'Videojuego' },
  { value: 'music_artist', label: 'Artista musical' },
  { value: 'character', label: 'Personaje (búsqueda directa)' },
]

type CastImportStats = {
  series: string
  skippedExisting: number
  skippedQueued: number
}

type QueueCard = {
  key: string
  source: CatalogSource
  slug: string
  name: string
  series_name: string
  description: string
  image_url: string | null
  rarity: CardRarity
  is_untradeable: boolean
}

type CardForm = {
  slug: string
  name: string
  series_name: string
  description: string
  image_url: string
  rarity: CardRarity
  is_untradeable: boolean
  is_active: boolean
}

const emptyForm: CardForm = {
  slug: '',
  name: '',
  series_name: '',
  description: '',
  image_url: '',
  rarity: 'common',
  is_untradeable: false,
  is_active: true,
}

const rarityOptions: Array<{ value: CardRarity; label: string; short: string; pillClass: string }> = [
  { value: 'common', label: 'Común', short: 'C', pillClass: 'bg-slate-300 text-ink' },
  { value: 'rare', label: 'Rara', short: 'R', pillClass: 'bg-sky-300 text-ink' },
  { value: 'epic', label: 'Épica', short: 'SR', pillClass: 'bg-[#c4b5fd] text-ink' },
  { value: 'legendary', label: 'Legendaria', short: 'SSR', pillClass: 'bg-amber-300 text-ink' },
  { value: 'mythic', label: 'Mítica', short: 'UR', pillClass: 'bg-rose-300 text-ink' },
]

function slugify(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 90)
}

function catalogIdentity(series: string, name: string) {
  return slugify(`${series}-${name}`)
}

function AdminDenied({ message }: { message: string }) {
  return (
    <div className="mx-auto max-w-3xl border-2 border-black bg-panel p-6 shadow-[0_6px_0_#000] sm:p-10">
      <ShieldCheck aria-hidden="true" className="h-8 w-8 text-rose-300" />
      <h1 className="mt-5 font-display text-3xl font-black uppercase">Panel protegido</h1>
      <p className="mt-3 text-sm leading-6 text-muted">{message}</p>
    </div>
  )
}

function CatalogImage({ src, className }: { src: string | null; className: string }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  if (!src || failedSrc === src) {
    return (
      <div className={`grid place-items-center border border-black bg-panel text-violet-200 ${className}`}>
        <Search aria-hidden="true" className="h-4 w-4" />
      </div>
    )
  }
  return (
    <img
      alt=""
      className={`border border-black bg-panel object-cover ${className}`}
      loading="lazy"
      onError={() => setFailedSrc(src)}
      referrerPolicy="no-referrer"
      src={src}
    />
  )
}

function CardEditorForm({
  form,
  setForm,
  onSubmit,
  isSaving,
  isAuthorized,
  submitLabel,
  idPrefix,
  existingSeries,
}: {
  form: CardForm
  setForm: Dispatch<SetStateAction<CardForm>>
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
  isSaving: boolean
  isAuthorized: boolean
  submitLabel: string
  idPrefix: string
  existingSeries: string[]
}) {
  const fieldClass = 'mt-2 min-h-11 w-full border-2 border-black bg-[#0b0d13] px-3 text-sm font-medium normal-case text-white outline-none focus:border-violet-300'
  const labelClass = 'text-[10px] font-black uppercase tracking-wider text-muted'
  const matchedSeries = existingSeries.find(
    (series) => series.toLocaleLowerCase() === form.series_name.trim().toLocaleLowerCase(),
  ) ?? ''

  return (
    <form className="grid gap-3" onSubmit={onSubmit}>
      <label className={labelClass} htmlFor={`${idPrefix}-name`}>
        Nombre visible en español
        <input
          className={fieldClass}
          id={`${idPrefix}-name`}
          maxLength={100}
          onChange={(event) => setForm((current) => ({
            ...current,
            name: event.target.value,
            slug: current.slug || slugify(event.target.value),
          }))}
          required
          value={form.name}
        />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={labelClass} htmlFor={`${idPrefix}-existing-series`}>
          Franquicia existente
          <select
            className={fieldClass}
            id={`${idPrefix}-existing-series`}
            onChange={(event) => {
              if (event.target.value) {
                setForm((current) => ({ ...current, series_name: event.target.value }))
              }
            }}
            value={matchedSeries}
          >
            <option value="">Nueva / escribir manualmente</option>
            {existingSeries.map((series) => (
              <option key={`${idPrefix}-opt-${series}`} value={series}>
                {series}
              </option>
            ))}
          </select>
        </label>
        <label className={labelClass} htmlFor={`${idPrefix}-series`}>
          Serie / Franquicia
          <input
            className={fieldClass}
            id={`${idPrefix}-series`}
            list={`${idPrefix}-series-datalist`}
            maxLength={120}
            onChange={(event) => setForm((current) => ({ ...current, series_name: event.target.value }))}
            placeholder="Nombre de la franquicia"
            required
            value={form.series_name}
          />
          <datalist id={`${idPrefix}-series-datalist`}>
            {existingSeries.map((series) => (
              <option key={`${idPrefix}-dl-${series}`} value={series} />
            ))}
          </datalist>
        </label>
      </div>
      <label className={labelClass} htmlFor={`${idPrefix}-slug`}>
        Slug único
        <input
          className={fieldClass}
          id={`${idPrefix}-slug`}
          maxLength={100}
          onChange={(event) => setForm((current) => ({ ...current, slug: slugify(event.target.value) }))}
          required
          value={form.slug}
        />
      </label>
      <label className={labelClass} htmlFor={`${idPrefix}-description`}>
        Descripción
        <textarea
          className="mt-2 min-h-20 w-full resize-y border-2 border-black bg-[#0b0d13] px-3 py-2 text-sm font-medium normal-case text-white outline-none focus:border-violet-300"
          id={`${idPrefix}-description`}
          maxLength={2000}
          onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
          value={form.description}
        />
      </label>
      <label className={labelClass} htmlFor={`${idPrefix}-image`}>
        URL de imagen (HTTPS)
        <input
          className={fieldClass}
          id={`${idPrefix}-image`}
          onChange={(event) => setForm((current) => ({ ...current, image_url: event.target.value }))}
          placeholder="https://..."
          type="url"
          value={form.image_url}
        />
      </label>
      <div className="flex items-center gap-4 border-2 border-black bg-[#0b0d13] p-3">
        <div className="w-20 shrink-0">
          <TradingCard
            card={{
              id: form.slug || 'preview',
              name: form.name || 'Vista previa',
              series_name: form.series_name || 'Serie',
              rarity: form.rarity,
              image_url: form.image_url.trim() || null,
              is_untradeable: form.is_untradeable,
            }}
            compact
          />
        </div>
        <div className="min-w-0 flex-1 text-[11px] leading-5 text-muted">
          <p className="font-black uppercase text-white">Vista previa en tiempo real</p>
          <p className="mt-1">Verifica encuadre, rareza y estado antes de guardar los cambios.</p>
        </div>
      </div>
      <label className={labelClass} htmlFor={`${idPrefix}-rarity`}>
        Rareza
        <select
          className={fieldClass}
          id={`${idPrefix}-rarity`}
          onChange={(event) => setForm((current) => ({ ...current, rarity: event.target.value as CardRarity }))}
          value={form.rarity}
        >
          {rarityOptions.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
      </label>
      <label className="flex cursor-pointer items-center gap-3 border-2 border-black bg-[#0b0d13] px-3 py-3 text-xs font-bold text-white">
        <input
          checked={form.is_active}
          className="h-4 w-4 accent-emerald-200"
          onChange={(event) => setForm((current) => ({ ...current, is_active: event.target.checked }))}
          type="checkbox"
        />
        Carta activa en el catálogo
      </label>
      <label className="flex cursor-pointer items-center gap-3 border-2 border-black bg-[#0b0d13] px-3 py-3 text-xs font-bold text-white">
        <input
          checked={form.is_untradeable}
          className="h-4 w-4 accent-rose-300"
          onChange={(event) => setForm((current) => ({ ...current, is_untradeable: event.target.checked }))}
          type="checkbox"
        />
        <LockKeyhole aria-hidden="true" className="h-4 w-4 text-rose-300" />
        Intransferible
      </label>
      <button
        className="mt-1 min-h-12 border-2 border-black bg-emerald-200 px-4 text-sm font-black text-ink shadow-[0_3px_0_#000] disabled:opacity-50"
        disabled={isSaving || !isAuthorized}
        type="submit"
      >
        {isSaving ? 'Guardando...' : submitLabel}
      </button>
    </form>
  )
}

export function AdminPage() {
  const { session } = useAuth()
  const showToast = useToast()
  const token = session?.access_token ?? ''
  const [authorized, setAuthorized] = useState<boolean | null>(null)
  const [cards, setCards] = useState<AdminCard[]>([])
  const [existingSlugs, setExistingSlugs] = useState<Set<string>>(new Set())
  const [query, setQuery] = useState('')
  const [searchType, setSearchType] = useState<SearchType>('series')
  const [source, setSource] = useState<CatalogSource>('anilist')
  const [wiki, setWiki] = useState('')
  const [results, setResults] = useState<CatalogResult[]>([])
  const [wikiCandidates, setWikiCandidates] = useState<FandomWikiCandidate[]>([])
  const [selectedWiki, setSelectedWiki] = useState<FandomWikiCandidate | null>(null)
  const [selectedSeries, setSelectedSeries] = useState<CatalogResult | null>(null)
  const [characterQuantity, setCharacterQuantity] = useState<number | 'all'>(20)
  const [castImportStats, setCastImportStats] = useState<CastImportStats | null>(null)
  const [queue, setQueue] = useState<QueueCard[]>([])
  const [globalRarity, setGlobalRarity] = useState<CardRarity>('common')
  const [globalSeries, setGlobalSeries] = useState('')
  const [form, setForm] = useState<CardForm>(emptyForm)
  const [editingCardId, setEditingCardId] = useState<string | null>(null)
  const [isSearching, setIsSearching] = useState(false)
  const [isImportingCast, setIsImportingCast] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [isSavingBatch, setIsSavingBatch] = useState(false)
  const [isLoadingCards, setIsLoadingCards] = useState(true)
  const [pageError, setPageError] = useState('')
  const [openSections, setOpenSections] = useState({
    importSearch: true,
    importQueue: true,
    existingCards: true,
    banners: false,
    economy: false,
    minigames: false,
    quests: false,
    advent: false,
    users: false,
    reports: false,
    medals: false,
  })

  // Existing catalog filters (Lumina-inspired)
  const [catalogQuery, setCatalogQuery] = useState('')
  const [catalogSeriesQuery, setCatalogSeriesQuery] = useState('')
  const [catalogSeriesFilter, setCatalogSeriesFilter] = useState('all')
  const [catalogRarities, setCatalogRarities] = useState<Set<CardRarity>>(new Set())
  const [catalogTransferFilter, setCatalogTransferFilter] = useState<'all' | 'tradeable' | 'untradeable'>('all')
  const [catalogActiveFilter, setCatalogActiveFilter] = useState<'all' | 'active' | 'inactive'>('all')
  const [catalogSort, setCatalogSort] = useState<'newest' | 'oldest' | 'name' | 'series' | 'rarity'>('newest')
  const [visibleCatalogCount, setVisibleCatalogCount] = useState(60)

  const toggleSection = (key: keyof typeof openSections) => {
    setOpenSections((current) => ({ ...current, [key]: !current[key] }))
  }

  const jumpToSection = (key: keyof typeof openSections, elementId: string) => {
    setOpenSections((current) => ({ ...current, [key]: true }))
    window.setTimeout(() => {
      document.getElementById(elementId)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 40)
  }

  const catalogSeriesOptions = useMemo(() => {
    const counts = new Map<string, number>()
    for (const card of cards) {
      const series = card.series_name.trim()
      if (series) counts.set(series, (counts.get(series) ?? 0) + 1)
    }
    return [...counts.entries()]
      .sort((a, b) => a[0].localeCompare(b[0], 'es'))
      .map(([series, count]) => ({ series, count }))
  }, [cards])

  const filteredCatalogCards = useMemo(() => {
    const nameQuery = catalogQuery.trim().toLocaleLowerCase()
    const seriesQuery = catalogSeriesQuery.trim().toLocaleLowerCase()
    const filtered = cards.filter((card) => {
      if (catalogRarities.size > 0 && !catalogRarities.has(card.rarity)) return false
      if (catalogSeriesFilter !== 'all' && card.series_name.trim() !== catalogSeriesFilter) return false
      if (catalogTransferFilter === 'tradeable' && card.is_untradeable) return false
      if (catalogTransferFilter === 'untradeable' && !card.is_untradeable) return false
      if (catalogActiveFilter === 'active' && !card.is_active) return false
      if (catalogActiveFilter === 'inactive' && card.is_active) return false
      if (nameQuery && !`${card.name} ${card.slug}`.toLocaleLowerCase().includes(nameQuery)) return false
      if (seriesQuery && !card.series_name.toLocaleLowerCase().includes(seriesQuery)) return false
      return true
    })
    return filtered.sort((first, second) => {
      if (catalogSort === 'name') return first.name.localeCompare(second.name, 'es')
      if (catalogSort === 'series') return first.series_name.localeCompare(second.series_name, 'es')
      if (catalogSort === 'rarity') {
        const order: Record<CardRarity, number> = { mythic: 0, legendary: 1, epic: 2, rare: 3, common: 4 }
        return order[first.rarity] - order[second.rarity]
      }
      const diff = Date.parse(second.created_at) - Date.parse(first.created_at)
      return catalogSort === 'newest' ? diff : -diff
    })
  }, [
    cards,
    catalogActiveFilter,
    catalogQuery,
    catalogRarities,
    catalogSeriesFilter,
    catalogSeriesQuery,
    catalogSort,
    catalogTransferFilter,
  ])

  const toggleCatalogRarity = (rarity: CardRarity) => {
    setCatalogRarities((current) => {
      const next = new Set(current)
      if (next.has(rarity)) next.delete(rarity)
      else next.add(rarity)
      return next
    })
  }

  const clearCatalogFilters = () => {
    setCatalogQuery('')
    setCatalogSeriesQuery('')
    setCatalogSeriesFilter('all')
    setCatalogRarities(new Set())
    setCatalogTransferFilter('all')
    setCatalogActiveFilter('all')
    setCatalogSort('newest')
  }

  const loadCards = useCallback(async () => {
    if (!token) return
    const response = await apiRequest<{ cards: AdminCard[] }>('/api/admin/cards', token)
    setCards(response.cards)
  }, [token])

  const loadSlugs = useCallback(async () => {
    if (!token) return
    const response = await apiRequest<{ slugs: string[] }>('/api/admin/cards/slugs', token)
    setExistingSlugs(new Set(response.slugs))
  }, [token])

  useEffect(() => {
    if (!token) return
    let active = true

    void apiRequest<{ isAdmin: boolean }>('/api/admin/me', token)
      .then(async () => {
        if (!active) return
        setAuthorized(true)
        const [cardResponse, slugResponse] = await Promise.all([
          apiRequest<{ cards: AdminCard[] }>('/api/admin/cards', token),
          apiRequest<{ slugs: string[] }>('/api/admin/cards/slugs', token),
        ])
        if (active) {
          setCards(cardResponse.cards)
          setExistingSlugs(new Set(slugResponse.slugs))
        }
      })
      .catch((error: unknown) => {
        if (!active) return
        const message = error instanceof Error ? error.message : 'No se pudo verificar el acceso.'
        setAuthorized(false)
        setPageError(message)
      })
      .finally(() => {
        if (active) setIsLoadingCards(false)
      })

    return () => {
      active = false
    }
  }, [token])

  useEffect(() => {
    if (!editingCardId) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setEditingCardId(null)
        setForm(emptyForm)
      }
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [editingCardId])

  const canSearch = useMemo(() => query.trim().length >= 2, [query])
  const canSaveBatch = queue.length > 0 && queue.every((item) => (
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.slug)
    && item.name.trim().length > 0
    && item.name.length <= 100
    && item.series_name.trim().length > 0
    && item.series_name.length <= 120
    && item.description.length <= 2000
    && (!item.image_url || item.image_url.startsWith('https://'))
    && !existingSlugs.has(item.slug)
  )) && new Set(queue.map((item) => item.slug)).size === queue.length

  const searchCatalog = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canSearch || !token) return
    setIsSearching(true)
    setPageError('')
    setResults([])
    setWikiCandidates([])
    setSelectedWiki(null)
    setSelectedSeries(null)
    setCastImportStats(null)
    try {
      const backendType =
        searchType === 'character' ? 'character' : 'series'
      const params = new URLSearchParams({
        q: query.trim(),
        source,
        type: source === 'giantbomb' ? 'character' : backendType,
      })
      if (source === 'fandom_es' || source === 'fandom_en') {
        if (wiki.trim()) params.set('wiki', wiki.trim())
      }
      const response = await apiRequest<{ results: CatalogResult[]; wikis?: FandomWikiCandidate[] }>(
        `/api/catalog/search?${params.toString()}`,
        token,
      )
      setResults(response.results)
      setWikiCandidates(response.wikis ?? [])
      setSelectedWiki(null)
      if (response.results.length === 0 && (response.wikis?.length ?? 0) === 0) {
        showToast('No se encontraron resultados ni wikis candidatas.')
      }
    } catch (error) {
      console.error('Catalog search failed.', error)
      const message = error instanceof Error ? error.message : 'No se pudo completar la búsqueda.'
      setPageError(message)
      showToast(message)
    } finally {
      setIsSearching(false)
    }
  }

  const addResultsToQueue = (newResults: CatalogResult[]) => {
    const queuedSlugs = new Set(queue.map((item) => item.slug))
    const queuedIdentities = new Set(queue.map((item) => catalogIdentity(item.series_name, item.name)))
    const additions: QueueCard[] = []
    let skipped = 0

    for (const result of newResults) {
      const slug = result.slug || slugify(result.name)
      const identity = catalogIdentity(result.series, result.name)
      if (
        !slug
        || existingSlugs.has(slug)
        || queuedSlugs.has(slug)
        || queuedIdentities.has(identity)
      ) {
        skipped += 1
        continue
      }
      queuedSlugs.add(slug)
      queuedIdentities.add(identity)
      additions.push({
        key: `${result.source}:${result.id}`,
        source: result.source,
        slug,
        name: result.name,
        series_name: result.series,
        description: result.description,
        image_url: result.imageUrl,
        rarity: 'common',
        is_untradeable: false,
      })
    }

    if (additions.length > 0) setQueue((current) => [...current, ...additions])
    if (additions.length === 0 && skipped > 0) {
      showToast('No se agregaron cartas: ya existen o están en la cola.')
    } else {
      showToast(`${additions.length} carta(s) agregada(s)${skipped ? `; ${skipped} resultado(s) omitido(s)` : ''}.`)
    }
  }

  const updateQueueItem = (key: string, patch: Partial<QueueCard>) => {
    setQueue((current) => current.map((item) => item.key === key ? { ...item, ...patch } : item))
  }

  const updateQueueName = (item: QueueCard, name: string) => {
    const slug = slugify(name)
    const duplicate = slug && (
      existingSlugs.has(slug) || queue.some((queued) => queued.key !== item.key && queued.slug === slug)
    )
    if (duplicate) {
      showToast('Ese nombre genera un slug que ya está en el catálogo o en la cola.')
      return
    }
    updateQueueItem(item.key, { name, slug })
  }

  const importCast = async (result: CatalogResult) => {
    if (!token) return
    const importKey = `${result.source}:${result.id}`
    setSelectedSeries(result)
    setIsImportingCast(importKey)
    try {
      const excludeKeys = queue
        .filter((item) => slugify(item.series_name) === slugify(result.series))
        .map((item) => catalogIdentity(item.series_name, item.name))
      const response = await apiRequest<{
        results: CatalogResult[]
        skippedExisting: number
        skippedQueued: number
      }>(
        '/api/catalog/cast',
        token,
        {
          method: 'POST',
          body: JSON.stringify({
            source: result.source,
            id: result.id,
            series: result.series,
            quantity: characterQuantity,
            excludeKeys,
          }),
        },
      )
      setCastImportStats({
        series: result.series,
        skippedExisting: response.skippedExisting,
        skippedQueued: response.skippedQueued,
      })
      if (response.results.length === 0) {
        showToast(
          `No hay personajes nuevos${response.skippedExisting || response.skippedQueued
            ? `; ${response.skippedExisting} existentes y ${response.skippedQueued} en cola omitidos`
            : ''}.`,
        )
        return
      }
      addResultsToQueue(response.results)
      if (response.skippedExisting || response.skippedQueued) {
        showToast(
          `${response.skippedExisting} existentes y ${response.skippedQueued} en cola omitidos.`,
        )
      }
    } catch (error) {
      console.error('Catalog cast import failed.', error)
      const message = error instanceof Error ? error.message : 'No se pudo importar el elenco.'
      setPageError(message)
      showToast(message)
    } finally {
      setIsImportingCast(null)
    }
  }

  const importFandomCharacters = async () => {
    if (!token || !selectedWiki) return
    const importKey = `fandom:${selectedWiki.host}`
    setIsImportingCast(importKey)
    try {
      const excludeKeys = queue
        .filter((item) => slugify(item.series_name) === slugify(selectedWiki.series))
        .map((item) => catalogIdentity(item.series_name, item.name))
      const response = await apiRequest<{
        results: CatalogResult[]
        skippedExisting: number
        skippedQueued: number
      }>(
        '/api/catalog/cast',
        token,
        {
          method: 'POST',
          body: JSON.stringify({
            source: selectedWiki.host.endsWith('.es.') || selectedWiki.host.includes('fandom.es')
              ? 'fandom_es'
              : 'fandom_en',
            id: selectedWiki.host,
            series: selectedWiki.series,
            ...(selectedWiki.categoryTitle ? { category: selectedWiki.categoryTitle } : {}),
            quantity: characterQuantity,
            excludeKeys,
          }),
        },
      )
      setCastImportStats({
        series: selectedWiki.series,
        skippedExisting: response.skippedExisting,
        skippedQueued: response.skippedQueued,
      })
      if (response.results.length === 0) {
        showToast(
          `No hay personajes nuevos${response.skippedExisting || response.skippedQueued
            ? `; ${response.skippedExisting} existentes y ${response.skippedQueued} en cola omitidos`
            : ''}.`,
        )
        return
      }
      addResultsToQueue(response.results)
      if (response.skippedExisting || response.skippedQueued) {
        showToast(
          `${response.skippedExisting} existentes y ${response.skippedQueued} en cola omitidos.`,
        )
      }
    } catch (error) {
      console.error('Fandom character import failed.', error)
      const message = error instanceof Error ? error.message : 'No se pudieron cargar los personajes.'
      setPageError(message)
      showToast(message)
    } finally {
      setIsImportingCast(null)
    }
  }

  const saveCard = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!token) return
    const cardId = editingCardId
    setIsSaving(true)
    setPageError('')
    try {
      const response = await apiRequest<{ card: AdminCard }>(
        cardId ? `/api/admin/cards/${cardId}` : '/api/admin/cards',
        token,
        {
          method: cardId ? 'PATCH' : 'POST',
          body: JSON.stringify({
            ...form,
            image_url: form.image_url.trim() || null,
          }),
        },
      )
      const previousSlug = cardId ? cards.find((card) => card.id === cardId)?.slug : undefined
      setCards((current) =>
        cardId
          ? current.map((card) => (card.id === response.card.id ? response.card : card))
          : [response.card, ...current],
      )
      setExistingSlugs((current) => {
        const updated = new Set(current)
        if (previousSlug && previousSlug !== response.card.slug) updated.delete(previousSlug)
        updated.add(response.card.slug)
        return updated
      })
      setForm(emptyForm)
      setEditingCardId(null)
      showToast(cardId ? 'Cambios guardados.' : 'Carta creada en el catálogo.')
    } catch (error) {
      console.error('Card save failed.', error)
      const message = error instanceof Error ? error.message : 'No se pudo guardar la carta.'
      setPageError(message)
      showToast(message)
    } finally {
      setIsSaving(false)
    }
  }

  const saveBatch = async () => {
    if (!token || queue.length === 0) return
    setIsSavingBatch(true)
    setPageError('')
    const savedSlugs = new Set<string>()
    let inserted = 0
    let skipped = 0
    try {
      for (let offset = 0; offset < queue.length; offset += 100) {
        const batch = queue.slice(offset, offset + 100)
        const response = await apiRequest<{ inserted: number; skipped: number }>(
          '/api/admin/cards/batch',
          token,
          {
            method: 'POST',
            body: JSON.stringify({
              cards: batch.map((item) => ({
                slug: item.slug,
                name: item.name,
                series_name: item.series_name,
                description: item.description,
                image_url: item.image_url,
                rarity: item.rarity,
                is_active: true,
                is_untradeable: item.is_untradeable,
              })),
            }),
          },
        )
        inserted += response.inserted
        skipped += response.skipped
        for (const item of batch) savedSlugs.add(item.slug)
        setExistingSlugs((current) => new Set([...current, ...batch.map((item) => item.slug)]))
        setQueue((current) => current.filter((item) => !savedSlugs.has(item.slug)))
      }
      showToast(`Lote guardado: ${inserted} insertada(s), ${skipped} duplicada(s) omitida(s).`)
      try {
        await Promise.all([loadCards(), loadSlugs()])
      } catch (error) {
        console.error('Batch saved, but refreshing the admin catalog failed.', error)
        setPageError('El lote se guardó, pero no se pudo actualizar la vista del catálogo.')
      }
    } catch (error) {
      console.error('Card batch import failed.', error)
      const message = error instanceof Error ? error.message : 'No se pudo guardar el lote.'
      if (savedSlugs.size > 0) {
        setPageError(`Importación parcial: se procesaron ${savedSlugs.size} cartas. Las restantes siguen en la cola. ${message}`)
        showToast(`Importación parcial: ${savedSlugs.size} cartas procesadas.`)
      } else {
        setPageError(message)
        showToast(message)
      }
      try {
        await Promise.all([loadCards(), loadSlugs()])
      } catch (refreshError) {
        console.error('Unable to refresh admin catalog after a partial batch.', refreshError)
      }
    } finally {
      setIsSavingBatch(false)
    }
  }

  const editCard = (card: AdminCard) => {
    setEditingCardId(card.id)
    setForm({
      slug: card.slug,
      name: card.name,
      series_name: card.series_name,
      description: card.description,
      image_url: card.image_url ?? '',
      rarity: card.rarity,
      is_untradeable: card.is_untradeable,
      is_active: card.is_active,
    })
  }

  const deleteCard = async (card: AdminCard) => {
    if (!token || !window.confirm(`¿Eliminar la carta "${card.name}" del catálogo?`)) return
    try {
      await apiRequest<{ deleted: boolean }>(`/api/admin/cards/${card.id}`, token, {
        method: 'DELETE',
      })
      setCards((current) => current.filter((item) => item.id !== card.id))
      setExistingSlugs((current) => {
        const updated = new Set(current)
        updated.delete(card.slug)
        return updated
      })
      showToast('Carta eliminada.')
    } catch (error) {
      console.error('Card deletion failed.', error)
      showToast(error instanceof Error ? error.message : 'No se pudo eliminar la carta.')
    }
  }

  const toggleUntradeable = async (card: AdminCard) => {
    if (!token) return
    try {
      const response = await apiRequest<{ card: AdminCard }>(
        `/api/admin/cards/${card.id}`,
        token,
        {
          method: 'PATCH',
          body: JSON.stringify({ is_untradeable: !card.is_untradeable }),
        },
      )
      setCards((current) => current.map((item) => item.id === card.id ? response.card : item))
      showToast(
        response.card.is_untradeable
          ? 'Carta marcada como intransferible.'
          : 'Carta marcada como transferible.',
      )
    } catch (error) {
      console.error('Unable to update card transferability.', error)
      showToast(error instanceof Error ? error.message : 'No se pudo actualizar la carta.')
    }
  }

  if (authorized === false) {
    return (
      <AdminDenied
        message={
          pageError.includes('403')
            ? 'Tu cuenta no tiene el rol de administrador. Los cambios de catálogo requieren ese permiso.'
            : pageError || 'No se pudo validar el acceso administrativo.'
        }
      />
    )
  }

  return (
    <div className="mx-auto w-full max-w-7xl">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-2 inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.22em] text-violet-200">
            <ShieldCheck aria-hidden="true" className="h-4 w-4" />
            Herramientas protegidas
          </p>
          <h1 className="font-display text-4xl font-black uppercase sm:text-5xl">Administración</h1>
        </div>
        <span className="border-2 border-black bg-panel px-3 py-2 text-xs font-bold text-muted shadow-[0_3px_0_#000]">
          Catálogo de cartas
        </span>
      </div>

      {authorized === true && (
        <nav aria-label="Accesos rápidos de administración" className="mb-6 flex flex-wrap gap-2">
          <button
            className="inline-flex min-h-10 items-center gap-2 rounded-xl border-2 border-black bg-panel px-3 text-xs font-black uppercase text-white shadow-[0_3px_0_#000] hover:bg-[#181d2c]"
            onClick={() => jumpToSection('importSearch', 'admin-import')}
            type="button"
          >
            <Search aria-hidden="true" className="h-4 w-4 text-violet-200" />
            Importar cartas
          </button>
          <button
            className="inline-flex min-h-10 items-center gap-2 rounded-xl border-2 border-black bg-panel px-3 text-xs font-black uppercase text-white shadow-[0_3px_0_#000] hover:bg-[#181d2c]"
            onClick={() => jumpToSection('existingCards', 'admin-existing-cards')}
            type="button"
          >
            <Layers3 aria-hidden="true" className="h-4 w-4 text-sky-200" />
            Cartas existentes ({cards.length})
          </button>
          <button
            className="inline-flex min-h-10 items-center gap-2 rounded-xl border-2 border-black bg-panel px-3 text-xs font-black uppercase text-white shadow-[0_3px_0_#000] hover:bg-[#181d2c]"
            onClick={() => jumpToSection('banners', 'admin-banners')}
            type="button"
          >
            <Sparkles aria-hidden="true" className="h-4 w-4 text-violet-200" />
            Banners
          </button>
          <button
            className="inline-flex min-h-10 items-center gap-2 rounded-xl border-2 border-black bg-panel px-3 text-xs font-black uppercase text-white shadow-[0_3px_0_#000] hover:bg-[#181d2c]"
            onClick={() => jumpToSection('quests', 'admin-quests')}
            type="button"
          >
            <ListChecks aria-hidden="true" className="h-4 w-4 text-amber-200" />
            Misiones diarias
          </button>
          <button
            className="inline-flex min-h-10 items-center gap-2 rounded-xl border-2 border-black bg-emerald-200 px-3 text-xs font-black uppercase text-ink shadow-[0_3px_0_#000]"
            onClick={() => jumpToSection('advent', 'admin-advent-calendar')}
            type="button"
          >
            <CalendarDays aria-hidden="true" className="h-4 w-4" />
            Configurar Adviento
          </button>
          <button
            className="inline-flex min-h-10 items-center gap-2 rounded-xl border-2 border-black bg-panel px-3 text-xs font-black uppercase text-white shadow-[0_3px_0_#000] hover:bg-[#181d2c]"
            onClick={() => jumpToSection('users', 'admin-users')}
            type="button"
          >
            <Users aria-hidden="true" className="h-4 w-4 text-emerald-200" />
            Usuarios
          </button>
          <button
            className="inline-flex min-h-10 items-center gap-2 rounded-xl border-2 border-black bg-panel px-3 text-xs font-black uppercase text-white shadow-[0_3px_0_#000] hover:bg-[#181d2c]"
            onClick={() => jumpToSection('economy', 'admin-economy')}
            type="button"
          >
            <Coins aria-hidden="true" className="h-4 w-4 text-amber-200" />
            Recarga y economía
          </button>
          <button
            className="inline-flex min-h-10 items-center gap-2 rounded-xl border-2 border-black bg-panel px-3 text-xs font-black uppercase text-white shadow-[0_3px_0_#000] hover:bg-[#181d2c]"
            onClick={() => jumpToSection('minigames', 'admin-minigames')}
            type="button"
          >
            <Gamepad2 aria-hidden="true" className="h-4 w-4 text-violet-200" />
            Minijuegos
          </button>
          <button
            className="inline-flex min-h-10 items-center gap-2 rounded-xl border-2 border-black bg-panel px-3 text-xs font-black uppercase text-white shadow-[0_3px_0_#000] hover:bg-[#181d2c]"
            onClick={() => jumpToSection('medals', 'admin-medals')}
            type="button"
          >
            <Medal aria-hidden="true" className="h-4 w-4 text-amber-200" />
            Medallas
          </button>
          <button
            className="inline-flex min-h-10 items-center gap-2 rounded-xl border-2 border-black bg-panel px-3 text-xs font-black uppercase text-white shadow-[0_3px_0_#000] hover:bg-[#181d2c]"
            onClick={() => jumpToSection('reports', 'admin-reports')}
            type="button"
          >
            <Bug aria-hidden="true" className="h-4 w-4 text-rose-200" />
            Reportes
          </button>
        </nav>
      )}

      {pageError && (
        <p className="mb-5 break-words border-2 border-rose-950 bg-rose-950/40 px-4 py-3 text-sm text-rose-100">
          {pageError}
        </p>
      )}

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.1fr)_minmax(320px,0.9fr)]" id="admin-import">
        <CollapsibleAdminSection
          icon={<Search aria-hidden="true" className="h-5 w-5" />}
          onToggle={() => toggleSection('importSearch')}
          open={openSections.importSearch}
          subtitle="AniList, MyAnimeList oficial, TVMaze o Fandom en español."
          title="Buscar e importar"
        >

          <form className="grid gap-3 sm:grid-cols-[1fr_auto]" onSubmit={(event) => void searchCatalog(event)}>
            <label className="sr-only" htmlFor="catalog-query">Serie o personaje</label>
            <input
              className="min-w-0 border-2 border-black bg-[#0b0d13] px-3 py-3 text-sm text-white outline-none placeholder:text-muted focus:border-violet-300"
              id="catalog-query"
              maxLength={100}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Busca una serie o anime"
              value={query}
            />
            <button
              className="inline-flex min-h-12 items-center justify-center gap-2 border-2 border-black bg-violet-300 px-4 text-sm font-black text-ink shadow-[0_3px_0_#000] disabled:cursor-not-allowed disabled:opacity-50"
              disabled={!canSearch || isSearching || isSavingBatch || isLoadingCards || authorized !== true}
              type="submit"
            >
              {isSearching ? <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" /> : <Search aria-hidden="true" className="h-4 w-4" />}
              Buscar
            </button>
          </form>

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="text-[10px] font-black uppercase tracking-wider text-muted">
              Tipo de búsqueda
              <select
                className="mt-2 min-h-11 w-full border-2 border-black bg-[#0b0d13] px-3 text-sm font-medium normal-case text-white outline-none focus:border-violet-300"
                onChange={(event) => {
                  const nextType = event.target.value as SearchType
                  setSearchType(nextType)
                  const allowed = sourceOptionsByType[nextType]
                  if (!allowed.some((opt) => opt.value === source)) {
                    setSource(allowed[0].value)
                  }
                  setResults([])
                  setWikiCandidates([])
                  setSelectedWiki(null)
                }}
                value={searchType}
              >
                {typeOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-[10px] font-black uppercase tracking-wider text-muted">
              Fuente
              <select
                className="mt-2 min-h-11 w-full border-2 border-black bg-[#0b0d13] px-3 text-sm font-medium normal-case text-white outline-none focus:border-violet-300"
                onChange={(event) => {
                  const nextSource = event.target.value as CatalogSource
                  setSource(nextSource)
                  setResults([])
                  setWikiCandidates([])
                  setSelectedWiki(null)
                }}
                value={source}
              >
                {sourceOptionsByType[searchType].map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {(source === 'fandom_es' || source === 'fandom_en') && (
            <label className="text-[10px] font-black uppercase tracking-wider text-muted sm:col-span-2">
              Subdominio de wiki (opcional)
              <input
                className="mt-2 min-h-11 w-full border-2 border-black bg-[#0b0d13] px-3 text-sm font-medium normal-case text-white outline-none placeholder:text-muted focus:border-violet-300"
                onChange={(event) => setWiki(event.target.value)}
                placeholder="Opcional: subdominio, URL de wiki o enlace de Categoría:Personajes"
                value={wiki}
              />
            </label>
          )}
          <div className="mt-4 grid gap-3 border-2 border-black bg-[#0b0d13] p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
            <label className="text-[10px] font-black uppercase tracking-wider text-muted">
              Cantidad de personajes
              <input
                className="mt-2 min-h-11 w-full border-2 border-black bg-panel px-3 text-sm font-bold normal-case text-white outline-none focus:border-violet-300"
                max={1000}
                min={1}
                onChange={(event) => {
                  const amount = Number.parseInt(event.target.value, 10)
                  setCharacterQuantity(Number.isFinite(amount) ? Math.min(1000, Math.max(1, amount)) : 1)
                }}
                type="number"
                value={characterQuantity === 'all' ? '' : characterQuantity}
              />
            </label>
            <div className="flex flex-wrap gap-2">
              {[10, 25, 50].map((amount) => (
                <button
                  className={`min-h-10 border-2 border-black px-3 text-[10px] font-black ${
                    characterQuantity === amount ? 'bg-violet-300 text-ink' : 'bg-panel text-white'
                  }`}
                  key={amount}
                  onClick={() => setCharacterQuantity(amount)}
                  type="button"
                >
                  {amount}
                </button>
              ))}
              <button
                className={`min-h-10 border-2 border-black px-3 text-[10px] font-black ${
                  characterQuantity === 'all' ? 'bg-violet-300 text-ink' : 'bg-panel text-white'
                }`}
                onClick={() => setCharacterQuantity('all')}
                type="button"
              >
                Todos
              </button>
            </div>
          </div>
          <p className="mt-2 text-[10px] leading-5 text-muted">
            Se buscarán personajes nuevos hasta alcanzar la cantidad indicada o agotar el elenco.
          </p>

          <p className="mt-3 text-[11px] leading-5 text-muted">
            AniList permite buscar personajes de series y anime. MyAnimeList extrae su elenco con
            AniList y Jikan como fallback. TVMaze y Fandom también permiten importar personajes desde
            una serie, película o videojuego. Giant Bomb trae personajes oficiales de videojuegos.
            Wikipedia cubre personajes ficticios y artistas musicales; TheAudioDB importa cantantes y
            bandas con su foto oficial. En Fandom se prueban subdominios candidatos y puedes pegar la
            URL de una wiki o categoría.
          </p>

          {wikiCandidates.length > 0 && (
            <section className="mt-5 grid gap-3" aria-label="Wikis de Fandom encontradas">
              <h3 className="text-xs font-black uppercase tracking-wider text-violet-200">
                Wikis o series encontradas ({wikiCandidates.length})
              </h3>
              {wikiCandidates.map((candidate) => (
                <article
                  className={`flex min-w-0 items-center gap-3 border-2 border-black p-3 ${
                    selectedWiki?.host === candidate.host ? 'bg-violet-950/50' : 'bg-[#0e1119]'
                  }`}
                  key={candidate.host}
                >
                  <div className="grid h-12 w-12 shrink-0 place-items-center border border-black bg-panel text-violet-200">
                    <Search aria-hidden="true" className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate text-sm font-black">{candidate.name}</h3>
                    <p className="mt-1 truncate text-xs text-muted">{candidate.host}</p>
                  </div>
                  <button
                    className="min-h-9 shrink-0 border-2 border-black bg-violet-300 px-3 text-[10px] font-black uppercase text-ink"
                    onClick={() => setSelectedWiki(candidate)}
                    type="button"
                  >
                    {selectedWiki?.host === candidate.host ? 'Seleccionada' : 'Seleccionar'}
                  </button>
                </article>
              ))}
            </section>
          )}

          {selectedWiki && (source === 'fandom_es' || source === 'fandom_en') && (
            <div className="mt-4 border-2 border-black bg-[#0b0d13] p-4">
              <p className="text-sm font-black">{selectedWiki.name}</p>
              <p className="mt-1 text-xs text-muted">
                Se consultarán las categorías de personajes, omitiendo los ya guardados y los que estén en la cola.
              </p>
              <button
                className="mt-3 min-h-11 w-full border-2 border-black bg-emerald-200 px-3 text-xs font-black uppercase text-ink shadow-[0_3px_0_#000] disabled:opacity-50"
                disabled={isLoadingCards || authorized !== true || isSavingBatch || isImportingCast === `fandom:${selectedWiki.host}`}
                onClick={() => void importFandomCharacters()}
                type="button"
              >
                {isImportingCast === `fandom:${selectedWiki.host}`
                  ? 'Buscando personajes...'
                  : characterQuantity === 'all'
                    ? 'Cargar todos los personajes de esta serie'
                    : `Cargar hasta ${characterQuantity} personajes nuevos`}
              </button>
            </div>
          )}

          {castImportStats && (
            <p className="mt-4 border-2 border-black bg-emerald-950/40 px-3 py-2 text-xs font-bold text-emerald-100">
              {castImportStats.series}: {castImportStats.skippedExisting} personaje(s) ya existen en el catálogo
              {` y ${castImportStats.skippedQueued} ya estaban en la cola`} (omitidos).
            </p>
          )}

          {results.length > 0 && searchType === 'character' && (
            <button
              className="mt-5 min-h-10 w-full border-2 border-black bg-violet-300 px-4 text-xs font-black uppercase text-ink shadow-[0_3px_0_#000]"
              disabled={isLoadingCards || authorized !== true || isSavingBatch}
              onClick={() => addResultsToQueue(results)}
              type="button"
            >
              Agregar todos los resultados ({results.length})
            </button>
          )}

          <div className="mt-4 grid min-w-0 gap-3">
            {results.map((result) => {
              const castKey = `${result.source}:${result.id}`
              return (
                <article
                  className={`flex min-w-0 items-center gap-3 border-2 border-black bg-[#0e1119] p-3 ${
                    searchType !== 'character' ? 'cursor-pointer' : ''
                  }`}
                  key={castKey}
                >
                  <button
                    className="flex min-w-0 flex-1 items-center gap-3 text-left disabled:opacity-100"
                    disabled={searchType !== 'series'}
                    onClick={() => {
                      if (searchType !== 'character') setSelectedSeries(result)
                    }}
                    type="button"
                  >
                    <CatalogImage className="h-16 w-12 shrink-0" src={result.imageUrl} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-black">{result.name}</span>
                      <span className="mt-1 block truncate text-xs text-muted">{result.series}</span>
                      <span className="mt-1 inline-block text-[9px] font-bold uppercase tracking-wider text-violet-200">
                        {result.source}
                      </span>
                    </span>
                  </button>
                  <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                    {result.sourceUrl && (
                      <a
                        aria-label="Abrir fuente original"
                        className="grid h-9 w-9 place-items-center border-2 border-black text-muted hover:bg-panel-raised hover:text-white"
                        href={result.sourceUrl}
                        rel="noreferrer"
                        target="_blank"
                      >
                        <ExternalLink aria-hidden="true" className="h-4 w-4" />
                      </a>
                    )}
                    {searchType !== 'character' && (
                      <button
                        aria-label={`Ver y extraer personajes de ${result.name}`}
                        className="flex min-h-9 items-center justify-center gap-1 border-2 border-black bg-panel px-2 text-violet-200 disabled:opacity-50"
                        disabled={isImportingCast === castKey || isSavingBatch}
                        onClick={() => void importCast(result)}
                        title="Ver / extraer personajes"
                        type="button"
                      >
                        {isImportingCast === castKey
                          ? <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
                          : <Users aria-hidden="true" className="h-4 w-4" />}
                        <span className="text-[9px] font-black uppercase text-white">
                          {isImportingCast === castKey ? 'Buscando...' : 'Ver / extraer'}
                        </span>
                      </button>
                    )}
                    {searchType === 'character' && (
                      <button
                        aria-label={`Agregar ${result.name} a la cola`}
                        className="grid h-9 w-9 place-items-center border-2 border-black bg-violet-300 text-ink"
                        disabled={isLoadingCards || authorized !== true || isSavingBatch}
                        onClick={() => addResultsToQueue([result])}
                        title="Agregar a la cola"
                        type="button"
                      >
                        <Plus aria-hidden="true" className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </article>
              )
            })}
          </div>

          {selectedSeries && searchType !== 'character' && (
            <section className="mt-4 border-2 border-black bg-[#0b0d13] p-4" aria-label="Detalle de serie seleccionada">
              <div className="flex items-start gap-3">
                <CatalogImage className="h-20 w-14 shrink-0" src={selectedSeries.imageUrl} />
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-black">{selectedSeries.name}</h3>
                  <p className="mt-2 text-xs leading-5 text-muted">
                    {selectedSeries.description || 'Sin descripción disponible.'}
                  </p>
                </div>
              </div>
              <button
                className="mt-4 min-h-11 w-full border-2 border-black bg-emerald-200 px-3 text-xs font-black uppercase text-ink shadow-[0_3px_0_#000] disabled:opacity-50"
                disabled={isLoadingCards || authorized !== true || isSavingBatch || isImportingCast === `${selectedSeries.source}:${selectedSeries.id}`}
                onClick={() => void importCast(selectedSeries)}
                type="button"
              >
                {isImportingCast === `${selectedSeries.source}:${selectedSeries.id}`
                  ? 'Buscando personajes...'
                  : characterQuantity === 'all'
                    ? 'Extraer todos los personajes'
                    : `Extraer hasta ${characterQuantity} personajes nuevos`}
              </button>
            </section>
          )}
        </CollapsibleAdminSection>

        <CollapsibleAdminSection
          accentClass="text-emerald-200"
          badge={`${queue.length} en lote`}
          icon={<Plus aria-hidden="true" className="h-5 w-5" />}
          onToggle={() => toggleSection('importQueue')}
          open={openSections.importQueue}
          subtitle="Prepara lotes o crea cartas manuales individuales."
          title="Cola de importación"
        >
          {queue.length > 0 && (
            <div className="mb-4 flex justify-end">
              <button
                className="inline-flex min-h-9 items-center gap-1.5 border-2 border-black bg-[#0b0d13] px-3 text-[10px] font-black uppercase text-rose-200 hover:bg-rose-300 hover:text-ink"
                disabled={isSavingBatch}
                onClick={() => setQueue([])}
                type="button"
              >
                <X aria-hidden="true" className="h-3.5 w-3.5" />
                Vaciar cola ({queue.length})
              </button>
            </div>
          )}

          {queue.length > 0 && (
            <>
              <div className="mb-4 grid gap-3 border-2 border-black bg-[#0b0d13] p-3 sm:grid-cols-2">
                <label className="text-[10px] font-black uppercase tracking-wider text-muted">
                  Aplicar rareza a todos
                  <select
                    className="mt-2 min-h-10 w-full border-2 border-black bg-panel px-2 text-xs font-bold normal-case text-white"
                    disabled={isSavingBatch}
                    onChange={(event) => {
                      const rarity = event.target.value as CardRarity
                      setGlobalRarity(rarity)
                      setQueue((current) => current.map((item) => ({ ...item, rarity })))
                    }}
                    value={globalRarity}
                  >
                    {rarityOptions.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </label>
                <label className="text-[10px] font-black uppercase tracking-wider text-muted">
                  Franquicia existente para el lote
                  <select
                    className="mt-2 min-h-10 w-full border-2 border-black bg-panel px-2 text-xs font-bold normal-case text-white"
                    disabled={isSavingBatch}
                    onChange={(event) => {
                      const nextSeries = event.target.value
                      setGlobalSeries(nextSeries)
                      if (nextSeries) {
                        setQueue((current) => current.map((item) => ({ ...item, series_name: nextSeries })))
                      }
                    }}
                    value={globalSeries}
                  >
                    <option value="">Conservar serie individual</option>
                    {catalogSeriesOptions.map((item) => (
                      <option key={`batch-series-${item.series}`} value={item.series}>
                        {item.series} ({item.count})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex cursor-pointer items-center gap-2 border-2 border-black bg-panel px-3 py-3 text-[10px] font-black uppercase tracking-wider text-white sm:col-span-2">
                  <input
                    className="h-4 w-4 accent-rose-300"
                    checked={queue.length > 0 && queue.every((item) => item.is_untradeable)}
                    disabled={isSavingBatch}
                    onChange={(event) => setQueue((current) => current.map((item) => ({
                      ...item,
                      is_untradeable: event.target.checked,
                    })))}
                    type="checkbox"
                  />
                  Marcar todos como intransferibles
                </label>
              </div>
              <datalist id="queue-series-list">
                {catalogSeriesOptions.map((item) => (
                  <option key={`q-dl-${item.series}`} value={item.series} />
                ))}
              </datalist>

              <div className="grid max-h-[34rem] gap-3 overflow-y-auto overflow-x-hidden pr-1">
                {queue.map((item) => (
                  <article className="grid min-w-0 gap-3 border-2 border-black bg-[#0e1119] p-3" key={item.key}>
                    <div className="flex min-w-0 items-start gap-3">
                      <CatalogImage className="h-16 w-12 shrink-0" src={item.image_url} />
                      <div className="min-w-0 flex-1">
                        <label className="block text-[9px] font-black uppercase tracking-wider text-muted">
                          Nombre en español
                          <input
                            className="mt-1 min-h-9 w-full min-w-0 border-2 border-black bg-[#0b0d13] px-2 text-xs font-bold normal-case text-white outline-none focus:border-violet-300"
                            maxLength={100}
                            disabled={isSavingBatch}
                            onChange={(event) => updateQueueName(item, event.target.value)}
                            value={item.name}
                          />
                        </label>
                      </div>
                      <button
                        aria-label={`Quitar ${item.name} de la cola`}
                        className="grid h-8 w-8 shrink-0 place-items-center border-2 border-black text-muted hover:bg-rose-300 hover:text-ink"
                        disabled={isSavingBatch}
                        onClick={() => setQueue((current) => current.filter((queued) => queued.key !== item.key))}
                        type="button"
                      >
                        <X aria-hidden="true" className="h-4 w-4" />
                      </button>
                    </div>
                    <label className="text-[9px] font-black uppercase tracking-wider text-muted">
                      Serie / Franquicia
                      <input
                        className="mt-1 min-h-9 w-full min-w-0 border-2 border-black bg-[#0b0d13] px-2 text-xs font-medium normal-case text-white outline-none focus:border-violet-300"
                        disabled={isSavingBatch}
                        list="queue-series-list"
                        maxLength={120}
                        onChange={(event) => updateQueueItem(item.key, { series_name: event.target.value })}
                        value={item.series_name}
                      />
                    </label>
                    <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
                      <label className="text-[9px] font-black uppercase tracking-wider text-muted">
                        Rareza
                        <select
                          className="mt-1 min-h-9 w-full border-2 border-black bg-[#0b0d13] px-2 text-xs font-medium normal-case text-white"
                          disabled={isSavingBatch}
                          onChange={(event) => updateQueueItem(item.key, { rarity: event.target.value as CardRarity })}
                          value={item.rarity}
                        >
                          {rarityOptions.map((option) => (
                            <option key={option.value} value={option.value}>{option.label}</option>
                          ))}
                        </select>
                      </label>
                      <label className="flex cursor-pointer items-center gap-2 self-end border-2 border-black bg-[#0b0d13] px-3 py-2 text-[9px] font-black uppercase tracking-wider text-white">
                        <input
                          checked={item.is_untradeable}
                          className="h-4 w-4 accent-rose-300"
                          disabled={isSavingBatch}
                          onChange={(event) => updateQueueItem(item.key, { is_untradeable: event.target.checked })}
                          type="checkbox"
                        />
                        Intransferible
                      </label>
                    </div>
                    <span className="truncate text-[9px] font-bold uppercase tracking-wider text-violet-200">
                      {item.source} · {item.slug}
                    </span>
                  </article>
                ))}
              </div>
              {queue.some((item) => (
                  !item.name.trim() || !item.series_name.trim() || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.slug)
              )) && (
                <p className="mt-3 text-xs font-bold text-rose-200">
                  Completa los nombres y series y verifica que todos los slugs sean únicos.
                </p>
              )}
              <button
                className="mt-4 min-h-12 w-full border-2 border-black bg-emerald-200 px-4 text-sm font-black text-ink shadow-[0_3px_0_#000] disabled:opacity-50"
                disabled={isSavingBatch || isImportingCast !== null || isLoadingCards || authorized !== true || !canSaveBatch}
                onClick={() => void saveBatch()}
                type="button"
              >
                {isSavingBatch ? 'Guardando lote...' : `Guardar lote (${queue.length} cartas)`}
              </button>
            </>
          )}

          {queue.length === 0 && (
            <p className="border-2 border-dashed border-black bg-[#0b0d13] p-5 text-sm text-muted">
              Agrega resultados de búsqueda o importa el elenco de una serie para preparar un lote.
            </p>
          )}

          <details className="mt-6 border-t-2 border-black pt-4">
            <summary className="cursor-pointer text-sm font-black uppercase text-violet-200">
              Creación manual individual
            </summary>
            <p className="mb-4 mt-3 text-xs text-muted">
              Crea una carta personalizada sin añadirla al lote.
            </p>
            <CardEditorForm
              existingSeries={catalogSeriesOptions.map((item) => item.series)}
              form={form}
              idPrefix="manual-card"
              isSaving={isSaving}
              isAuthorized={authorized === true}
              onSubmit={(event) => void saveCard(event)}
              setForm={setForm}
              submitLabel="Crear carta"
            />
          </details>
        </CollapsibleAdminSection>
      </div>

      <div className="mt-6 grid gap-6">
        <CollapsibleAdminSection
          accentClass="text-sky-200"
          badge={`${filteredCatalogCards.length} / ${cards.length}`}
          eyebrow="Administración de catálogo"
          icon={<Layers3 aria-hidden="true" className="h-5 w-5" />}
          id="admin-existing-cards"
          onToggle={() => toggleSection('existingCards')}
          open={openSections.existingCards}
          subtitle="Filtra por personaje, franquicia o rareza y haz clic en cualquier carta para editarla."
          title="Cartas existentes"
        >
          <div className="mb-5 grid gap-3 rounded-2xl border-2 border-black bg-[#0b0d13] p-3.5 sm:p-4">
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              <label className="relative min-w-0">
                <span className="sr-only">Buscar personaje o slug</span>
                <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
                <input
                  className="min-h-10 w-full rounded-xl border-2 border-black bg-panel pl-9 pr-3 text-xs font-medium text-white outline-none placeholder:text-muted focus:border-violet-300"
                  onChange={(event) => {
                    setCatalogQuery(event.target.value)
                    setVisibleCatalogCount(60)
                  }}
                  placeholder="Buscar personaje o slug..."
                  value={catalogQuery}
                />
              </label>
              <label className="relative min-w-0">
                <span className="sr-only">Buscar franquicia</span>
                <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
                <input
                  className="min-h-10 w-full rounded-xl border-2 border-black bg-panel pl-9 pr-3 text-xs font-medium text-white outline-none placeholder:text-muted focus:border-violet-300"
                  onChange={(event) => {
                    setCatalogSeriesQuery(event.target.value)
                    setVisibleCatalogCount(60)
                  }}
                  placeholder="Buscar franquicia o serie..."
                  value={catalogSeriesQuery}
                />
              </label>
              <select
                aria-label="Filtrar por franquicia"
                className="min-h-10 w-full rounded-xl border-2 border-black bg-panel px-3 text-xs font-bold text-white outline-none focus:border-violet-300"
                onChange={(event) => {
                  setCatalogSeriesFilter(event.target.value)
                  setVisibleCatalogCount(60)
                }}
                value={catalogSeriesFilter}
              >
                <option value="all">Todas las franquicias ({catalogSeriesOptions.length})</option>
                {catalogSeriesOptions.map((item) => (
                  <option key={item.series} value={item.series}>
                    {item.series} ({item.count})
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <select
                  aria-label="Filtrar por transferibilidad"
                  className="min-h-10 w-full rounded-xl border-2 border-black bg-panel px-2.5 text-xs font-bold text-white outline-none focus:border-violet-300"
                  onChange={(event) => setCatalogTransferFilter(event.target.value as typeof catalogTransferFilter)}
                  value={catalogTransferFilter}
                >
                  <option value="all">Transferible: Todas</option>
                  <option value="tradeable">Transferibles</option>
                  <option value="untradeable">Intransferibles</option>
                </select>
                <select
                  aria-label="Filtrar por estado"
                  className="min-h-10 w-full rounded-xl border-2 border-black bg-panel px-2.5 text-xs font-bold text-white outline-none focus:border-violet-300"
                  onChange={(event) => setCatalogActiveFilter(event.target.value as typeof catalogActiveFilter)}
                  value={catalogActiveFilter}
                >
                  <option value="all">Estado: Todas</option>
                  <option value="active">Activas</option>
                  <option value="inactive">Inactivas</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  className={`min-h-8 rounded-lg border-2 border-black px-2.5 text-[10px] font-black uppercase ${
                    catalogRarities.size === 0 ? 'bg-violet-300 text-ink' : 'bg-panel text-muted hover:text-white'
                  }`}
                  onClick={() => setCatalogRarities(new Set())}
                  type="button"
                >
                  Todas
                </button>
                {rarityOptions.map((option) => {
                  const active = catalogRarities.has(option.value)
                  return (
                    <button
                      aria-pressed={active}
                      className={`min-h-8 rounded-lg border-2 border-black px-2.5 text-[10px] font-black uppercase transition ${
                        active
                          ? option.pillClass
                          : 'bg-panel text-muted hover:text-white'
                      }`}
                      key={option.value}
                      onClick={() => toggleCatalogRarity(option.value)}
                      type="button"
                    >
                      {option.short} · {option.label}
                    </button>
                  )
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Ordenar catálogo"
                  className="min-h-9 rounded-lg border-2 border-black bg-panel px-2.5 text-xs font-bold text-white outline-none focus:border-violet-300"
                  onChange={(event) => setCatalogSort(event.target.value as typeof catalogSort)}
                  value={catalogSort}
                >
                  <option value="newest">Más recientes</option>
                  <option value="oldest">Más antiguas</option>
                  <option value="name">Nombre A→Z</option>
                  <option value="series">Franquicia A→Z</option>
                  <option value="rarity">Rareza</option>
                </select>
                <button
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border-2 border-black bg-panel px-3 text-[10px] font-black uppercase text-white hover:bg-[#1e2436]"
                  disabled={isLoadingCards}
                  onClick={() => void loadCards()}
                  type="button"
                >
                  <RefreshCw aria-hidden="true" className={`h-3.5 w-3.5 ${isLoadingCards ? 'animate-spin' : ''}`} />
                  Actualizar
                </button>
                {(catalogQuery || catalogSeriesQuery || catalogSeriesFilter !== 'all' || catalogRarities.size > 0 || catalogTransferFilter !== 'all' || catalogActiveFilter !== 'all') && (
                  <button
                    className="min-h-9 rounded-lg border-2 border-black bg-rose-950/60 px-3 text-[10px] font-black uppercase text-rose-100 hover:bg-rose-300 hover:text-ink"
                    onClick={clearCatalogFilters}
                    type="button"
                  >
                    Limpiar filtros
                  </button>
                )}
              </div>
            </div>
            <p className="text-[10px] font-bold text-muted">
              Mostrando {Math.min(visibleCatalogCount, filteredCatalogCards.length)} de {filteredCatalogCards.length} coincidencia(s) ({cards.length} cartas totales en catálogo). Haz clic en una carta o en Editar para modificar su foto, rareza o datos.
            </p>
          </div>

          {isLoadingCards ? (
            <div className="flex items-center gap-2 py-10 text-sm text-muted">
              <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
              Cargando catálogo...
            </div>
          ) : cards.length === 0 ? (
            <p className="border-2 border-black bg-[#0b0d13] p-5 text-sm text-muted">
              Todavía no hay cartas en el catálogo.
            </p>
          ) : filteredCatalogCards.length === 0 ? (
            <p className="border-2 border-black bg-[#0b0d13] p-5 text-sm text-muted">
              No hay cartas que coincidan con esos filtros.
            </p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                {filteredCatalogCards.slice(0, visibleCatalogCount).map((card) => (
                  <div className="flex min-w-0 flex-col items-center gap-2.5" key={card.id}>
                    <button
                      aria-label={`Editar ${card.name}`}
                      className="group relative w-full max-w-[190px] cursor-pointer rounded-2xl text-left transition hover:-translate-y-0.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-300"
                      onClick={() => editCard(card)}
                      title="Clic para editar carta"
                      type="button"
                    >
                      <TradingCard card={card} compact />
                      {!card.is_active && (
                        <span className="absolute bottom-14 right-2 rounded-md border border-black bg-amber-300 px-1.5 py-0.5 text-[8px] font-black uppercase text-ink">
                          Inactiva
                        </span>
                      )}
                    </button>
                    <button
                      className={`inline-flex min-h-9 w-full max-w-[190px] items-center justify-center gap-2 border-2 border-black px-2 text-[10px] font-black uppercase tracking-wide shadow-[0_3px_0_#000] ${
                        card.is_untradeable
                          ? 'bg-rose-300 text-ink'
                          : 'bg-[#0b0d13] text-muted hover:text-white'
                      }`}
                      onClick={() => void toggleUntradeable(card)}
                      type="button"
                    >
                      <LockKeyhole aria-hidden="true" className="h-3.5 w-3.5" />
                      {card.is_untradeable ? 'Quitar bloqueo' : 'Marcar intransferible'}
                    </button>
                    <div className="grid w-full max-w-[190px] grid-cols-2 gap-2">
                      <button
                        className="inline-flex min-h-9 items-center justify-center gap-1 border-2 border-black bg-[#0b0d13] text-[10px] font-bold text-muted hover:text-white"
                        onClick={() => editCard(card)}
                        type="button"
                      >
                        <Pencil aria-hidden="true" className="h-3 w-3" />
                        Editar
                      </button>
                      <button
                        className="inline-flex min-h-9 items-center justify-center gap-1 border-2 border-black bg-[#0b0d13] text-[10px] font-bold text-rose-200 hover:bg-rose-300 hover:text-ink"
                        onClick={() => void deleteCard(card)}
                        type="button"
                      >
                        <Trash2 aria-hidden="true" className="h-3 w-3" />
                        Eliminar
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              {filteredCatalogCards.length > visibleCatalogCount && (
                <div className="mt-6 flex flex-wrap justify-center gap-3">
                  <button
                    className="min-h-10 border-2 border-black bg-violet-300 px-5 text-xs font-black uppercase text-ink shadow-[0_3px_0_#000]"
                    onClick={() => setVisibleCatalogCount((count) => count + 60)}
                    type="button"
                  >
                    Mostrar 60 más ({filteredCatalogCards.length - visibleCatalogCount} restantes)
                  </button>
                  <button
                    className="min-h-10 border-2 border-black bg-[#0b0d13] px-4 text-xs font-black uppercase text-white shadow-[0_3px_0_#000]"
                    onClick={() => setVisibleCatalogCount(filteredCatalogCards.length)}
                    type="button"
                  >
                    Mostrar todas
                  </button>
                </div>
              )}
            </>
          )}
        </CollapsibleAdminSection>

        {authorized === true && (
          <AdminBannersPanel
            cards={cards}
            onToggle={() => toggleSection('banners')}
            open={openSections.banners}
            token={token}
          />
        )}
        {authorized === true && (
          <AdminQuestsPanel
            onToggle={() => toggleSection('quests')}
            open={openSections.quests}
            token={token}
          />
        )}
        {authorized === true && (
          <AdminAdventCalendarPanel
            onToggle={() => toggleSection('advent')}
            open={openSections.advent}
            token={token}
          />
        )}
        {authorized === true && (
          <AdminUsersPanel
            cards={cards}
            onToggle={() => toggleSection('users')}
            open={openSections.users}
            token={token}
          />
        )}
        {authorized === true && (
          <AdminEconomyPanel
            onToggle={() => toggleSection('economy')}
            open={openSections.economy}
            token={token}
          />
        )}
        {authorized === true && (
          <AdminMinigamesPanel
            onToggle={() => toggleSection('minigames')}
            open={openSections.minigames}
            token={token}
          />
        )}
        {authorized === true && (
          <AdminMedalsPanel
            onToggle={() => toggleSection('medals')}
            open={openSections.medals}
            token={token}
          />
        )}
        {authorized === true && (
          <AdminReportsPanel
            onToggle={() => toggleSection('reports')}
            open={openSections.reports}
            token={token}
          />
        )}
      </div>

      {editingCardId && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/80 p-3 sm:p-6"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setEditingCardId(null)
              setForm(emptyForm)
            }
          }}
        >
          <section
            aria-labelledby="edit-card-title"
            aria-modal="true"
            className="my-auto max-h-[calc(100dvh-1.5rem)] w-full max-w-xl overflow-y-auto border-2 border-black bg-panel p-5 shadow-[0_8px_0_#000] sm:max-h-[calc(100dvh-3rem)] sm:p-6"
            role="dialog"
          >
            <div className="mb-5 flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-black uppercase" id="edit-card-title">Editar carta</h2>
                <p className="mt-1 text-xs text-muted">Actualiza los datos del catálogo.</p>
              </div>
              <button
                aria-label="Cerrar edición"
                className="grid h-9 w-9 shrink-0 place-items-center border-2 border-black text-muted hover:text-white"
                onClick={() => {
                  setEditingCardId(null)
                  setForm(emptyForm)
                }}
                type="button"
              >
                <X aria-hidden="true" className="h-4 w-4" />
              </button>
            </div>
            <CardEditorForm
              existingSeries={catalogSeriesOptions.map((item) => item.series)}
              form={form}
              idPrefix="edit-card"
              isSaving={isSaving}
              isAuthorized={authorized === true}
              onSubmit={(event) => void saveCard(event)}
              setForm={setForm}
              submitLabel="Guardar cambios"
            />
            <button
              className="mt-3 min-h-11 w-full border-2 border-black bg-panel px-4 text-sm font-bold text-muted hover:text-white"
              onClick={() => {
                setEditingCardId(null)
                setForm(emptyForm)
              }}
              type="button"
            >
              Cancelar
            </button>
          </section>
        </div>
      )}
    </div>
  )
}
