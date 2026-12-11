import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { CalendarDays, ImagePlus, Link2, LoaderCircle, Pencil, Save, Upload, UserRound, X } from 'lucide-react'
import { useAuth } from '../../auth/useAuth'
import { TradingCard, type CardRarity, type TradingCardData } from '../../components/cards/TradingCard'
import { CardSelectionModal } from '../../components/CardSelectionModal'
import { MedalBadge } from '../../components/MedalBadge'
import { useToast } from '../../components/toast/useToast'
import { apiRequest } from '../../lib/api'

type ProfileData = {
  id: string
  handle: string
  display_name: string
  about_me: string
  avatar_url: string | null
  banner_url: string | null
  top_card_id: string | null
  profile_privacy: string
  created_at: string
}

type ProfileForm = {
  handle: string
  display_name: string
  about_me: string
  top_card_id: string
  profile_privacy: string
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
  equipped: Array<{
    itemType: 'title' | 'avatar_frame' | 'card_frame'
    itemId: string
    name: string
    displayText: string | null
    imageUrl: string | null
    color: string
  }>
  medals: Array<{
    franchiseId: string
    seriesName: string
    centerImageUrl: string | null
    primaryColor: string
    accentColor: string
    frameStyle: string
    unlockableTitleId: string | null
    earned: boolean
    earnedAt: string | null
  }>
}

type ProfileImageTarget = 'avatar' | 'banner'
type ProfileImageSource = 'url' | 'device'

const profileMediaBucket = 'profile-media'
const maxProfileImageBytes = 5 * 1024 * 1024
const profileImageExtensions: Record<string, string> = {
  'image/gif': 'gif',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

function getOwnedProfileImagePath(imageUrl: string | null, userId: string) {
  if (!imageUrl || !import.meta.env.VITE_SUPABASE_URL) return null
  try {
    const url = new URL(imageUrl)
    const supabaseUrl = new URL(import.meta.env.VITE_SUPABASE_URL)
    const publicPath = `/storage/v1/object/public/${profileMediaBucket}/`
    if (url.origin !== supabaseUrl.origin || !url.pathname.startsWith(publicPath)) return null
    const path = decodeURIComponent(url.pathname.slice(publicPath.length))
    return path.startsWith(`${userId}/`) ? path : null
  } catch {
    return null
  }
}

const rarityOptions: Array<{ value: CardRarity; label: string }> = [
  { value: 'mythic', label: 'Mítica' },
  { value: 'legendary', label: 'Legendaria' },
  { value: 'epic', label: 'Épica' },
  { value: 'rare', label: 'Rara' },
  { value: 'common', label: 'Común' },
]

export function ProfilePage() {
  const { session } = useAuth()
  const showToast = useToast()
  const token = session?.access_token ?? ''
  const [data, setData] = useState<ProfileResponse | null>(null)
  const [form, setForm] = useState<ProfileForm>({
    handle: '',
    display_name: '',
    about_me: '',
    top_card_id: '',
    profile_privacy: 'public',
  })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [imageEditorOpen, setImageEditorOpen] = useState(false)
  const [topCardModalOpen, setTopCardModalOpen] = useState(false)
  const [imageTarget, setImageTarget] = useState<ProfileImageTarget>('avatar')
  const [imageSource, setImageSource] = useState<ProfileImageSource>('url')
  const [imageUrl, setImageUrl] = useState('')
  const [imageFile, setImageFile] = useState<File | null>(null)
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null)
  const [imagePreviewFailed, setImagePreviewFailed] = useState(false)
  const [savingImage, setSavingImage] = useState(false)
  const [error, setError] = useState('')
  const fileInputRef = useRef<HTMLInputElement>(null)

  const closeImageEditor = useCallback(() => {
    if (savingImage) return
    setImageEditorOpen(false)
    setImageFile(null)
    setImagePreviewUrl(null)
    setImagePreviewFailed(false)
  }, [savingImage])

  const loadProfile = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const result = await apiRequest<ProfileResponse>('/api/profile/me', token)
      setData(result)
      setForm({
        handle: result.profile.handle,
        display_name: result.profile.display_name,
        about_me: result.profile.about_me,
        top_card_id: result.profile.top_card_id ?? '',
        profile_privacy: result.profile.profile_privacy,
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

  useEffect(() => {
    if (!imageEditorOpen) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeImageEditor()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [closeImageEditor, imageEditorOpen])

  useEffect(() => {
    return () => {
      if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl)
    }
  }, [imagePreviewUrl])

  const openImageEditor = () => {
    setImageTarget('avatar')
    setImageSource('url')
    setImageUrl(data?.profile.avatar_url ?? '')
    setImageFile(null)
    setImagePreviewUrl(null)
    setImagePreviewFailed(false)
    setImageEditorOpen(true)
  }

  const selectImageTarget = (target: ProfileImageTarget) => {
    setImageTarget(target)
    setImageSource('url')
    setImageUrl(target === 'avatar' ? data?.profile.avatar_url ?? '' : data?.profile.banner_url ?? '')
    setImageFile(null)
    setImagePreviewUrl(null)
    setImagePreviewFailed(false)
  }

  const selectImageFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return
    if (!profileImageExtensions[file.type]) {
      setImageFile(null)
      setImagePreviewUrl(null)
      setImagePreviewFailed(false)
      showToast('Elige una imagen PNG, JPG, WEBP o GIF.')
      return
    }
    if (file.size > maxProfileImageBytes) {
      setImageFile(null)
      setImagePreviewUrl(null)
      setImagePreviewFailed(false)
      showToast('La imagen debe pesar 5 MB o menos.')
      return
    }
    setImageFile(file)
    setImagePreviewUrl(URL.createObjectURL(file))
    setImagePreviewFailed(false)
  }

  const saveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSaving(true)
    setError('')
    try {
      const response = await apiRequest<{ profile: ProfileData }>('/api/profile/me', token, {
        method: 'PATCH',
        body: JSON.stringify({
          handle: form.handle,
          display_name: form.display_name,
          about_me: form.about_me,
          top_card_id: form.top_card_id || null,
          profile_privacy: form.profile_privacy,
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

  const saveProfileImage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!data || !session?.user.id) return
    setSavingImage(true)
    let uploadedPath: string | null = null
    let storageClient: typeof import('../../lib/supabase').supabase | null = null
    try {
      let nextImageUrl = imageUrl.trim()
      if (imageSource === 'device') {
        const { supabase } = await import('../../lib/supabase')
        storageClient = supabase
        if (!imageFile || !storageClient) {
          throw new Error('Selecciona una imagen y verifica la configuración de Supabase Storage.')
        }
        const extension = profileImageExtensions[imageFile.type]
        if (!extension || imageFile.size > maxProfileImageBytes) {
          throw new Error('La imagen debe ser PNG, JPG, WEBP o GIF y pesar 5 MB o menos.')
        }
        uploadedPath = `${session.user.id}/${imageTarget}/${crypto.randomUUID()}.${extension}`
        const { error: uploadError } = await storageClient.storage
          .from(profileMediaBucket)
          .upload(uploadedPath, imageFile, {
            cacheControl: '31536000',
            contentType: imageFile.type,
            upsert: false,
          })
        if (uploadError) throw uploadError
        nextImageUrl = storageClient.storage.from(profileMediaBucket).getPublicUrl(uploadedPath).data.publicUrl
      } else if (nextImageUrl) {
        let parsedUrl: URL
        try {
          parsedUrl = new URL(nextImageUrl)
        } catch {
          throw new Error('Introduce una URL válida para la imagen.')
        }
        if (parsedUrl.protocol !== 'https:') {
          throw new Error('La URL de la imagen debe comenzar con HTTPS.')
        }
      }

      const field = imageTarget === 'avatar' ? 'avatar_url' : 'banner_url'
      const oldImageUrl = data.profile[field]
      const response = await apiRequest<{ profile: ProfileData }>('/api/profile/me', token, {
        method: 'PATCH',
        body: JSON.stringify({ [field]: nextImageUrl || null }),
      })
      setData((current) => current
        ? { ...current, profile: response.profile }
        : current)
      setImageEditorOpen(false)
      setImageFile(null)
      setImagePreviewUrl(null)
      showToast(imageTarget === 'avatar' ? 'Avatar actualizado.' : 'Banner actualizado.')

      const oldPath = getOwnedProfileImagePath(oldImageUrl, session.user.id)
      if (oldPath && oldPath !== uploadedPath) {
        try {
          if (!storageClient) storageClient = (await import('../../lib/supabase')).supabase
          if (storageClient) {
            const { error: removeError } = await storageClient.storage.from(profileMediaBucket).remove([oldPath])
            if (removeError) console.error('Unable to remove the previous profile image.', removeError)
          }
        } catch (removeError) {
          console.error('Unable to remove the previous profile image.', removeError)
        }
      }
    } catch (saveError) {
      if (uploadedPath && storageClient) {
        try {
          const { error: cleanupError } = await storageClient.storage.from(profileMediaBucket).remove([uploadedPath])
          if (cleanupError) console.error('Unable to clean up the failed profile image upload.', cleanupError)
        } catch (cleanupError) {
          console.error('Unable to clean up the failed profile image upload.', cleanupError)
        }
      }
      console.error('Unable to update profile image.', saveError)
      showToast(saveError instanceof Error ? saveError.message : 'No se pudo actualizar la imagen.')
    } finally {
      setSavingImage(false)
    }
  }

  const selectTopCard = useCallback((card: { id: string; inventoryId: string }) => {
    setForm((current) => ({ ...current, top_card_id: card.id }))
    setTopCardModalOpen(false)
  }, [])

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

  const activeProfileImage = imageTarget === 'avatar'
    ? data.profile.avatar_url
    : data.profile.banner_url
  const imagePreview = imageSource === 'device'
    ? imageFile ? imagePreviewUrl : activeProfileImage
    : imageUrl

  return (
    <div className="mx-auto w-full max-w-6xl">
      <div className="relative mb-6 overflow-hidden rounded-2xl border-2 border-black bg-panel shadow-[0_6px_0_#000]">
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
              {data.equipped?.some((item) => item.itemType === 'title') && (
                <p className="mt-1 truncate text-[10px] font-black text-amber-200">
                  «{data.equipped.find((item) => item.itemType === 'title')?.displayText}»
                </p>
              )}
            </div>
          </div>
          <button
            aria-label="Editar avatar o banner"
            className="absolute right-3 top-3 z-10 grid h-10 w-10 place-items-center rounded-full border-2 border-black bg-panel text-white shadow-[0_3px_0_#000] hover:bg-panel-raised"
            onClick={openImageEditor}
            title="Editar avatar o banner"
            type="button"
          >
            <Pencil aria-hidden="true" className="h-4 w-4" />
          </button>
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

      {error && (
        <p className="mb-5 border-2 border-rose-950 bg-rose-950/40 px-4 py-3 text-sm text-rose-100">
          {error}
        </p>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(280px,0.7fr)] xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_240px]">
        <form
          className="grid content-start gap-5 rounded-2xl border-2 border-black bg-panel p-4 shadow-[0_5px_0_#000] sm:p-5"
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
            @handle (público)
            <input
              className="mt-2 min-h-11 w-full min-w-0 border-2 border-black bg-[#0b0d13] px-3 text-sm font-medium normal-case text-white outline-none focus:border-violet-300"
              maxLength={24}
              onChange={(event) => {
                const value = event.target.value
                  .toLowerCase()
                  .replace(/\s+/g, '')
                  .replace(/[^a-z0-9_.]/g, '')
                setForm((current) => ({ ...current, handle: value }))
              }}
              placeholder="@usuario"
              required
              value={form.handle}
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
          <label className="text-[10px] font-black uppercase tracking-wider text-muted">
            Carta fijada
            <button
              className="mt-2 min-h-11 w-full min-w-0 border-2 border-black bg-[#0b0d13] px-3 text-xs font-bold text-left text-white disabled:opacity-50 text-left"
              disabled={!data}
              onClick={() => {
                if (!data) return
                setTopCardModalOpen(true)
              }}
              type="button"
            >
              {form.top_card_id ? (
                <span className="truncate inline-block max-w-[200px]">
                  {data.selectableCards.find((c) => c.id === form.top_card_id)?.name ?? 'Carta elegida'}
                </span>
              ) : (
                'Elegir carta destacada'
              )}
            </button>
            {form.top_card_id && (
              <button
                className="mt-2 min-h-8 shrink-0 border-2 border-black bg-[#0b0d13] px-2 text-[9px] font-black uppercase text-rose-200"
                onClick={() => setForm((current) => ({ ...current, top_card_id: '' }))}
                type="button"
              >
                Quitar
              </button>
            )}
          </label>
          <label className="text-[10px] font-black uppercase tracking-wider text-muted">
            Privacidad del perfil
            <select
              className="mt-2 min-h-11 w-full min-w-0 border-2 border-black bg-[#0b0d13] px-3 text-sm font-medium normal-case text-white outline-none focus:border-violet-300"
              onChange={(event) => setForm((current) => ({ ...current, profile_privacy: event.target.value }))}
              value={form.profile_privacy}
            >
              <option value="public">Público</option>
              <option value="friends_only">Solo amigos</option>
              <option value="private">Privado</option>
            </select>
            <p className="mt-1 text-[9px] text-muted">
              ¿Quién puede ver tu biografía, colección y estadísticas del perfil.
            </p>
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

        <div className="grid gap-5 xl:contents">
          <section className="rounded-2xl border-2 border-black bg-panel p-4 shadow-[0_5px_0_#000]">
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-violet-200">Estadísticas</p>
            <h2 className="mt-1 font-display text-xl font-black uppercase">Colección</h2>
            <div className="mt-4 grid gap-2">
              {rarityOptions.map((option) => (
                <div className="flex items-center justify-between rounded-xl border-2 border-black bg-[#0e1119] px-3 py-2" key={option.value}>
                  <span className="text-xs font-bold text-muted">{option.label}</span>
                  <span className="text-sm font-black tabular-nums">{data.stats.collectionByRarity[option.value] ?? 0}</span>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-2xl border-2 border-black bg-panel p-4 shadow-[0_5px_0_#000]">
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-violet-200">Destacada</p>
            <h2 className="mt-1 font-display text-xl font-black uppercase">Top card</h2>
            <div className="mt-4 flex justify-center">
              {data.topCard ? (
                <TradingCard card={data.topCard} compact />
              ) : (
                <div className="grid aspect-[2/3] w-full max-w-[190px] place-items-center rounded-xl border-2 border-dashed border-black bg-[#0e1119] text-center text-xs font-bold text-muted">
                  <div>
                    <ImagePlus aria-hidden="true" className="mx-auto mb-2 h-6 w-6 text-violet-200" />
                    Elige una carta de tu colección
                  </div>
                </div>
              )}
            </div>
          </section>

          <section className="rounded-2xl border-2 border-black bg-panel p-4 shadow-[0_5px_0_#000]">
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-violet-200">Medallas</p>
            <h2 className="mt-1 font-display text-xl font-black uppercase">Colección de medallas</h2>
            <div className="mt-4 flex gap-3">
              {data.medals?.length && data.medals.some((m) => m.earned) ? (
                data.medals
                  .filter((m) => m.earned)
                  .map((medal) => (
                    <MedalBadge
                      key={medal.franchiseId}
                      seriesName={medal.seriesName}
                      centerImageUrl={medal.centerImageUrl}
                      primaryColor={medal.primaryColor}
                      accentColor={medal.accentColor}
                      frameStyle={medal.frameStyle as 'classic' | 'ornate' | 'modern'}
                      size="sm"
                      earned
                    />
                  ))
              ) : (
                <div className="flex items-center justify-center rounded-xl border-2 border-dashed border-black bg-[#0e1119] px-4 py-3 text-center text-xs font-bold text-muted">
                  Todavía no has ganado medallas. Completa franquicias al 100 % para desbloquearlas.
                </div>
              )}
            </div>
          </section>
        </div>
      </div>

      {imageEditorOpen && (
        <div
          className="fixed inset-0 z-[100] grid place-items-center overflow-y-auto bg-black/80 p-4 backdrop-blur-sm"
          onClick={(event) => {
            if (event.target === event.currentTarget) closeImageEditor()
          }}
          role="presentation"
        >
          <section
            aria-labelledby="profile-image-dialog-title"
            aria-modal="true"
            className="my-auto w-full max-w-xl overflow-hidden rounded-2xl border-2 border-black bg-panel shadow-[0_8px_0_#000]"
            role="dialog"
          >
            <header className="flex items-center justify-between gap-3 border-b-2 border-black px-4 py-3 sm:px-5">
              <div>
                <p className="text-[9px] font-black uppercase tracking-[0.2em] text-violet-200">Personaliza tu perfil</p>
                <h2 className="mt-1 font-display text-xl font-black uppercase" id="profile-image-dialog-title">
                  Editar imágenes
                </h2>
              </div>
              <button
                aria-label="Cerrar editor de imágenes"
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full border-2 border-black bg-[#0b0d13] text-muted hover:text-white disabled:opacity-50"
                disabled={savingImage}
                onClick={closeImageEditor}
                type="button"
              >
                <X aria-hidden="true" className="h-4 w-4" />
              </button>
            </header>

            <form className="grid gap-4 p-4 sm:p-5" onSubmit={(event) => void saveProfileImage(event)}>
              <div aria-label="Imagen a editar" className="grid grid-cols-2 gap-2" role="group">
                {([
                  { value: 'avatar', label: 'Avatar' },
                  { value: 'banner', label: 'Banner' },
                ] as const).map((option) => (
                  <button
                    aria-pressed={imageTarget === option.value}
                    className={`min-h-10 rounded-xl border-2 border-black px-3 text-xs font-black uppercase shadow-[0_2px_0_#000] ${
                      imageTarget === option.value ? 'bg-violet-300 text-ink' : 'bg-[#0b0d13] text-muted'
                    }`}
                    key={option.value}
                    onClick={() => selectImageTarget(option.value)}
                    type="button"
                  >
                    {option.label}
                  </button>
                ))}
              </div>

              <div aria-label="Origen de imagen" className="flex flex-wrap gap-2" role="group">
                <button
                  aria-pressed={imageSource === 'url'}
                  className={`inline-flex min-h-9 flex-1 items-center justify-center gap-2 rounded-xl border-2 border-black px-3 text-[10px] font-black uppercase ${
                    imageSource === 'url' ? 'bg-panel-raised text-white' : 'bg-[#0b0d13] text-muted'
                  }`}
                  onClick={() => {
                    setImageSource('url')
                    setImageFile(null)
                    setImagePreviewUrl(null)
                    setImagePreviewFailed(false)
                  }}
                  type="button"
                >
                  <Link2 aria-hidden="true" className="h-3.5 w-3.5" />
                  URL externa
                </button>
                <button
                  aria-pressed={imageSource === 'device'}
                  className={`inline-flex min-h-9 flex-1 items-center justify-center gap-2 rounded-xl border-2 border-black px-3 text-[10px] font-black uppercase ${
                    imageSource === 'device' ? 'bg-panel-raised text-white' : 'bg-[#0b0d13] text-muted'
                  }`}
                  onClick={() => {
                    setImageSource('device')
                    setImageFile(null)
                    setImagePreviewUrl(null)
                    setImagePreviewFailed(false)
                  }}
                  type="button"
                >
                  <Upload aria-hidden="true" className="h-3.5 w-3.5" />
                  Subir desde dispositivo
                </button>
              </div>

              {imageSource === 'url' ? (
                <label className="text-[10px] font-black uppercase tracking-wider text-muted">
                  URL segura (HTTPS)
                  <input
                    autoComplete="url"
                    className="mt-2 min-h-11 w-full rounded-xl border-2 border-black bg-[#0b0d13] px-3 text-sm font-medium normal-case text-white outline-none focus:border-violet-300"
                    onChange={(event) => {
                      setImageUrl(event.target.value)
                      setImagePreviewFailed(false)
                    }}
                    placeholder="https://..."
                    type="url"
                    value={imageUrl}
                  />
                </label>
              ) : (
                <div className="rounded-xl border-2 border-black bg-[#0b0d13] p-3">
                  <input
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="sr-only"
                    onChange={selectImageFile}
                    ref={fileInputRef}
                    type="file"
                  />
                  <button
                    className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border-2 border-black bg-violet-300 px-3 text-xs font-black uppercase text-ink shadow-[0_3px_0_#000]"
                    onClick={() => fileInputRef.current?.click()}
                    type="button"
                  >
                    <ImagePlus aria-hidden="true" className="h-4 w-4" />
                    {imageFile ? 'Elegir otra imagen' : 'Elegir imagen del dispositivo'}
                  </button>
                  <p className="mt-2 text-[10px] leading-4 text-muted">
                    PNG, JPG, WEBP o GIF · máximo 5 MB
                  </p>
                  {imageFile && (
                    <p className="mt-1 truncate text-[10px] font-bold text-white" title={imageFile.name}>
                      {imageFile.name}
                    </p>
                  )}
                </div>
              )}

              <div className="rounded-xl border-2 border-black bg-[#0b0d13] p-3">
                <p className="mb-2 text-[9px] font-black uppercase tracking-wider text-muted">Vista previa</p>
                <div className={`mx-auto grid place-items-center overflow-hidden border-2 border-black bg-panel ${
                  imageTarget === 'avatar'
                    ? 'aspect-square w-28 rounded-full'
                    : 'aspect-[3/1] w-full rounded-xl'
                }`}>
                  {imagePreview && !imagePreviewFailed ? (
                    <img
                      alt={`Vista previa de ${imageTarget === 'avatar' ? 'avatar' : 'banner'}`}
                      className="h-full w-full object-cover"
                      onError={() => setImagePreviewFailed(true)}
                      referrerPolicy="no-referrer"
                      src={imagePreview}
                    />
                  ) : (
                    <span className="px-3 text-center text-[10px] font-bold text-muted">
                      {imagePreview ? 'No se pudo cargar esta imagen.' : 'Sin imagen seleccionada'}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap justify-end gap-2 border-t-2 border-black pt-4">
                <button
                  className="min-h-10 rounded-xl border-2 border-black bg-[#0b0d13] px-4 text-xs font-black uppercase text-muted"
                  disabled={savingImage}
                  onClick={closeImageEditor}
                  type="button"
                >
                  Cancelar
                </button>
                <button
                  className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border-2 border-black bg-emerald-200 px-4 text-xs font-black uppercase text-ink shadow-[0_3px_0_#000] disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={savingImage || (imageSource === 'device' && !imageFile)}
                  type="submit"
                >
                  {savingImage
                    ? <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
                    : <Save aria-hidden="true" className="h-4 w-4" />}
                  {savingImage ? 'Guardando...' : 'Guardar imagen'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    
    {data && (
      <CardSelectionModal
        token={token}
        open={topCardModalOpen}
        onClose={() => setTopCardModalOpen(false)}
        onSelect={selectTopCard}
        onClear={() => setForm((current) => ({ ...current, top_card_id: '' }))}
        eligibleCards={data.selectableCards.map((card) => ({
          ...card,
          userCardId: card.inventoryId,
          is_untradeable: false,
        }))}
        clearable
        title="Carta destacada"
      />
    )}
    </div>
  )
}
