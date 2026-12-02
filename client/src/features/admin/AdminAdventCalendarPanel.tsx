import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from 'react'
import { Coins, ImagePlus, LoaderCircle, Save, Ticket, Trash2, Upload } from 'lucide-react'
import { useToast } from '../../components/toast/useToast'
import { apiRequest } from '../../lib/api'

type AdventCalendarRow = {
  day_of_month: number
  reward_tickets: number
  reward_coins: number
  background_url: string | null
  reward_locked: boolean
}

type AdventDayForm = {
  day_of_month: number
  reward_tickets: string
  reward_coins: string
  background_url: string
  reward_locked: boolean
}

type UploadedImage = {
  path: string
  url: string
}

const bucketName = 'advent-calendar-media'
const maxImageBytes = 5 * 1024 * 1024
const imageExtensions: Record<string, string> = {
  'image/gif': 'gif',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

function toFormRows(rows: AdventCalendarRow[]): AdventDayForm[] {
  return rows.map((row) => ({
    day_of_month: row.day_of_month,
    reward_tickets: String(row.reward_tickets),
    reward_coins: String(row.reward_coins),
    background_url: row.background_url ?? '',
    reward_locked: row.reward_locked,
  }))
}

function getStorageObjectPath(imageUrl: string) {
  if (!import.meta.env.VITE_SUPABASE_URL) return null
  try {
    const url = new URL(imageUrl)
    const supabaseUrl = new URL(import.meta.env.VITE_SUPABASE_URL)
    const publicPath = `/storage/v1/object/public/${bucketName}/`
    if (url.origin !== supabaseUrl.origin || !url.pathname.startsWith(publicPath)) return null
    return decodeURIComponent(url.pathname.slice(publicPath.length))
  } catch {
    return null
  }
}

export function AdminAdventCalendarPanel({ token }: { token: string }) {
  const showToast = useToast()
  const [savedDays, setSavedDays] = useState<AdventDayForm[]>([])
  const [days, setDays] = useState<AdventDayForm[]>([])
  const [pendingUploads, setPendingUploads] = useState<UploadedImage[]>([])
  const [uploadingDays, setUploadingDays] = useState<Set<number>>(new Set())
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const loadCalendar = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const result = await apiRequest<{ days: AdventCalendarRow[] }>('/api/admin/advent-calendar', token)
      const rows = toFormRows(result.days)
      setSavedDays(rows)
      setDays(rows)
      setPendingUploads([])
    } catch (loadError) {
      console.error('Unable to load advent calendar configuration.', loadError)
      setError(loadError instanceof Error ? loadError.message : 'No se pudo cargar el calendario.')
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    void Promise.resolve().then(loadCalendar)
  }, [loadCalendar])

  const hasChanges = useMemo(
    () => JSON.stringify(days) !== JSON.stringify(savedDays) || pendingUploads.length > 0,
    [days, pendingUploads.length, savedDays],
  )
  const hasUploading = uploadingDays.size > 0

  const updateDay = (day: number, patch: Partial<AdventDayForm>) => {
    setDays((current) => current.map((item) =>
      item.day_of_month === day ? { ...item, ...patch } : item,
    ))
  }

  const removeStorageObjects = async (paths: string[]) => {
    const uniquePaths = [...new Set(paths)]
    if (uniquePaths.length === 0) return true
    try {
      const { supabase } = await import('../../lib/supabase')
      if (!supabase) throw new Error('Supabase Storage is not configured.')
      const { error: removeError } = await supabase.storage.from(bucketName).remove(uniquePaths)
      if (removeError) throw removeError
      return true
    } catch (removeError) {
      console.error('Unable to remove unused advent calendar images.', removeError)
      return false
    }
  }

  const uploadBackground = async (day: number, file: File | undefined) => {
    if (!file) return
    if (!imageExtensions[file.type]) {
      showToast('Elige una imagen PNG, JPG, WEBP o GIF.')
      return
    }
    if (file.size > maxImageBytes) {
      showToast('La imagen debe pesar 5 MB o menos.')
      return
    }

    setUploadingDays((current) => new Set(current).add(day))
    let uploadedPath: string | null = null
    let storageClient: typeof import('../../lib/supabase').supabase | null = null
    try {
      const { supabase } = await import('../../lib/supabase')
      storageClient = supabase
      if (!storageClient) throw new Error('Supabase Storage no está configurado.')

      const extension = imageExtensions[file.type]
      const objectPath = `day-${String(day).padStart(2, '0')}/${crypto.randomUUID()}.${extension}`
      uploadedPath = objectPath
      const { error: uploadError } = await storageClient.storage
        .from(bucketName)
        .upload(objectPath, file, {
          cacheControl: '31536000',
          contentType: file.type,
          upsert: false,
        })
      if (uploadError) throw uploadError

      const url = storageClient.storage.from(bucketName).getPublicUrl(objectPath).data.publicUrl
      updateDay(day, { background_url: url })
      setPendingUploads((current) => [...current, { path: objectPath, url }])
      showToast(`Fondo del día ${day} cargado. Guarda los cambios para publicarlo.`)
    } catch (uploadError) {
      if (uploadedPath && storageClient) {
        const { error: cleanupError } = await storageClient.storage.from(bucketName).remove([uploadedPath])
        if (cleanupError) console.error('Unable to clean up failed advent background upload.', cleanupError)
      }
      console.error('Unable to upload advent calendar background.', uploadError)
      showToast(uploadError instanceof Error ? uploadError.message : 'No se pudo subir la imagen.')
    } finally {
      setUploadingDays((current) => {
        const next = new Set(current)
        next.delete(day)
        return next
      })
    }
  }

  const saveConfiguration = async () => {
    if (hasUploading || days.length !== 31) return
    const normalizedDays = days.map((day) => ({
      day_of_month: day.day_of_month,
      reward_tickets: Number(day.reward_tickets),
      reward_coins: Number(day.reward_coins),
      background_url: day.background_url.trim() || null,
    }))
    const invalidReward = normalizedDays.some((day) =>
      !Number.isInteger(day.reward_tickets) ||
      day.reward_tickets < 0 ||
      day.reward_tickets > 100 ||
      !Number.isSafeInteger(day.reward_coins) ||
      day.reward_coins < 0 ||
      day.reward_coins > 1_000_000 ||
      (day.reward_tickets === 0 && day.reward_coins === 0),
    )
    if (invalidReward) {
      showToast('Cada día debe tener tickets y/o monedas válidos.')
      return
    }
    setSaving(true)
    setError('')
    try {
      const result = await apiRequest<{ days: AdventCalendarRow[] }>('/api/admin/advent-calendar', token, {
        method: 'PUT',
        body: JSON.stringify({ days: normalizedDays }),
      })
      const normalizedResult = [...result.days].sort((left, right) => left.day_of_month - right.day_of_month)
      const nextSavedDays = toFormRows(normalizedResult)
      const retainedUrls = new Set(normalizedResult.flatMap((day) =>
        day.background_url ? [day.background_url] : [],
      ))
      const obsoletePaths = [
        ...savedDays
          .filter((day) => !retainedUrls.has(day.background_url))
          .map((day) => getStorageObjectPath(day.background_url))
          .filter((path): path is string => Boolean(path)),
        ...pendingUploads
          .filter((upload) => !retainedUrls.has(upload.url))
          .map((upload) => upload.path),
      ]
      const cleanupSucceeded = await removeStorageObjects(obsoletePaths)
      setSavedDays(nextSavedDays)
      setDays(nextSavedDays)
      setPendingUploads([])
      showToast(cleanupSucceeded
        ? 'Configuración del calendario guardada.'
        : 'Configuración guardada; no se pudieron borrar algunos fondos antiguos.')
    } catch (saveError) {
      console.error('Unable to save advent calendar configuration.', saveError)
      setError(saveError instanceof Error ? saveError.message : 'No se pudo guardar la configuración.')
    } finally {
      setSaving(false)
    }
  }

  const discardChanges = async () => {
    if (hasUploading || saving) return
    const cleanupSucceeded = await removeStorageObjects(pendingUploads.map((upload) => upload.path))
    setDays(savedDays)
    setPendingUploads([])
    showToast(cleanupSucceeded
      ? 'Se descartaron los cambios.'
      : 'Se descartaron los cambios, pero algunos archivos temporales no se pudieron borrar.')
  }

  if (loading) {
    return (
      <section className="mt-10 flex scroll-mt-24 items-center gap-2 border-t-2 border-black pt-8 text-sm text-muted" id="admin-advent-calendar">
        <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
        Cargando configuración del calendario...
      </section>
    )
  }

  return (
    <section className="mt-10 min-w-0 scroll-mt-24 border-t-2 border-black pt-8" id="admin-advent-calendar">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.22em] text-emerald-200">
            Administración de eventos
          </p>
          <h2 className="mt-1 font-display text-2xl font-black uppercase">Calendario de Adviento</h2>
          <p className="mt-2 max-w-3xl text-xs leading-5 text-muted">
            Edita tickets, monedas y fondo de cada día. El evento permanece del 1 al 31 de diciembre (UTC); tras el primer reclamo anual, se bloquean los importes de ese día para mantener el mismo premio para todos.
          </p>
        </div>
        <span className="rounded-full border-2 border-black bg-panel px-3 py-1 text-[10px] font-black uppercase text-emerald-100">
          {days.length} días
        </span>
      </div>

      {error && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-rose-950 bg-rose-950/40 px-4 py-3 text-sm text-rose-100">
          <p>{error}</p>
          {days.length !== 31 && (
            <button
              className="min-h-9 rounded-lg border-2 border-black bg-panel px-3 text-xs font-bold text-white"
              onClick={() => void loadCalendar()}
              type="button"
            >
              Reintentar
            </button>
          )}
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center justify-end gap-2">
        <button
          className="min-h-10 rounded-xl border-2 border-black bg-panel px-4 text-xs font-black uppercase text-muted disabled:opacity-40"
          disabled={!hasChanges || saving || hasUploading}
          onClick={() => void discardChanges()}
          type="button"
        >
          Descartar
        </button>
        <button
          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border-2 border-black bg-emerald-200 px-4 text-xs font-black uppercase text-ink shadow-[0_3px_0_#000] disabled:cursor-not-allowed disabled:opacity-40"
          disabled={!hasChanges || saving || hasUploading}
          onClick={() => void saveConfiguration()}
          type="button"
        >
          {saving
            ? <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
            : <Save aria-hidden="true" className="h-4 w-4" />}
          {saving ? 'Guardando...' : 'Guardar los 31 días'}
        </button>
      </div>

      {days.length !== 31 ? (
        <p className="rounded-xl border-2 border-rose-950 bg-rose-950/40 p-4 text-sm text-rose-100">
          La configuración debe contener exactamente 31 días. Vuelve a cargarla antes de editar.
        </p>
      ) : (
        <div className="grid min-w-0 gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {days.map((day) => (
            <article
              className="min-w-0 overflow-hidden rounded-2xl border-2 border-black bg-panel shadow-[0_4px_0_#000]"
              key={day.day_of_month}
            >
              <div
                className="relative flex h-24 items-end justify-between overflow-hidden bg-gradient-to-br from-emerald-950 to-[#111820] bg-cover bg-center p-3"
                style={day.background_url
                  ? { backgroundImage: `linear-gradient(#0b0d13aa,#0b0d13cc), url(${JSON.stringify(day.background_url)})` }
                  : undefined}
              >
                <span className="font-display text-2xl font-black uppercase text-white">
                  Día {String(day.day_of_month).padStart(2, '0')}
                </span>
                <span className="grid justify-items-end gap-1">
                  {day.reward_locked && (
                    <span className="rounded-full border-2 border-black bg-rose-300 px-2 py-1 text-[8px] font-black uppercase text-ink">
                      Premio bloqueado
                    </span>
                  )}
                  <span className="rounded-full border-2 border-black bg-black/50 px-2 py-1 text-[9px] font-black uppercase text-emerald-100">
                    Vista previa
                  </span>
                </span>
              </div>

              <div className="grid gap-3 p-3 sm:p-4">
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-[9px] font-black uppercase tracking-wider text-muted">
                    Tickets (0–100)
                    <span className="relative mt-1 block">
                      <Ticket aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-amber-100" />
                      <input
                        className="min-h-10 w-full rounded-lg border-2 border-black bg-[#0b0d13] pl-8 pr-2 text-sm font-bold text-white outline-none focus:border-emerald-200"
                        disabled={saving || day.reward_locked}
                        max={100}
                        min={0}
                        onChange={(event) => updateDay(day.day_of_month, { reward_tickets: event.target.value })}
                        type="number"
                        value={day.reward_tickets}
                      />
                    </span>
                  </label>
                  <label className="text-[9px] font-black uppercase tracking-wider text-muted">
                    Monedas (0–1M)
                    <span className="relative mt-1 block">
                      <Coins aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-yellow-200" />
                      <input
                        className="min-h-10 w-full rounded-lg border-2 border-black bg-[#0b0d13] pl-8 pr-2 text-sm font-bold text-white outline-none focus:border-emerald-200"
                        disabled={saving || day.reward_locked}
                        max={1_000_000}
                        min={0}
                        onChange={(event) => updateDay(day.day_of_month, { reward_coins: event.target.value })}
                        type="number"
                        value={day.reward_coins}
                      />
                    </span>
                  </label>
                </div>

                <label className="text-[9px] font-black uppercase tracking-wider text-muted">
                  Fondo por URL segura
                  <input
                    className="mt-1 min-h-10 w-full min-w-0 rounded-lg border-2 border-black bg-[#0b0d13] px-3 text-xs font-medium normal-case text-white outline-none focus:border-emerald-200"
                    disabled={saving || uploadingDays.has(day.day_of_month)}
                    onChange={(event) => updateDay(day.day_of_month, { background_url: event.target.value })}
                    placeholder="https://..."
                    type="url"
                    value={day.background_url}
                  />
                </label>

                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex min-h-9 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg border-2 border-black bg-[#202638] px-3 text-[9px] font-black uppercase text-white hover:bg-[#2b3348]">
                    {uploadingDays.has(day.day_of_month)
                      ? <LoaderCircle aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                      : <Upload aria-hidden="true" className="h-3.5 w-3.5" />}
                    {uploadingDays.has(day.day_of_month) ? 'Subiendo...' : 'Subir imagen'}
                    <input
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="sr-only"
                      disabled={saving || uploadingDays.has(day.day_of_month)}
                      onChange={(event: ChangeEvent<HTMLInputElement>) => {
                        const file = event.currentTarget.files?.[0]
                        event.currentTarget.value = ''
                        void uploadBackground(day.day_of_month, file)
                      }}
                      type="file"
                    />
                  </label>
                  {day.background_url && (
                    <button
                      aria-label={`Quitar fondo del día ${day.day_of_month}`}
                      className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border-2 border-black bg-rose-950/70 text-rose-100 hover:bg-rose-300 hover:text-ink"
                      disabled={saving || uploadingDays.has(day.day_of_month)}
                      onClick={() => updateDay(day.day_of_month, { background_url: '' })}
                      title="Quitar fondo"
                      type="button"
                    >
                      <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                    </button>
                  )}
                  {!day.background_url && (
                    <span className="inline-flex min-h-9 items-center gap-1 text-[9px] font-bold text-muted">
                      <ImagePlus aria-hidden="true" className="h-3.5 w-3.5" />
                      Sin fondo
                    </span>
                  )}
                </div>
                <p className="text-[9px] leading-4 text-muted">PNG, JPG, WEBP o GIF · máximo 5 MB</p>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}
