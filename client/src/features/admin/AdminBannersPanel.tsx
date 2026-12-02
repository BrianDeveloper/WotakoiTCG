import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { ImagePlus, LoaderCircle, Pencil, Plus, Radio, Save, Upload } from 'lucide-react'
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

type PermanentBannerRecord = {
  id: string
  slug: string
  name: string
  description: string
  background_url: string | null
  is_active: boolean
  cost_tickets: number
  daily_pull_limit: number
  banner_rates: Array<{ rarity: CardRarity; rate: number | string }>
}

type PermanentBannerForm = {
  name: string
  description: string
  background_url: string
  is_active: boolean
  cost_tickets: string
  daily_pull_limit: string
  rates: Record<CardRarity, string>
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

const bannerMediaBucket = 'banner-media'
const maxBannerImageBytes = 5 * 1024 * 1024
const bannerImageExtensions: Record<string, string> = {
  'image/gif': 'gif',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

function emptyPermanentForm(): PermanentBannerForm {
  return {
    name: '',
    description: '',
    background_url: '',
    is_active: true,
    cost_tickets: '1',
    daily_pull_limit: '10',
    rates: { ...defaultRates },
  }
}

function permanentToForm(banner: PermanentBannerRecord): PermanentBannerForm {
  const rates = { ...defaultRates }
  for (const rate of banner.banner_rates) rates[rate.rarity] = String(rate.rate)
  return {
    name: banner.name,
    description: banner.description,
    background_url: banner.background_url ?? '',
    is_active: banner.is_active,
    cost_tickets: String(banner.cost_tickets),
    daily_pull_limit: String(banner.daily_pull_limit),
    rates,
  }
}

function BannerBackgroundField({
  value,
  onChange,
  onFile,
  uploading,
  disabled,
  idPrefix,
}: {
  value: string
  onChange: (value: string) => void
  onFile: (file: File | undefined) => void
  uploading: boolean
  disabled: boolean
  idPrefix: string
}) {
  return (
    <div className="grid gap-2">
      <label className="text-[10px] font-black uppercase tracking-wider text-muted" htmlFor={`${idPrefix}-background`}>
        Imagen de fondo (URL externa)
        <input
          className="mt-2 min-h-11 w-full min-w-0 border-2 border-black bg-[#0b0d13] px-3 text-sm font-medium normal-case text-white outline-none focus:border-violet-300"
          disabled={disabled}
          id={`${idPrefix}-background`}
          onChange={(event) => onChange(event.target.value)}
          placeholder="https://..."
          type="url"
          value={value}
        />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex min-h-10 flex-1 cursor-pointer items-center justify-center gap-2 border-2 border-black bg-[#202638] px-3 text-[10px] font-black uppercase text-white hover:bg-[#2b3348]">
          {uploading ? (
            <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
          ) : (
            <Upload aria-hidden="true" className="h-4 w-4" />
          )}
          {uploading ? 'Subiendo...' : 'Subir imagen'}
          <input
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="sr-only"
            disabled={disabled || uploading}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0]
              event.currentTarget.value = ''
              onFile(file)
            }}
            type="file"
          />
        </label>
        {value ? (
          <button
            className="min-h-10 border-2 border-black bg-panel px-3 text-[10px] font-black uppercase text-muted hover:text-white"
            disabled={disabled}
            onClick={() => onChange('')}
            type="button"
          >
            Quitar
          </button>
        ) : (
          <span className="inline-flex min-h-10 items-center gap-1.5 px-2 text-[10px] font-bold text-muted">
            <ImagePlus aria-hidden="true" className="h-4 w-4" />
            Sin imagen
          </span>
        )}
      </div>
      {value && (
        <div
          aria-label="Vista previa del fondo del banner"
          className="h-28 rounded-lg border-2 border-black bg-cover bg-center"
          style={{ backgroundImage: `linear-gradient(#0b0d13aa,#0b0d13cc), url(${JSON.stringify(value)})` }}
        />
      )}
      <p className="text-[9px] leading-4 text-muted">PNG, JPG, WEBP o GIF · máximo 5 MB · también puedes usar una URL HTTPS.</p>
    </div>
  )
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
  const [permanent, setPermanent] = useState<PermanentBannerRecord | null>(null)
  const [permanentForm, setPermanentForm] = useState<PermanentBannerForm>(emptyPermanentForm)
  const [form, setForm] = useState<BannerForm>(emptyBannerForm)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [savingPermanent, setSavingPermanent] = useState(false)
  const [uploadingTarget, setUploadingTarget] = useState<'permanent' | 'limited' | null>(null)
  const [error, setError] = useState('')

  const loadBanners = useCallback(async (resetPermanent = true) => {
    setLoading(true)
    try {
      const [result, permanentResult] = await Promise.all([
        apiRequest<{ banners: BannerRecord[] }>('/api/admin/banners', token),
        apiRequest<{ banner: PermanentBannerRecord }>('/api/admin/banners/permanent', token),
      ])
      setBanners(result.banners)
      if (resetPermanent) {
        setPermanent(permanentResult.banner)
        setPermanentForm(permanentToForm(permanentResult.banner))
      }
      setError('')
    } catch (loadError) {
      console.error('Unable to load banners.', loadError)
      setError(loadError instanceof Error ? loadError.message : 'No se pudieron cargar los banners.')
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    void Promise.resolve().then(() => loadBanners())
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
      await loadBanners(false)
    } catch (saveError) {
      console.error('Unable to save limited banner.', saveError)
      setError(saveError instanceof Error ? saveError.message : 'No se pudo guardar el banner.')
    } finally {
      setSaving(false)
    }
  }

  const uploadBannerBackground = async (target: 'permanent' | 'limited', file: File | undefined) => {
    if (!file) return
    const extension = bannerImageExtensions[file.type]
    if (!extension) {
      showToast('Elige una imagen PNG, JPG, WEBP o GIF.')
      return
    }
    if (file.size > maxBannerImageBytes) {
      showToast('La imagen debe pesar 5 MB o menos.')
      return
    }

    setUploadingTarget(target)
    let uploadedPath: string | null = null
    let storageClient: typeof import('../../lib/supabase').supabase | null = null
    try {
      const { supabase } = await import('../../lib/supabase')
      storageClient = supabase
      if (!storageClient) throw new Error('Supabase Storage no está configurado.')

      uploadedPath = `banners/${target}/${crypto.randomUUID()}.${extension}`
      const { error: uploadError } = await storageClient.storage
        .from(bannerMediaBucket)
        .upload(uploadedPath, file, {
          cacheControl: '31536000',
          contentType: file.type,
          upsert: false,
        })
      if (uploadError) throw uploadError

      const url = storageClient.storage.from(bannerMediaBucket).getPublicUrl(uploadedPath).data.publicUrl
      if (target === 'permanent') {
        setPermanentForm((current) => ({ ...current, background_url: url }))
      } else {
        setForm((current) => ({ ...current, background_url: url }))
      }
      showToast('Imagen de fondo cargada. Guarda los cambios para publicarla.')
    } catch (uploadError) {
      if (uploadedPath && storageClient) {
        const { error: cleanupError } = await storageClient.storage.from(bannerMediaBucket).remove([uploadedPath])
        if (cleanupError) console.error('Unable to clean up failed banner background upload.', cleanupError)
      }
      console.error('Unable to upload banner background.', uploadError)
      showToast(uploadError instanceof Error ? uploadError.message : 'No se pudo subir la imagen.')
    } finally {
      setUploadingTarget(null)
    }
  }

  const savePermanentBanner = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSavingPermanent(true)
    setError('')
    try {
      const payload = {
        ...permanentForm,
        background_url: permanentForm.background_url.trim() || null,
        cost_tickets: Number(permanentForm.cost_tickets),
        daily_pull_limit: Number(permanentForm.daily_pull_limit),
        rates: rarityOptions.map(({ value }) => ({
          rarity: value,
          rate: Number(permanentForm.rates[value]),
        })),
      }
      await apiRequest<{ saved: boolean }>('/api/admin/banners/permanent', token, {
        method: 'PUT',
        body: JSON.stringify(payload),
      })
      showToast('Banner permanente actualizado.')
      await loadBanners()
    } catch (saveError) {
      console.error('Unable to save permanent banner.', saveError)
      setError(saveError instanceof Error ? saveError.message : 'No se pudo guardar el banner permanente.')
    } finally {
      setSavingPermanent(false)
    }
  }

  const activeCards = cards.filter((card) => card.is_active)

  return (
    <section className="mt-10 scroll-mt-24 border-t-2 border-black pt-8" id="admin-banners">
      <div className="mb-5">
        <p className="text-[10px] font-black uppercase tracking-[0.22em] text-violet-200">
          Administración de banners
        </p>
        <h2 className="mt-1 font-display text-2xl font-black uppercase">Banners</h2>
        <p className="mt-2 max-w-3xl text-xs leading-5 text-muted">
          Configura el banner permanente y los banners limitados: fondos, fechas, tasas de rareza y cartas.
        </p>
      </div>

      {error && (
        <p className="mb-4 border-2 border-rose-950 bg-rose-950/40 px-4 py-3 text-sm text-rose-100">
          {error}
        </p>
      )}

      <form
        className="mb-6 grid gap-4 border-2 border-black bg-panel p-4 shadow-[0_5px_0_#000] sm:p-5"
        onSubmit={(event) => void savePermanentBanner(event)}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-display text-lg font-black uppercase">Banner permanente</h3>
            <p className="mt-1 text-[10px] leading-4 text-muted">
              Configura nombre, descripción, fondo, costo y tasas. El pool usa todas las cartas activas y no hay límite diario de tiradas.
            </p>
          </div>
          <span className="border-2 border-black bg-[#202538] px-2.5 py-1 text-[9px] font-black uppercase text-violet-100">
            {permanent?.slug ?? 'permanent'}
          </span>
        </div>

        <div className="grid gap-4 xl:grid-cols-2">
          <div className="grid gap-3">
            <label className="text-[10px] font-black uppercase tracking-wider text-muted">
              Nombre
              <input
                className="mt-2 min-h-11 w-full min-w-0 border-2 border-black bg-[#0b0d13] px-3 text-sm font-medium normal-case text-white outline-none focus:border-violet-300"
                disabled={savingPermanent}
                maxLength={100}
                onChange={(event) => setPermanentForm((current) => ({ ...current, name: event.target.value }))}
                required
                value={permanentForm.name}
              />
            </label>
            <label className="text-[10px] font-black uppercase tracking-wider text-muted">
              Descripción visible
              <textarea
                className="mt-2 min-h-16 w-full resize-y border-2 border-black bg-[#0b0d13] px-3 py-2 text-sm font-medium normal-case text-white outline-none focus:border-violet-300"
                disabled={savingPermanent}
                maxLength={1000}
                onChange={(event) => setPermanentForm((current) => ({ ...current, description: event.target.value }))}
                value={permanentForm.description}
              />
            </label>
            <BannerBackgroundField
              disabled={savingPermanent || uploadingTarget !== null}
              idPrefix="permanent-banner"
              onChange={(background_url) => setPermanentForm((current) => ({ ...current, background_url }))}
              onFile={(file) => void uploadBannerBackground('permanent', file)}
              uploading={uploadingTarget === 'permanent'}
              value={permanentForm.background_url}
            />
          </div>

          <div className="grid gap-3">
            <div className="grid gap-3">
              <label className="text-[10px] font-black uppercase tracking-wider text-muted">
                Costo (tickets)
                <input
                  className="mt-2 min-h-11 w-full border-2 border-black bg-[#0b0d13] px-3 text-sm text-white outline-none focus:border-violet-300"
                  disabled={savingPermanent}
                  max={100}
                  min={1}
                  onChange={(event) => setPermanentForm((current) => ({ ...current, cost_tickets: event.target.value }))}
                  required
                  type="number"
                  value={permanentForm.cost_tickets}
                />
              </label>
            </div>
            <label className="flex cursor-pointer items-center gap-3 border-2 border-black bg-[#0e1119] px-3 py-3 text-xs font-bold text-white">
              <input
                checked={permanentForm.is_active}
                className="h-4 w-4 accent-emerald-200"
                disabled={savingPermanent}
                onChange={(event) => setPermanentForm((current) => ({ ...current, is_active: event.target.checked }))}
                type="checkbox"
              />
              Banner permanente activo
            </label>
            <fieldset className="border-2 border-black bg-[#0e1119] p-3">
              <legend className="px-1 text-[10px] font-black uppercase tracking-wider text-muted">
                Tasas de rareza (pesos relativos)
              </legend>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                {rarityOptions.map(({ value, label }) => (
                  <label className="text-[9px] font-bold text-muted" key={`permanent-${value}`}>
                    {label}
                    <input
                      className="mt-1 min-h-10 w-full min-w-0 border-2 border-black bg-[#0b0d13] px-2 text-xs text-white outline-none focus:border-violet-300"
                      disabled={savingPermanent}
                      max={1}
                      min={0}
                      onChange={(event) =>
                        setPermanentForm((current) => ({
                          ...current,
                          rates: { ...current.rates, [value]: event.target.value },
                        }))
                      }
                      required
                      step="0.000001"
                      type="number"
                      value={permanentForm.rates[value]}
                    />
                  </label>
                ))}
              </div>
            </fieldset>
            <button
              className="inline-flex min-h-11 items-center justify-center gap-2 border-2 border-black bg-violet-300 px-4 text-xs font-black uppercase text-ink shadow-[0_3px_0_#000] disabled:opacity-50"
              disabled={savingPermanent || loading || uploadingTarget !== null}
              type="submit"
            >
              {savingPermanent ? (
                <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
              ) : (
                <Save aria-hidden="true" className="h-4 w-4" />
              )}
              Guardar banner permanente
            </button>
          </div>
        </div>
      </form>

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
              <p className="text-[10px] text-muted">Los banners limitados se configuran aparte del banner permanente.</p>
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

          <BannerBackgroundField
            disabled={saving || uploadingTarget !== null}
            idPrefix="limited-banner"
            onChange={(background_url) => setForm((current) => ({ ...current, background_url }))}
            onFile={(file) => void uploadBannerBackground('limited', file)}
            uploading={uploadingTarget === 'limited'}
            value={form.background_url}
          />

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

          <div className="grid gap-3 sm:grid-cols-2">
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
