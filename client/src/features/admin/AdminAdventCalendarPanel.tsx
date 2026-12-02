import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from 'react'
import { CalendarDays, Check, ChevronDown, Coins, ImagePlus, Layers, LoaderCircle, Save, Ticket, Trash2, Upload } from 'lucide-react'
import { useToast } from '../../components/toast/useToast'
import { apiRequest } from '../../lib/api'
import { CollapsibleAdminSection } from './CollapsibleAdminSection'

type AdventCalendarRow = {
  day_of_month: number
  reward_tickets: number
  reward_coins: number
  background_url: string | null
  reward_locked: boolean
  has_claims?: boolean
}

type AdventDayForm = {
  day_of_month: number
  reward_tickets: string
  reward_coins: string
  background_url: string
  has_claims: boolean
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
    has_claims: Boolean(row.has_claims),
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

export function AdminAdventCalendarPanel({
  token,
  open,
  onToggle,
}: {
  token: string
  open: boolean
  onToggle: () => void
}) {
  const showToast = useToast()
  const [savedDays, setSavedDays] = useState<AdventDayForm[]>([])
  const [days, setDays] = useState<AdventDayForm[]>([])
  const [pendingUploads, setPendingUploads] = useState<UploadedImage[]>([])
  const [uploadingDays, setUploadingDays] = useState<Set<number>>(new Set())
  const [uploadingBatch, setUploadingBatch] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  // Group assignment state
  const [openBatchPanel, setOpenBatchPanel] = useState(true)
  const [openDaysGrid, setOpenDaysGrid] = useState(true)
  const [selectedDays, setSelectedDays] = useState<Set<number>>(new Set())
  const [paletteUrls, setPaletteUrls] = useState<string[]>([])
  const [selectedPaletteUrl, setSelectedPaletteUrl] = useState<string>('')
  const [customGroupUrl, setCustomGroupUrl] = useState('')
  const [groupTickets, setGroupTickets] = useState('5')
  const [groupCoins, setGroupCoins] = useState('50')

  const loadCalendar = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const result = await apiRequest<{ days: AdventCalendarRow[] }>('/api/admin/advent-calendar', token)
      const rows = toFormRows(result.days)
      setSavedDays(rows)
      setDays(rows)
      setPendingUploads([])
      const existingUrls = [...new Set(rows.map((row) => row.background_url).filter(Boolean))]
      setPaletteUrls(existingUrls)
      setSelectedPaletteUrl(existingUrls[0] ?? '')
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
  const hasUploading = uploadingDays.size > 0 || uploadingBatch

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

  const uploadSingleFile = async (folder: string, file: File) => {
    const extension = imageExtensions[file.type]
    if (!extension) {
      throw new Error(`Formato no válido (${file.name}): usa PNG, JPG, WEBP o GIF.`)
    }
    if (file.size > maxImageBytes) {
      throw new Error(`${file.name} supera los 5 MB máximos.`)
    }
    const { supabase } = await import('../../lib/supabase')
    if (!supabase) throw new Error('Supabase Storage no está configurado.')

    const objectPath = `${folder}/${crypto.randomUUID()}.${extension}`
    const { error: uploadError } = await supabase.storage
      .from(bucketName)
      .upload(objectPath, file, {
        cacheControl: '31536000',
        contentType: file.type,
        upsert: false,
      })
    if (uploadError) throw uploadError

    const url = supabase.storage.from(bucketName).getPublicUrl(objectPath).data.publicUrl
    return { path: objectPath, url }
  }

  const uploadBackground = async (day: number, file: File | undefined) => {
    if (!file) return
    setUploadingDays((current) => new Set(current).add(day))
    try {
      const uploaded = await uploadSingleFile(`day-${String(day).padStart(2, '0')}`, file)
      updateDay(day, { background_url: uploaded.url })
      setPendingUploads((current) => [...current, uploaded])
      setPaletteUrls((current) => (current.includes(uploaded.url) ? current : [uploaded.url, ...current]))
      setSelectedPaletteUrl(uploaded.url)
      showToast(`Fondo del día ${day} cargado. Guarda los cambios para publicarlo.`)
    } catch (uploadError) {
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

  const uploadGroupBatch = async (files: FileList | null) => {
    if (!files || files.length === 0) return
    setUploadingBatch(true)
    const uploadedItems: UploadedImage[] = []
    let failures = 0
    try {
      for (const file of Array.from(files)) {
        try {
          const uploaded = await uploadSingleFile('group-batch', file)
          uploadedItems.push(uploaded)
        } catch (fileError) {
          failures += 1
          console.error('Batch advent background upload error.', fileError)
        }
      }
      if (uploadedItems.length > 0) {
        const urls = uploadedItems.map((item) => item.url)
        setPendingUploads((current) => [...current, ...uploadedItems])
        setPaletteUrls((current) => [...new Set([...urls, ...current])])
        setSelectedPaletteUrl(urls[0])
        showToast(
          failures > 0
            ? `${uploadedItems.length} imagen(es) subidas, ${failures} fallida(s).`
            : `${uploadedItems.length} imagen(es) listas en la galería para asignar.`,
        )
      } else {
        showToast('No se pudo subir ninguna imagen. Revisa formato (PNG/JPG/WEBP/GIF) y tamaño (≤ 5 MB).')
      }
    } finally {
      setUploadingBatch(false)
    }
  }

  const addCustomUrlToPalette = () => {
    const trimmed = customGroupUrl.trim()
    if (!trimmed) return
    try {
      const parsed = new URL(trimmed)
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        showToast('Usa una URL válida (https://...).')
        return
      }
    } catch {
      showToast('URL no válida.')
      return
    }
    setPaletteUrls((current) => (current.includes(trimmed) ? current : [trimmed, ...current]))
    setSelectedPaletteUrl(trimmed)
    setCustomGroupUrl('')
  }

  const toggleDaySelected = (day: number) => {
    setSelectedDays((current) => {
      const next = new Set(current)
      if (next.has(day)) next.delete(day)
      else next.add(day)
      return next
    })
  }

  const applySelectedImageToGroup = () => {
    if (selectedDays.size === 0 || !selectedPaletteUrl) return
    setDays((current) =>
      current.map((day) =>
        selectedDays.has(day.day_of_month) ? { ...day, background_url: selectedPaletteUrl } : day,
      ),
    )
    showToast(`Imagen aplicada a ${selectedDays.size} día(s). Recuerda guardar los 31 días.`)
  }

  const distributeGalleryToGroup = () => {
    if (selectedDays.size === 0 || paletteUrls.length === 0) return
    const orderedDays = [...selectedDays].sort((a, b) => a - b)
    const assignment = new Map<number, string>()
    orderedDays.forEach((dayNumber, idx) => {
      assignment.set(dayNumber, paletteUrls[idx % paletteUrls.length])
    })
    setDays((current) =>
      current.map((day) =>
        assignment.has(day.day_of_month)
          ? { ...day, background_url: assignment.get(day.day_of_month)! }
          : day,
      ),
    )
    showToast(`Se repartieron ${paletteUrls.length} fondo(s) entre ${orderedDays.length} día(s).`)
  }

  const clearBackgroundsForGroup = () => {
    if (selectedDays.size === 0) return
    setDays((current) =>
      current.map((day) =>
        selectedDays.has(day.day_of_month) ? { ...day, background_url: '' } : day,
      ),
    )
    showToast(`Fondo quitado de ${selectedDays.size} día(s).`)
  }

  const applyRewardsToGroup = () => {
    if (selectedDays.size === 0) return
    const ticketsNum = Number(groupTickets)
    const coinsNum = Number(groupCoins)
    if (
      !Number.isInteger(ticketsNum) || ticketsNum < 0 || ticketsNum > 100
      || !Number.isSafeInteger(coinsNum) || coinsNum < 0 || coinsNum > 1_000_000
      || (ticketsNum === 0 && coinsNum === 0)
    ) {
      showToast('Indica tickets (0–100) y/o monedas (0–1M) válidos para el grupo.')
      return
    }
    setDays((current) =>
      current.map((day) =>
        selectedDays.has(day.day_of_month)
          ? { ...day, reward_tickets: String(ticketsNum), reward_coins: String(coinsNum) }
          : day,
      ),
    )
    showToast(`Premios (${ticketsNum} tickets, ${coinsNum} monedas) aplicados a ${selectedDays.size} día(s).`)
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
    const existingUrls = [...new Set(savedDays.map((row) => row.background_url).filter(Boolean))]
    setPaletteUrls(existingUrls)
    setSelectedPaletteUrl(existingUrls[0] ?? '')
    showToast(cleanupSucceeded
      ? 'Se descartaron los cambios.'
      : 'Se descartaron los cambios, pero algunos archivos temporales no se pudieron borrar.')
  }

  return (
    <CollapsibleAdminSection
      accentClass="text-emerald-200"
      badge={`${days.length} días`}
      eyebrow="Administración de eventos"
      icon={<CalendarDays aria-hidden="true" className="h-5 w-5" />}
      id="admin-advent-calendar"
      onToggle={onToggle}
      open={open}
      subtitle="Edita premios de los 31 días y sube o asigna fondos por grupos de cajitas."
      title="Calendario de Adviento"
    >
      {loading ? (
        <div className="flex items-center gap-2 py-6 text-sm text-muted">
          <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
          Cargando configuración del calendario...
        </div>
      ) : (
        <>
          <p className="mb-4 max-w-3xl text-xs leading-5 text-muted">
            Edita libremente tickets, monedas y fondo de cada día (del 1 al 31 de diciembre UTC). Los jugadores que ya reclamaron conservan el registro histórico de lo recibido, pero puedes actualizar los premios para los siguientes reclamos en cualquier momento.
          </p>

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

          <div className="mb-5 flex flex-wrap items-center justify-end gap-2">
            <button
              className="min-h-10 rounded-xl border-2 border-black bg-[#0b0d13] px-4 text-xs font-black uppercase text-muted disabled:opacity-40"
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
            <div className="grid gap-5">
              {/* Group / Batch background uploader and assigner */}
              <div className="border-2 border-black bg-[#0b0d13] shadow-[0_4px_0_#000]">
                <button
                  aria-expanded={openBatchPanel}
                  className="flex w-full items-center justify-between gap-3 p-4 text-left hover:bg-[#141826]"
                  onClick={() => setOpenBatchPanel((current) => !current)}
                  type="button"
                >
                  <div className="flex items-center gap-3">
                    <span className="grid h-9 w-9 place-items-center border-2 border-black bg-[#202538] text-emerald-200">
                      <Layers aria-hidden="true" className="h-4 w-4" />
                    </span>
                    <div>
                      <h3 className="font-display text-lg font-black uppercase text-white">
                        Asignación de fondos por grupos
                      </h3>
                      <p className="text-[11px] text-muted">
                        Sube varias fotos de una vez, marca grupos de días y asígnalas en un clic.
                      </p>
                    </div>
                  </div>
                  <ChevronDown className={`h-4 w-4 text-white transition-transform ${openBatchPanel ? 'rotate-180' : ''}`} />
                </button>

                {openBatchPanel && (
                  <div className="grid gap-4 border-t-2 border-black p-4">
                    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                      {/* Left: Upload multiple & palette */}
                      <div className="grid gap-3 rounded-xl border-2 border-black bg-panel p-3.5">
                        <p className="text-[10px] font-black uppercase tracking-wider text-emerald-200">
                          1. Galería de fondos ({paletteUrls.length})
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <label className="inline-flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-lg border-2 border-black bg-emerald-200 px-3 text-[10px] font-black uppercase text-ink shadow-[0_2px_0_#000] hover:bg-emerald-100">
                            {uploadingBatch
                              ? <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
                              : <Upload aria-hidden="true" className="h-4 w-4" />}
                            {uploadingBatch ? 'Subiendo lote...' : 'Subir varias fotos'}
                            <input
                              accept="image/png,image/jpeg,image/webp,image/gif"
                              className="sr-only"
                              disabled={saving || uploadingBatch}
                              multiple
                              onChange={(event: ChangeEvent<HTMLInputElement>) => {
                                const files = event.currentTarget.files
                                void uploadGroupBatch(files)
                                event.currentTarget.value = ''
                              }}
                              type="file"
                            />
                          </label>
                          <div className="flex min-w-0 flex-1 gap-1.5">
                            <input
                              className="min-h-10 min-w-0 flex-1 rounded-lg border-2 border-black bg-[#0b0d13] px-2.5 text-xs text-white outline-none placeholder:text-muted focus:border-emerald-200"
                              onChange={(event) => setCustomGroupUrl(event.target.value)}
                              placeholder="O pegar URL (https://...)"
                              type="url"
                              value={customGroupUrl}
                            />
                            <button
                              className="min-h-10 rounded-lg border-2 border-black bg-[#202638] px-3 text-[10px] font-black uppercase text-white hover:bg-[#2b3348]"
                              onClick={addCustomUrlToPalette}
                              type="button"
                            >
                              Añadir
                            </button>
                          </div>
                        </div>

                        {paletteUrls.length === 0 ? (
                          <p className="rounded-lg border border-dashed border-black bg-[#0b0d13] p-4 text-xs text-muted">
                            Sube una o varias imágenes (o pega URLs) para crear tu galería y asignarlas a los días.
                          </p>
                        ) : (
                          <div className="grid max-h-48 grid-cols-3 gap-2 overflow-y-auto pr-1 sm:grid-cols-4">
                            {paletteUrls.map((url, idx) => {
                              const isSelected = selectedPaletteUrl === url
                              return (
                                <button
                                  aria-label={`Seleccionar fondo ${idx + 1}`}
                                  aria-pressed={isSelected}
                                  className={`relative h-16 overflow-hidden rounded-lg border-2 bg-cover bg-center transition ${
                                    isSelected ? 'border-emerald-200 ring-2 ring-emerald-200/40' : 'border-black opacity-80 hover:opacity-100'
                                  }`}
                                  key={url}
                                  onClick={() => setSelectedPaletteUrl(url)}
                                  style={{ backgroundImage: `url(${JSON.stringify(url)})` }}
                                  type="button"
                                >
                                  {isSelected && (
                                    <span className="absolute right-1 top-1 grid h-5 w-5 place-items-center rounded-full border border-black bg-emerald-200 text-ink">
                                      <Check aria-hidden="true" className="h-3 w-3" />
                                    </span>
                                  )}
                                  <span className="absolute bottom-1 left-1 rounded bg-black/75 px-1 text-[9px] font-black text-white">
                                    #{idx + 1}
                                  </span>
                                </button>
                              )
                            })}
                          </div>
                        )}
                      </div>

                      {/* Right: Day selector */}
                      <div className="grid gap-3 rounded-xl border-2 border-black bg-panel p-3.5">
                        <p className="text-[10px] font-black uppercase tracking-wider text-emerald-200">
                          2. Seleccionar días ({selectedDays.size} seleccionados)
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            className="rounded-md border border-black bg-[#0b0d13] px-2 py-1 text-[9px] font-black uppercase text-white hover:bg-emerald-200 hover:text-ink"
                            onClick={() => setSelectedDays(new Set(days.map((d) => d.day_of_month)))}
                            type="button"
                          >
                            Todos
                          </button>
                          {[
                            { label: '1–7', from: 1, to: 7 },
                            { label: '8–14', from: 8, to: 14 },
                            { label: '15–21', from: 15, to: 21 },
                            { label: '22–28', from: 22, to: 28 },
                            { label: '29–31', from: 29, to: 31 },
                          ].map((range) => (
                            <button
                              className="rounded-md border border-black bg-[#0b0d13] px-2 py-1 text-[9px] font-black uppercase text-white hover:bg-emerald-200 hover:text-ink"
                              key={range.label}
                              onClick={() =>
                                setSelectedDays(
                                  new Set(
                                    days
                                      .filter((d) => d.day_of_month >= range.from && d.day_of_month <= range.to)
                                      .map((d) => d.day_of_month),
                                  ),
                                )
                              }
                              type="button"
                            >
                              {range.label}
                            </button>
                          ))}
                          <button
                            className="rounded-md border border-black bg-[#0b0d13] px-2 py-1 text-[9px] font-black uppercase text-white hover:bg-emerald-200 hover:text-ink"
                            onClick={() => setSelectedDays(new Set(days.filter((d) => d.day_of_month % 2 === 1).map((d) => d.day_of_month)))}
                            type="button"
                          >
                            Impares
                          </button>
                          <button
                            className="rounded-md border border-black bg-[#0b0d13] px-2 py-1 text-[9px] font-black uppercase text-white hover:bg-emerald-200 hover:text-ink"
                            onClick={() => setSelectedDays(new Set(days.filter((d) => d.day_of_month % 2 === 0).map((d) => d.day_of_month)))}
                            type="button"
                          >
                            Pares
                          </button>
                          <button
                            className="rounded-md border border-black bg-[#0b0d13] px-2 py-1 text-[9px] font-black uppercase text-amber-200 hover:bg-amber-200 hover:text-ink"
                            onClick={() => setSelectedDays(new Set(days.filter((d) => !d.background_url).map((d) => d.day_of_month)))}
                            type="button"
                          >
                            Sin fondo
                          </button>
                          <button
                            className="rounded-md border border-black bg-[#0b0d13] px-2 py-1 text-[9px] font-black uppercase text-rose-200 hover:bg-rose-300 hover:text-ink"
                            onClick={() => setSelectedDays(new Set())}
                            type="button"
                          >
                            Limpiar
                          </button>
                        </div>

                        <div className="grid grid-cols-7 gap-1.5 sm:grid-cols-8">
                          {days.map((day) => {
                            const active = selectedDays.has(day.day_of_month)
                            return (
                              <button
                                aria-pressed={active}
                                className={`relative grid h-9 place-items-center rounded-lg border-2 text-xs font-black tabular-nums transition ${
                                  active
                                    ? 'border-emerald-200 bg-emerald-200 text-ink'
                                    : 'border-black bg-[#0b0d13] text-white hover:border-white/40'
                                }`}
                                key={`sel-${day.day_of_month}`}
                                onClick={() => toggleDaySelected(day.day_of_month)}
                                type="button"
                              >
                                {String(day.day_of_month).padStart(2, '0')}
                                {day.background_url && (
                                  <span
                                    aria-hidden="true"
                                    className={`absolute bottom-0.5 right-0.5 h-1.5 w-1.5 rounded-full ${
                                      active ? 'bg-ink' : 'bg-emerald-300'
                                    }`}
                                  />
                                )}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-black pt-3">
                      <div className="flex flex-wrap items-end gap-2">
                        <label className="text-[9px] font-black uppercase tracking-wider text-muted">
                          Tickets grupo
                          <input
                            className="mt-1 min-h-9 w-24 rounded-lg border-2 border-black bg-panel px-2 text-xs font-bold text-white outline-none focus:border-emerald-200"
                            disabled={saving}
                            max={100}
                            min={0}
                            onChange={(event) => setGroupTickets(event.target.value)}
                            type="number"
                            value={groupTickets}
                          />
                        </label>
                        <label className="text-[9px] font-black uppercase tracking-wider text-muted">
                          Monedas grupo
                          <input
                            className="mt-1 min-h-9 w-28 rounded-lg border-2 border-black bg-panel px-2 text-xs font-bold text-white outline-none focus:border-emerald-200"
                            disabled={saving}
                            max={1_000_000}
                            min={0}
                            onChange={(event) => setGroupCoins(event.target.value)}
                            type="number"
                            value={groupCoins}
                          />
                        </label>
                        <button
                          className="min-h-9 rounded-lg border-2 border-black bg-amber-200 px-3 text-[10px] font-black uppercase text-ink shadow-[0_2px_0_#000] hover:bg-amber-100 disabled:opacity-40"
                          disabled={selectedDays.size === 0 || saving}
                          onClick={applyRewardsToGroup}
                          type="button"
                        >
                          Aplicar premios a {selectedDays.size} día(s)
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <button
                          className="min-h-10 rounded-lg border-2 border-black bg-[#0b0d13] px-3 text-[10px] font-black uppercase text-rose-200 hover:bg-rose-300 hover:text-ink disabled:opacity-40"
                          disabled={selectedDays.size === 0 || saving}
                          onClick={clearBackgroundsForGroup}
                          type="button"
                        >
                          Quitar fondo ({selectedDays.size})
                        </button>
                        {paletteUrls.length > 1 && (
                          <button
                            className="min-h-10 rounded-lg border-2 border-black bg-violet-300 px-3 text-[10px] font-black uppercase text-ink shadow-[0_2px_0_#000] hover:bg-violet-200 disabled:opacity-40"
                            disabled={selectedDays.size === 0 || saving}
                            onClick={distributeGalleryToGroup}
                            type="button"
                          >
                            Repartir galería ({paletteUrls.length}) en {selectedDays.size} días
                          </button>
                        )}
                        <button
                          className="min-h-10 rounded-lg border-2 border-black bg-emerald-200 px-4 text-[10px] font-black uppercase text-ink shadow-[0_2px_0_#000] hover:bg-emerald-100 disabled:opacity-40"
                          disabled={selectedDays.size === 0 || !selectedPaletteUrl || saving}
                          onClick={applySelectedImageToGroup}
                          type="button"
                        >
                          Aplicar foto a {selectedDays.size} día(s)
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* 31 individual day cards */}
              <div className="border-2 border-black bg-[#0b0d13]">
                <button
                  aria-expanded={openDaysGrid}
                  className="flex w-full items-center justify-between gap-3 p-4 text-left hover:bg-[#141826]"
                  onClick={() => setOpenDaysGrid((current) => !current)}
                  type="button"
                >
                  <div>
                    <h3 className="font-display text-lg font-black uppercase text-white">
                      Edición individual de los 31 días
                    </h3>
                    <p className="text-[11px] text-muted">
                      Ajusta tickets, monedas o fondo día por día.
                    </p>
                  </div>
                  <ChevronDown className={`h-4 w-4 text-white transition-transform ${openDaysGrid ? 'rotate-180' : ''}`} />
                </button>

                {openDaysGrid && (
                  <div className="grid min-w-0 gap-3 border-t-2 border-black p-4 md:grid-cols-2 2xl:grid-cols-3">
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
                            {day.has_claims && (
                              <span className="rounded-full border-2 border-black bg-amber-200 px-2 py-1 text-[8px] font-black uppercase text-ink">
                                Con reclamos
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
                                  disabled={saving}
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
                                  disabled={saving}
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
              </div>
            </div>
          )}
        </>
      )}
    </CollapsibleAdminSection>
  )
}
