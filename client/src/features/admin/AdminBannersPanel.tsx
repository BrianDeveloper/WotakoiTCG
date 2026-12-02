import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { LoaderCircle, Pencil, Plus, Radio, Save } from 'lucide-react'
import type { CardRarity } from '../../components/cards/TradingCard'
import { useToast } from '../../components/toast/useToast'
import { apiRequest } from '../../lib/api'

type BannerCardOption = {
  id: string
  name: string
  series_name: string
  rarity: CardRarity
  is_active: boolean
}

type BannerRecord = {
  id: string
  slug: string
  name: string
  description: string
  background_url: string | null
  pool_mode: 'dynamic' | 'selected'
  is_active: boolean
  starts_at: string | null
  ends_at: string | null
  cost_tickets: number
  daily_pull_limit: number
  banner_rates: Array<{ rarity: CardRarity; rate: number | string }>
  banner_pool_cards: Array<{ card_id: string }>
  banner_featured_cards: Array<{ card_id: string; display_order: number }>
}

type BannerForm = {
  slug: string
  name: string
  description: string
  background_url: string
  pool_mode: 'dynamic' | 'selected'
  is_active: boolean
  starts_at: string
  ends_at: string
  cost_tickets: string
  daily_pull_limit: string
  rates: Record<CardRarity, string>
  featured_card_ids: string[]
  pool_card_ids: string[]
}

const rarityOptions: Array<{ value: CardRarity; label: string }> = [
  { value: 'common', label: 'Común' },
  { value: 'rare', label: 'Rara' },
  { value: 'epic', label: 'Épica' },
  { value: 'legendary', label: 'Legendaria' },
  { value: 'mythic', label: 'Mítica' },
]

const defaultRates: Record<CardRarity, string> = {
  common: '0.6',
  rare: '0.25',
  epic: '0.1',
  legendary: '0.04',
  mythic: '0.01',
}

function emptyBannerForm(): BannerForm {
  return {
    slug: '',
    name: '',
    description: '',
    background_url: '',
    pool_mode: 'selected',
    is_active: false,
    starts_at: '',
    ends_at: '',
    cost_tickets: '1',
    daily_pull_limit: '10',
    rates: { ...defaultRates },
    featured_card_ids: [],
    pool_card_ids: [],
  }
}

function slugify(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 90)
}

function toLocalDateTime(value: string | null) {
  if (!value) return ''
  const date = new Date(value)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16)
}

function toIsoDateTime(value: string) {
  return value ? new Date(value).toISOString() : null
}

function toggleId(current: string[], id: string) {
  return current.includes(id) ? current.filter((value) => value !== id) : [...current, id]
}

export function AdminBannersPanel({
  token,
  cards,
}: {
  token: string
  cards: BannerCardOption[]
}) {
  const showToast = useToast()
  const [banners, setBanners] = useState<BannerRecord[]>([])
  const [form, setForm] = useState<BannerForm>(emptyBannerForm)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [savingPermanentRates, setSavingPermanentRates] = useState(false)
  const [permanentRates, setPermanentRates] = useState<Record<CardRarity, string>>({
    ...defaultRates,
  })
  const [error, setError] = useState('')

  const loadBanners = useCallback(async () => {
    setLoading(true)
    try {
      const [result, permanent] = await Promise.all([
        apiRequest<{ banners: BannerRecord[] }>('/api/admin/banners', token),
        apiRequest<{ rates: Array<{ rarity: CardRarity; rate: number | string }> }>(
          '/api/admin/banners/permanent/rates',
          token,
        ),
      ])
      setBanners(result.banners)
      const nextPermanentRates = { ...defaultRates }
      for (const rate of permanent.rates) nextPermanentRates[rate.rarity] = String(rate.rate)
      setPermanentRates(nextPermanentRates)
      setError('')
    } catch (loadError) {
      console.error('Unable to load limited banners.', loadError)
      setError(loadError instanceof Error ? loadError.message : 'No se pudieron cargar los banners.')
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    void Promise.resolve().then(loadBanners)
  }, [loadBanners])

  const editBanner = (banner: BannerRecord) => {
    const rates = { ...defaultRates }
    for (const rate of banner.banner_rates) rates[rate.rarity] = String(rate.rate)
    setForm({
      slug: banner.slug,
      name: banner.name,
      description: banner.description,
      background_url: banner.background_url ?? '',
      pool_mode: banner.pool_mode,
      is_active: banner.is_active,
      starts_at: toLocalDateTime(banner.starts_at),
      ends_at: toLocalDateTime(banner.ends_at),
      cost_tickets: String(banner.cost_tickets),
      daily_pull_limit: String(banner.daily_pull_limit),
      rates,
      featured_card_ids: banner.banner_featured_cards
        .sort((left, right) => left.display_order - right.display_order)
        .map((item) => item.card_id),
      pool_card_ids: banner.banner_pool_cards.map((item) => item.card_id),
    })
    setEditingId(banner.id)
    window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' })
  }

  const saveBanner = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSaving(true)
    setError('')
    try {
      const payload = {
        ...form,
        background_url: form.background_url.trim() || null,
        starts_at: toIsoDateTime(form.starts_at),
        ends_at: toIsoDateTime(form.ends_at),
        cost_tickets: Number(form.cost_tickets),
        daily_pull_limit: Number(form.daily_pull_limit),
        rates: rarityOptions.map(({ value }) => ({
          rarity: value,
          rate: Number(form.rates[value]),
        })),
      }
      const path = editingId ? `/api/admin/banners/${editingId}` : '/api/admin/banners'
      await apiRequest<{ bannerId: string }>(path, token, {
        method: editingId ? 'PATCH' : 'POST',
        body: JSON.stringify(payload),
      })
      showToast(editingId ? 'Banner actualizado.' : 'Banner limitado creado.')
      setForm(emptyBannerForm())
      setEditingId(null)
      await loadBanners()
    } catch (saveError) {
      console.error('Unable to save limited banner.', saveError)
      setError(saveError instanceof Error ? saveError.message : 'No se pudo guardar el banner.')
    } finally {
      setSaving(false)
    }
  }

  const savePermanentRates = async () => {
    setSavingPermanentRates(true)
    setError('')
    try {
      await apiRequest<{ saved: boolean }>(
        '/api/admin/banners/permanent/rates',
        token,
        {
          method: 'PUT',
          body: JSON.stringify({
            rates: rarityOptions.map(({ value }) => ({
              rarity: value,
              rate: Number(permanentRates[value]),
            })),
          }),
        },
      )
      showToast('Tasas del banner permanente guardadas.')
      await loadBanners()
    } catch (saveError) {
      console.error('Unable to save permanent banner rates.', saveError)
      setError(saveError instanceof Error ? saveError.message : 'No se pudieron guardar las tasas.')
    } finally {
      setSavingPermanentRates(false)
    }
  }

  const activeCards = cards.filter((card) => card.is_active)

  return (
    <section className="mt-10 scroll-mt-24 border-t-2 border-black pt-8" id="admin-banners">
      <div className="mb-5">
        <p className="text-[10px] font-black uppercase tracking-[0.22em] text-violet-200">
          Administración de banners
        </p>
        <h2 className="mt-1 font-display text-2xl font-black uppercase">Banners limitados</h2>
        <p className="mt-2 max-w-3xl text-xs leading-5 text-muted">
          Configura fechas, fondo, tasas de rareza y cartas. Los cambios se guardan en una sola transacción.
        </p>
      </div>

      {error && (
        <p className="mb-4 border-2 border-rose-950 bg-rose-950/40 px-4 py-3 text-sm text-rose-100">
          {error}
        </p>
      )}

      <div className="mb-6 border-2 border-black bg-panel p-4 shadow-[0_5px_0_#000] sm:p-5">
        <div className="mb-4">
          <h3 className="font-display text-lg font-black uppercase">Banner permanente · tasas</h3>
          <p className="mt-1 text-[10px] leading-4 text-muted">
            El pool incluye automáticamente todas las cartas activas. Solo activa rarezas con cartas existentes.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-5">
          {rarityOptions.map(({ value, label }) => (
            <label className="text-[9px] font-bold text-muted" key={`permanent-${value}`}>
              {label}
              <input
                className="mt-1 min-h-10 w-full min-w-0 border-2 border-black bg-[#0b0d13] px-2 text-xs text-white outline-none focus:border-violet-300"
                max={1}
                min={0}
                onChange={(event) =>
                  setPermanentRates((current) => ({ ...current, [value]: event.target.value }))
                }
                required
                step="0.000001"
                type="number"
                value={permanentRates[value]}
              />
            </label>
          ))}
        </div>
        <button
          className="mt-4 inline-flex min-h-10 items-center justify-center gap-2 border-2 border-black bg-violet-300 px-4 text-xs font-black uppercase text-ink shadow-[0_3px_0_#000] disabled:opacity-50"
          disabled={savingPermanentRates || loading}
          onClick={() => void savePermanentRates()}
          type="button"
        >
          {savingPermanentRates ? (
            <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
          ) : (
            <Save aria-hidden="true" className="h-4 w-4" />
          )}
          Guardar tasas
        </button>
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(280px,0.8fr)_minmax(0,1.2fr)]">
        <div className="border-2 border-black bg-panel p-4 shadow-[0_5px_0_#000] sm:p-5">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h3 className="font-display text-lg font-black uppercase">Banners existentes</h3>
            <button
              className="inline-flex min-h-9 items-center gap-1.5 border-2 border-black bg-violet-300 px-2.5 text-[10px] font-black uppercase text-ink"
              onClick={() => {
                setEditingId(null)
                setForm(emptyBannerForm())
              }}
              type="button"
            >
              <Plus aria-hidden="true" className="h-3.5 w-3.5" />
              Nuevo
            </button>
          </div>
          {loading ? (
            <div className="flex items-center gap-2 py-6 text-xs text-muted">
              <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
              Cargando banners...
            </div>
          ) : banners.length === 0 ? (
            <p className="border border-black bg-[#0e1119] p-3 text-xs leading-5 text-muted">
              Aún no hay banners limitados.
            </p>
          ) : (
            <div className="grid gap-2">
              {banners.map((banner) => (
                <article
                  className="flex min-w-0 items-center justify-between gap-3 border-2 border-black bg-[#0e1119] p-3"
                  key={banner.id}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Radio
                        aria-hidden="true"
                        className={`h-3.5 w-3.5 shrink-0 ${banner.is_active ? 'text-emerald-200' : 'text-muted'}`}
                      />
                      <h4 className="truncate text-xs font-black">{banner.name}</h4>
                    </div>
                    <p className="mt-1 truncate pl-5 text-[10px] text-muted">
                      {banner.slug} · {banner.is_active ? 'Activo' : 'Inactivo'}
                    </p>
                  </div>
                  <button
                    aria-label={`Editar ${banner.name}`}
                    className="grid h-9 w-9 shrink-0 place-items-center border-2 border-black bg-panel text-muted hover:text-white"
                    onClick={() => editBanner(banner)}
                    type="button"
                  >
                    <Pencil aria-hidden="true" className="h-3.5 w-3.5" />
                  </button>
                </article>
              ))}
            </div>
          )}
        </div>

        <form
          className="grid gap-4 border-2 border-black bg-panel p-4 shadow-[0_5px_0_#000] sm:p-5"
          onSubmit={(event) => void saveBanner(event)}
        >
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center border-2 border-black bg-[#202538] text-violet-200">
              {editingId ? <Pencil aria-hidden="true" className="h-4 w-4" /> : <Plus aria-hidden="true" className="h-5 w-5" />}
            </span>
            <div>
              <h3 className="font-display text-lg font-black uppercase">
                {editingId ? 'Editar banner' : 'Crear banner'}
              </h3>
              <p className="text-[10px] text-muted">El banner permanente no se modifica aquí.</p>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-[10px] font-black uppercase tracking-wider text-muted">
              Nombre
              <input
                className="mt-2 min-h-11 w-full min-w-0 border-2 border-black bg-[#0b0d13] px-3 text-sm font-medium normal-case text-white outline-none focus:border-violet-300"
                maxLength={100}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    name: event.target.value,
                    slug: current.slug || slugify(event.target.value),
                  }))
                }
                required
                value={form.name}
              />
            </label>
            <label className="text-[10px] font-black uppercase tracking-wider text-muted">
              Slug único
              <input
                className="mt-2 min-h-11 w-full min-w-0 border-2 border-black bg-[#0b0d13] px-3 text-sm font-medium normal-case text-white outline-none focus:border-violet-300"
                maxLength={100}
                onChange={(event) => setForm((current) => ({ ...current, slug: slugify(event.target.value) }))}
                pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
                required
                value={form.slug}
              />
            </label>
          </div>

          <label className="text-[10px] font-black uppercase tracking-wider text-muted">
            Descripción visible
            <textarea
              className="mt-2 min-h-16 w-full resize-y border-2 border-black bg-[#0b0d13] px-3 py-2 text-sm font-medium normal-case text-white outline-none focus:border-violet-300"
              maxLength={1000}
              onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
              value={form.description}
            />
          </label>

          <label className="text-[10px] font-black uppercase tracking-wider text-muted">
            Imagen de fondo (HTTPS)
            <input
              className="mt-2 min-h-11 w-full min-w-0 border-2 border-black bg-[#0b0d13] px-3 text-sm font-medium normal-case text-white outline-none focus:border-violet-300"
              onChange={(event) => setForm((current) => ({ ...current, background_url: event.target.value }))}
              placeholder="https://..."
              type="url"
              value={form.background_url}
            />
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-[10px] font-black uppercase tracking-wider text-muted">
              Inicio (opcional)
              <input
                className="mt-2 min-h-11 w-full min-w-0 border-2 border-black bg-[#0b0d13] px-2 text-xs font-medium normal-case text-white outline-none focus:border-violet-300"
                onChange={(event) => setForm((current) => ({ ...current, starts_at: event.target.value }))}
                type="datetime-local"
                value={form.starts_at}
              />
            </label>
            <label className="text-[10px] font-black uppercase tracking-wider text-muted">
              Fin (opcional)
              <input
                className="mt-2 min-h-11 w-full min-w-0 border-2 border-black bg-[#0b0d13] px-2 text-xs font-medium normal-case text-white outline-none focus:border-violet-300"
                onChange={(event) => setForm((current) => ({ ...current, ends_at: event.target.value }))}
                type="datetime-local"
                value={form.ends_at}
              />
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-[10px] font-black uppercase tracking-wider text-muted">
              Costo (tickets)
              <input
                className="mt-2 min-h-11 w-full min-w-0 border-2 border-black bg-[#0b0d13] px-3 text-sm text-white outline-none focus:border-violet-300"
                max={100}
                min={1}
                onChange={(event) => setForm((current) => ({ ...current, cost_tickets: event.target.value }))}
                required
                type="number"
                value={form.cost_tickets}
              />
            </label>
            <label className="text-[10px] font-black uppercase tracking-wider text-muted">
              Tiradas / día
              <input
                className="mt-2 min-h-11 w-full min-w-0 border-2 border-black bg-[#0b0d13] px-3 text-sm text-white outline-none focus:border-violet-300"
                max={10}
                min={1}
                onChange={(event) => setForm((current) => ({ ...current, daily_pull_limit: event.target.value }))}
                required
                type="number"
                value={form.daily_pull_limit}
              />
            </label>
            <label className="text-[10px] font-black uppercase tracking-wider text-muted">
              Pool de cartas
              <select
                className="mt-2 min-h-11 w-full min-w-0 border-2 border-black bg-[#0b0d13] px-2 text-xs font-medium normal-case text-white outline-none focus:border-violet-300"
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    pool_mode: event.target.value as BannerForm['pool_mode'],
                  }))
                }
                value={form.pool_mode}
              >
                <option value="selected">Cartas seleccionadas</option>
                <option value="dynamic">Todas las cartas activas</option>
              </select>
            </label>
          </div>

          <fieldset className="border-2 border-black bg-[#0e1119] p-3">
            <legend className="px-1 text-[10px] font-black uppercase tracking-wider text-muted">
              Tasas de rareza (pesos relativos)
            </legend>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              {rarityOptions.map(({ value, label }) => (
                <label className="text-[9px] font-bold text-muted" key={value}>
                  {label}
                  <input
                    className="mt-1 min-h-10 w-full min-w-0 border-2 border-black bg-[#0b0d13] px-2 text-xs text-white outline-none focus:border-violet-300"
                    max={1}
                    min={0}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        rates: { ...current.rates, [value]: event.target.value },
                      }))
                    }
                    required
                    step="0.000001"
                    type="number"
                    value={form.rates[value]}
                  />
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="border-2 border-black bg-[#0e1119] p-3">
            <legend className="px-1 text-[10px] font-black uppercase tracking-wider text-muted">
              Cartas destacadas del banner
            </legend>
            <div className="grid max-h-40 gap-1 overflow-y-auto">
              {activeCards.length === 0 ? (
                <p className="text-xs text-muted">Primero crea cartas activas en el catálogo.</p>
              ) : (
                activeCards.map((card) => (
                  <label className="flex min-w-0 cursor-pointer items-center gap-2 py-1 text-xs text-white" key={`featured-${card.id}`}>
                    <input
                      checked={form.featured_card_ids.includes(card.id)}
                      className="h-4 w-4 shrink-0 accent-violet-300"
                      onChange={() =>
                        setForm((current) => ({
                          ...current,
                          featured_card_ids: toggleId(current.featured_card_ids, card.id),
                        }))
                      }
                      type="checkbox"
                    />
                    <span className="truncate">{card.name}</span>
                    <span className="shrink-0 text-[9px] text-muted">{card.series_name}</span>
                  </label>
                ))
              )}
            </div>
          </fieldset>

          {form.pool_mode === 'selected' && (
            <fieldset className="border-2 border-black bg-[#0e1119] p-3">
              <legend className="px-1 text-[10px] font-black uppercase tracking-wider text-muted">
                Cartas disponibles para tiradas
              </legend>
              <div className="grid max-h-52 gap-1 overflow-y-auto">
                {activeCards.length === 0 ? (
                  <p className="text-xs text-muted">Primero crea cartas activas en el catálogo.</p>
                ) : (
                  activeCards.map((card) => (
                    <label className="flex min-w-0 cursor-pointer items-center gap-2 py-1 text-xs text-white" key={`pool-${card.id}`}>
                      <input
                        checked={form.pool_card_ids.includes(card.id)}
                        className="h-4 w-4 shrink-0 accent-violet-300"
                        onChange={() =>
                          setForm((current) => ({
                            ...current,
                            pool_card_ids: toggleId(current.pool_card_ids, card.id),
                          }))
                        }
                        type="checkbox"
                      />
                      <span className="truncate">{card.name}</span>
                      <span className="shrink-0 text-[9px] text-muted">{card.series_name} · {card.rarity}</span>
                    </label>
                  ))
                )}
              </div>
            </fieldset>
          )}

          <label className="flex cursor-pointer items-center gap-3 border-2 border-black bg-[#0e1119] px-3 py-3 text-xs font-bold text-white">
            <input
              checked={form.is_active}
              className="h-4 w-4 accent-emerald-200"
              onChange={(event) => setForm((current) => ({ ...current, is_active: event.target.checked }))}
              type="checkbox"
            />
            Activar banner (respeta las fechas configuradas)
          </label>

          <button
            className="inline-flex min-h-12 items-center justify-center gap-2 border-2 border-black bg-emerald-200 px-4 text-sm font-black text-ink shadow-[0_3px_0_#000] disabled:cursor-not-allowed disabled:opacity-50"
            disabled={saving || loading}
            type="submit"
          >
            {saving ? <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" /> : <Save aria-hidden="true" className="h-4 w-4" />}
            {saving ? 'Guardando...' : editingId ? 'Guardar cambios' : 'Crear banner'}
          </button>
          {editingId && (
            <button
              className="min-h-10 border-2 border-black bg-panel px-3 text-xs font-bold text-muted hover:text-white"
              onClick={() => {
                setEditingId(null)
                setForm(emptyBannerForm())
              }}
              type="button"
            >
              Cancelar edición
            </button>
          )}
        </form>
      </div>
    </section>
  )
}
