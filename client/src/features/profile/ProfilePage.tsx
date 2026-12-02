import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { CalendarDays, ImagePlus, LoaderCircle, Palette, Save, UserRound } from 'lucide-react'
import { useAuth } from '../../auth/useAuth'
import { TradingCard, type CardRarity, type TradingCardData } from '../../components/cards/TradingCard'
import { useToast } from '../../components/toast/useToast'
import { apiRequest } from '../../lib/api'
import { SocialPanel } from './SocialPanel'
import { usePreferences } from './usePreferences'

type ProfileData = {
  id: string
  handle: string
  display_name: string
  about_me: string
  avatar_url: string | null
  banner_url: string | null
  top_card_id: string | null
  created_at: string
}

type SelectableCard = TradingCardData & { inventoryId: string }

type ProfileResponse = {
  profile: ProfileData
  stats: {
    collectionCount: number
    friendsCount: number
    collectionByRarity: Partial<Record<CardRarity, number>>
  }
  topCard: SelectableCard | null
  selectableCards: SelectableCard[]
}

type ProfileForm = {
  display_name: string
  about_me: string
  avatar_url: string
  banner_url: string
  top_card_id: string
}

const rarityOptions: Array<{ value: CardRarity; label: string }> = [
  { value: 'mythic', label: 'Mítica' },
  { value: 'legendary', label: 'Legendaria' },
  { value: 'epic', label: 'Épica' },
  { value: 'rare', label: 'Rara' },
  { value: 'common', label: 'Común' },
]

const accentOptions = [
  { value: 'violet' as const, label: 'Violeta' },
  { value: 'cyan' as const, label: 'Cian' },
  { value: 'rose' as const, label: 'Rosa' },
]

const patternOptions = [
  { value: 'grid' as const, label: 'Cuadrícula' },
  { value: 'dots' as const, label: 'Puntos' },
  { value: 'none' as const, label: 'Sin patrón' },
]

export function ProfilePage() {
  const { session } = useAuth()
  const showToast = useToast()
  const token = session?.access_token ?? ''
  const [data, setData] = useState<ProfileResponse | null>(null)
  const [form, setForm] = useState<ProfileForm>({
    display_name: '',
    about_me: '',
    avatar_url: '',
    banner_url: '',
    top_card_id: '',
  })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [preferencesOpen, setPreferencesOpen] = useState(false)
  const [error, setError] = useState('')

  const loadProfile = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const result = await apiRequest<ProfileResponse>('/api/profile/me', token)
      setData(result)
      setForm({
        display_name: result.profile.display_name,
        about_me: result.profile.about_me,
        avatar_url: result.profile.avatar_url ?? '',
        banner_url: result.profile.banner_url ?? '',
        top_card_id: result.profile.top_card_id ?? '',
      })
    } catch (loadError) {
      console.error('Unable to load profile.', loadError)
      setError(loadError instanceof Error ? loadError.message : 'No se pudo cargar el perfil.')
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    void Promise.resolve().then(loadProfile)
  }, [loadProfile])

  const saveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSaving(true)
    setError('')
    try {
      const response = await apiRequest<{ profile: ProfileData }>('/api/profile/me', token, {
        method: 'PATCH',
        body: JSON.stringify({
          display_name: form.display_name,
          about_me: form.about_me,
          avatar_url: form.avatar_url.trim() || null,
          banner_url: form.banner_url.trim() || null,
          top_card_id: form.top_card_id || null,
        }),
      })
      setData((current) => current
        ? {
            ...current,
            profile: response.profile,
            topCard: current.selectableCards.find((card) => card.id === response.profile.top_card_id) ?? null,
          }
        : current)
      showToast('Perfil actualizado.')
    } catch (saveError) {
      console.error('Unable to save profile.', saveError)
      setError(saveError instanceof Error ? saveError.message : 'No se pudo guardar el perfil.')
    } finally {
      setSaving(false)
    }
  }

  if (loading && !data) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center gap-2 text-xs font-black uppercase tracking-wider text-muted">
        <LoaderCircle aria-hidden="true" className="h-5 w-5 animate-spin text-violet-200" />
        Cargando perfil...
      </div>
    )
  }

  if (!data) {
    return (
      <div className="mx-auto max-w-3xl border-2 border-rose-950 bg-rose-950/40 p-5 text-sm text-rose-100">
        <p>{error || 'No se pudo cargar el perfil.'}</p>
        <button
          className="mt-3 border-2 border-black bg-panel px-3 py-2 text-xs font-bold text-white"
          onClick={() => void loadProfile()}
          type="button"
        >
          Reintentar
        </button>
      </div>
    )
  }

  return (
    <div className="mx-auto w-full max-w-6xl">
      <div className="relative mb-6 overflow-hidden border-2 border-black bg-panel shadow-[0_6px_0_#000]">
        <div
          className="relative h-40 bg-[#1a2030] bg-cover bg-center sm:h-52"
          style={data.profile.banner_url ? { backgroundImage: `linear-gradient(#0b0d1366,#0b0d13aa), url("${data.profile.banner_url}")` } : undefined}
        >
          {!data.profile.banner_url && <div className="panel-grid absolute inset-0 opacity-60" />}
          <div className="absolute inset-x-0 bottom-0 flex items-end gap-4 bg-gradient-to-t from-[#0b0d13] to-transparent px-4 pb-4 sm:px-6 sm:pb-5">
            {data.profile.avatar_url ? (
              <img
                alt={`Avatar de ${data.profile.display_name}`}
                className="h-20 w-20 shrink-0 rounded-full border-4 border-black bg-panel object-cover sm:h-24 sm:w-24"
                src={data.profile.avatar_url}
              />
            ) : (
              <span className="grid h-20 w-20 shrink-0 place-items-center rounded-full border-4 border-black bg-violet-300 text-ink sm:h-24 sm:w-24">
                <UserRound aria-hidden="true" className="h-9 w-9" />
              </span>
            )}
            <div className="min-w-0 pb-1">
              <h1 className="truncate font-display text-2xl font-black uppercase sm:text-3xl">
                {data.profile.display_name}
              </h1>
              <p className="mt-1 truncate text-xs font-bold text-violet-200">@{data.profile.handle}</p>
            </div>
            <button
              aria-expanded={preferencesOpen}
              className="ml-auto inline-flex min-h-9 shrink-0 items-center gap-1.5 border-2 border-black bg-panel px-2.5 text-[9px] font-black uppercase text-white shadow-[0_3px_0_#000] sm:px-3 sm:text-[10px]"
              onClick={() => setPreferencesOpen((current) => !current)}
              type="button"
            >
              <Palette aria-hidden="true" className="h-3.5 w-3.5" />
              Preferencias
            </button>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 border-t-2 border-black bg-[#0e1119] px-4 py-3 text-[10px] font-bold text-muted sm:grid-cols-3 sm:px-6">
          <span className="inline-flex items-center gap-1.5">
            <CalendarDays aria-hidden="true" className="h-3.5 w-3.5 text-violet-200" />
            Desde {new Date(data.profile.created_at).toLocaleDateString('es-MX')}
          </span>
          <span>{data.stats.friendsCount} amigos</span>
          <span>{data.stats.collectionCount} cartas</span>
        </div>
      </div>

      {preferencesOpen && <PreferencesPanel />}

      {error && (
        <p className="mb-5 border-2 border-rose-950 bg-rose-950/40 px-4 py-3 text-sm text-rose-100">
          {error}
        </p>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <form
          className="grid gap-5 border-2 border-black bg-panel p-4 shadow-[0_5px_0_#000] sm:p-5"
          onSubmit={(event) => void saveProfile(event)}
        >
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-violet-200">Tu espacio</p>
            <h2 className="mt-1 font-display text-xl font-black uppercase">About me</h2>
          </div>
          <label className="text-[10px] font-black uppercase tracking-wider text-muted">
            Nombre visible
            <input
              className="mt-2 min-h-11 w-full min-w-0 border-2 border-black bg-[#0b0d13] px-3 text-sm font-medium normal-case text-white outline-none focus:border-violet-300"
              maxLength={48}
              onChange={(event) => setForm((current) => ({ ...current, display_name: event.target.value }))}
              required
              value={form.display_name}
            />
          </label>
          <label className="text-[10px] font-black uppercase tracking-wider text-muted">
            About me
            <textarea
              className="mt-2 min-h-28 w-full resize-y border-2 border-black bg-[#0b0d13] px-3 py-2 text-sm font-medium normal-case text-white outline-none focus:border-violet-300"
              maxLength={500}
              onChange={(event) => setForm((current) => ({ ...current, about_me: event.target.value }))}
              placeholder="Cuéntale algo al club..."
              value={form.about_me}
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-[10px] font-black uppercase tracking-wider text-muted">
              Avatar (HTTPS)
              <input
                className="mt-2 min-h-11 w-full min-w-0 border-2 border-black bg-[#0b0d13] px-3 text-xs font-medium normal-case text-white outline-none focus:border-violet-300"
                onChange={(event) => setForm((current) => ({ ...current, avatar_url: event.target.value }))}
                placeholder="https://..."
                type="url"
                value={form.avatar_url}
              />
            </label>
            <label className="text-[10px] font-black uppercase tracking-wider text-muted">
              Banner personal (HTTPS)
              <input
                className="mt-2 min-h-11 w-full min-w-0 border-2 border-black bg-[#0b0d13] px-3 text-xs font-medium normal-case text-white outline-none focus:border-violet-300"
                onChange={(event) => setForm((current) => ({ ...current, banner_url: event.target.value }))}
                placeholder="https://..."
                type="url"
                value={form.banner_url}
              />
            </label>
          </div>
          <label className="text-[10px] font-black uppercase tracking-wider text-muted">
            Carta fijada
            <select
              className="mt-2 min-h-11 w-full min-w-0 border-2 border-black bg-[#0b0d13] px-3 text-sm font-medium normal-case text-white outline-none focus:border-violet-300"
              onChange={(event) => setForm((current) => ({ ...current, top_card_id: event.target.value }))}
              value={form.top_card_id}
            >
              <option value="">Sin carta fijada</option>
              {data.selectableCards.map((card) => (
                <option key={card.inventoryId} value={card.id}>
                  {card.name} · {card.series_name} · {card.rarity}
                </option>
              ))}
            </select>
          </label>
          <button
            className="inline-flex min-h-11 items-center justify-center gap-2 border-2 border-black bg-emerald-200 px-4 text-xs font-black uppercase text-ink shadow-[0_3px_0_#000] disabled:opacity-50"
            disabled={saving}
            type="submit"
          >
            {saving ? <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" /> : <Save aria-hidden="true" className="h-4 w-4" />}
            Guardar perfil
          </button>
        </form>

        <aside className="grid gap-5">
          <section className="border-2 border-black bg-panel p-4 shadow-[0_5px_0_#000]">
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-violet-200">Estadísticas</p>
            <h2 className="mt-1 font-display text-xl font-black uppercase">Colección</h2>
            <div className="mt-4 grid gap-2">
              {rarityOptions.map((option) => (
                <div className="flex items-center justify-between border-2 border-black bg-[#0e1119] px-3 py-2" key={option.value}>
                  <span className="text-xs font-bold text-muted">{option.label}</span>
                  <span className="text-sm font-black tabular-nums">{data.stats.collectionByRarity[option.value] ?? 0}</span>
                </div>
              ))}
            </div>
          </section>

          <section className="border-2 border-black bg-panel p-4 shadow-[0_5px_0_#000]">
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-violet-200">Destacada</p>
            <h2 className="mt-1 font-display text-xl font-black uppercase">Top card</h2>
            <div className="mt-4 flex justify-center">
              {data.topCard ? (
                <TradingCard card={data.topCard} compact />
              ) : (
                <div className="grid aspect-[2/3] w-full max-w-[190px] place-items-center border-2 border-dashed border-black bg-[#0e1119] text-center text-xs font-bold text-muted">
                  <div>
                    <ImagePlus aria-hidden="true" className="mx-auto mb-2 h-6 w-6 text-violet-200" />
                    Elige una carta de tu colección
                  </div>
                </div>
              )}
            </div>
          </section>
        </aside>
      </div>
      {session?.user.id && (
        <SocialPanel
          onInventoryChanged={() => void loadProfile()}
          ownCards={data.selectableCards}
          token={token}
          userId={session.user.id}
        />
      )}
    </div>
  )
}

function PreferencesPanel() {
  const { accent, pattern, updatePreferences } = usePreferences()
  return (
    <section className="mb-5 grid gap-4 border-2 border-black bg-panel p-4 shadow-[0_4px_0_#000] sm:grid-cols-2">
      <div>
        <p className="text-[10px] font-black uppercase tracking-[0.18em] text-violet-200">Apariencia</p>
        <h2 className="mt-1 font-display text-lg font-black uppercase">Acento de interfaz</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {accentOptions.map((option) => (
            <button
              aria-pressed={accent === option.value}
              className={`min-h-9 border-2 border-black px-3 text-xs font-black ${
                accent === option.value ? 'bg-violet-300 text-ink' : 'bg-[#0b0d13] text-muted'
              }`}
              key={option.value}
              onClick={() => updatePreferences({ accent: option.value })}
              type="button"
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>
      <div>
        <p className="text-[10px] font-black uppercase tracking-[0.18em] text-violet-200">Fondo general</p>
        <h2 className="mt-1 font-display text-lg font-black uppercase">Patrón</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {patternOptions.map((option) => (
            <button
              aria-pressed={pattern === option.value}
              className={`min-h-9 border-2 border-black px-3 text-xs font-black ${
                pattern === option.value ? 'bg-violet-300 text-ink' : 'bg-[#0b0d13] text-muted'
              }`}
              key={option.value}
              onClick={() => updatePreferences({ pattern: option.value })}
              type="button"
            >
              {option.label}
            </button>
          ))}
        </div>
        <p className="mt-2 text-[9px] leading-4 text-muted">
          Los patrones se aplican solo al fondo de la app; el marco de rareza de las cartas no cambia.
        </p>
      </div>
    </section>
  )
}
