import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Coins, LoaderCircle, Pencil, Plus, Save, Trash2, X } from 'lucide-react'
import { useToast } from '../../components/toast/useToast'
import { apiRequest } from '../../lib/api'
import { MedalBadge } from '../../components/MedalBadge'

type FranchiseMedal = {
  id: string
  series_name: string
  center_image_url: string | null
  primary_color: string
  accent_color: string
  frame_style: 'classic' | 'ornate' | 'modern' | 'imperial' | 'epic' | 'neon'
  unlockable_title_id: string | null
  milestones: Array<{
    id: string
    franchise_id: string
    milestone_pct: number
    reward_tickets: number
    reward_coins: number
    title_item_id: string | null
  }>
}

type ProfileItem = {
  id: string
  item_type: string
  slug: string
  name: string
  description: string
  display_text: string | null
  image_url: string | null
  color: string
  is_active: boolean
}

type MedalForm = {
  series_name: string
  center_image_url: string
  primary_color: string
  accent_color: string
  frame_style: 'classic' | 'ornate' | 'modern' | 'imperial' | 'epic' | 'neon'
  unlockable_title_id: string | null
}

type MilestoneForm = {
  milestone_pct: number
  reward_tickets: string
  reward_coins: string
  title_item_id: string | null
}

function emptyMedalForm(): MedalForm {
  return {
    series_name: '',
    center_image_url: '',
    primary_color: '#7c3aed',
    accent_color: '#fbbf24',
    frame_style: 'classic',
    unlockable_title_id: null,
  }
}

function emptyMilestoneForm(): MilestoneForm {
  return {
    milestone_pct: 25,
    reward_tickets: '0',
    reward_coins: '0',
    title_item_id: null,
  }
}

const frameStyleOptions: Array<{ value: 'classic' | 'ornate' | 'modern' | 'imperial' | 'epic' | 'neon'; label: string }> = [
  { value: 'classic', label: 'Clásico' },
  { value: 'ornate', label: 'Ornado' },
  { value: 'modern', label: 'Moderno' },
  { value: 'imperial', label: 'Imperial' },
  { value: 'epic', label: 'Épico' },
  { value: 'neon', label: 'Neón' },
]

const colorSwatches: string[] = [
  '#7c3aed',
  '#fbbf24',
  '#10b981',
  '#ef4444',
  '#3b82f6',
  '#ec4899',
  '#8b5cf6',
  '#f59e0b',
]

function isValidHex(value: string): boolean {
  return /^#[0-9A-Fa-f]{6}$/.test(value)
}

export function AdminMedalsPanel({
  token,
  _onToggle,
  open,
}: {
  token: string
  _onToggle: () => void
  open: boolean
}) {
  const showToast = useToast()
  const [medals, setMedals] = useState<FranchiseMedal[]>([])
  const [profileItems, setProfileItems] = useState<ProfileItem[]>([])
  const [franchises, setFranchises] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const titleItems = profileItems.filter((item) => item.item_type === 'title')
  const existingSeries = Array.from(new Set([...franchises, ...medals.map((m) => m.series_name)])).sort((a, b) => a.localeCompare(b, 'es'))

  // Create/edit medal modal
  const [medalModalOpen, setMedalModalOpen] = useState(false)
  const [editingMedalId, setEditingMedalId] = useState<string | null>(null)
  const [medalForm, setMedalForm] = useState<MedalForm>(emptyMedalForm())
  const [savingMedal, setSavingMedal] = useState(false)

  // Milestones modal
  const [milestonesModalOpen, setMilestonesModalOpen] = useState(false)
  const [editingMilestonesFor, setEditingMilestonesFor] = useState<string | null>(null)
  const [milestones, setMilestones] = useState<MilestoneForm[]>([emptyMilestoneForm()])
  const [savingMilestones, setSavingMilestones] = useState(false)

  const loadData = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [medalsResult, itemsResult, franchisesResult] = await Promise.all([
        apiRequest<{ medals: FranchiseMedal[] }>('/api/admin/medals', token),
        apiRequest<{ items: ProfileItem[] }>('/api/admin/items', token),
        apiRequest<{ franchises: string[] }>('/api/admin/franchises', token),
      ])
      setMedals(medalsResult.medals)
      setProfileItems(itemsResult.items)
      setFranchises(franchisesResult.franchises)
    } catch (loadError) {
      console.error('Unable to load data.', loadError)
      setError(loadError instanceof Error ? loadError.message : 'No se pudieron cargar los datos.')
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    if (open) void loadData()
  }, [open, loadData])

  const saveMedal = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSavingMedal(true)
    try {
      if (editingMedalId) {
        await apiRequest<{ medal: FranchiseMedal }>(`/api/admin/medals/${editingMedalId}`, token, {
          method: 'PATCH',
          body: JSON.stringify(medalForm),
        })
        showToast('Medalla actualizada.')
      } else {
        await apiRequest<{ medal: FranchiseMedal }>('/api/admin/medals', token, {
          method: 'POST',
          body: JSON.stringify(medalForm),
        })
        showToast('Medalla creada.')
      }
      setMedalModalOpen(false)
      setEditingMedalId(null)
      setMedalForm(emptyMedalForm())
      void loadData()
    } catch (saveError) {
      console.error('Unable to save franchise medal.', saveError)
      showToast(saveError instanceof Error ? saveError.message : 'No se pudo guardar la medalla.')
    } finally {
      setSavingMedal(false)
    }
  }

  const deleteMedal = async (id: string) => {
    if (!window.confirm('¿Eliminar esta medalla y sus hitos?')) return
    try {
      await apiRequest(`/api/admin/medals/${id}`, token, { method: 'DELETE' })
      showToast('Medalla eliminada.')
      void loadData()
    } catch (deleteError) {
      console.error('Unable to delete franchise medal.', deleteError)
      showToast(deleteError instanceof Error ? deleteError.message : 'No se pudo eliminar la medalla.')
    }
  }

  const openEditMedal = (medal: FranchiseMedal) => {
    setEditingMedalId(medal.id)
    setMedalForm({
      series_name: medal.series_name,
      center_image_url: medal.center_image_url ?? '',
      primary_color: medal.primary_color,
      accent_color: medal.accent_color,
      frame_style: medal.frame_style,
      unlockable_title_id: medal.unlockable_title_id,
    })
    setMedalModalOpen(true)
  }

  const openMilestones = (medal: FranchiseMedal) => {
    setEditingMilestonesFor(medal.id)
    setMilestones(
      medal.milestones.map((m) => ({
        milestone_pct: m.milestone_pct,
        reward_tickets: String(m.reward_tickets),
        reward_coins: String(m.reward_coins),
        title_item_id: m.title_item_id,
      })),
    )
    setMilestonesModalOpen(true)
  }

  const saveMilestones = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSavingMilestones(true)
    try {
      await apiRequest(`/api/admin/medals/${editingMilestonesFor}/milestones`, token, {
        method: 'PATCH',
        body: JSON.stringify(milestones),
      })
      showToast('Hitos actualizados.')
      setMilestonesModalOpen(false)
      setEditingMilestonesFor(null)
      setMilestones([emptyMilestoneForm()])
      void loadData()
    } catch (saveError) {
      console.error('Unable to save milestones.', saveError)
      showToast(saveError instanceof Error ? saveError.message : 'No se pudieron guardar los hitos.')
    } finally {
      setSavingMilestones(false)
    }
  }

  const addMilestoneRow = () => {
    setMilestones((current) => [...current, emptyMilestoneForm()])
  }

  const removeMilestoneRow = (index: number) => {
    setMilestones((current) => current.filter((_, i) => i !== index))
  }

  const selectColor = (field: 'primary_color' | 'accent_color', value: string) => {
    setMedalForm((current) => ({ ...current, [field]: value }))
  }

  if (!open) return null

  return (
    <section id="admin-medals" className="mb-8">
      <div className="mb-5 flex items-center justify-between gap-3">
        <div className="flex-1 min-w-0">
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-violet-200">
            Medallas de franquicia
          </p>
          <h2 className="mt-1 font-display text-2xl font-black uppercase sm:text-3xl" id="admin-medals">
            Medallas y hitos
          </h2>
          <p className="mt-1 text-xs text-muted">
            Configura medallas por franquicia con hitos reclamables al 25 %, 50 % y 100 %.
          </p>
        </div>
        <button
          className="inline-flex min-h-10 items-center gap-2 rounded-xl border-2 border-black bg-violet-300 px-4 text-xs font-black uppercase text-ink shadow-[0_3px_0_#000] hover:bg-violet-200"
          onClick={() => {
            setEditingMedalId(null)
            setMedalForm(emptyMedalForm())
            setMedalModalOpen(true)
          }}
          type="button"
        >
          <Plus aria-hidden="true" className="h-4 w-4" />
          Nueva medalla
        </button>
      </div>

      {error && (
        <p className="mb-4 break-words border-2 border-rose-950 bg-rose-950/40 px-4 py-3 text-sm text-rose-100">
          {error}
        </p>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-xs font-black uppercase tracking-wider text-muted">
          <LoaderCircle aria-hidden="true" className="h-5 w-5 animate-spin text-violet-200" />
          Cargando medallas...
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {medals.length === 0 ? (
            <p className="col-span-full rounded-xl border border-dashed border-black bg-[#0b0d13] p-6 text-center text-xs text-muted">
              No hay medallas configuradas. Crea la primera medalla de franquicia.
            </p>
          ) : (
            medals.map((medal) => (
              <article
                className="flex flex-col overflow-hidden rounded-2xl border-2 border-black bg-[#0e1119] shadow-[0_4px_0_#000]"
                key={medal.id}
              >
                <div className="p-3">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <h3 className="truncate font-bold text-white">{medal.series_name}</h3>
                    <button
                      className="shrink-0 grid h-7 w-7 place-items-center rounded-lg border-2 border-black bg-panel text-muted hover:text-white"
                      onClick={() => void openMilestones(medal)}
                      title="Configurar hitos"
                      type="button"
                    >
                      <Coins aria-hidden="true" className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <MedalBadge
                    seriesName={medal.series_name}
                    centerImageUrl={medal.center_image_url}
                    primaryColor={medal.primary_color}
                    accentColor={medal.accent_color}
                    frameStyle={medal.frame_style}
                    size="md"
                    earned={true}
                  />
                  <div className="mt-3 grid gap-1 text-[9px]">
                    <div className="flex items-center justify-between">
                      <span className="text-muted">Marco:</span>
                      <span className="font-bold text-white">
                        {medal.frame_style === 'classic' ? 'Clásico' : medal.frame_style === 'ornate' ? 'Ornado' : medal.frame_style === 'modern' ? 'Moderno' : medal.frame_style === 'imperial' ? 'Imperial' : medal.frame_style === 'epic' ? 'Épico' : 'Neón'}
                      </span>
                    </div>
                    {medal.unlockable_title_id && (
                      <div className="flex items-center justify-between">
                        <span className="text-muted">Título desbloqueable:</span>
                        <span className="font-bold text-violet-200">Configurado</span>
                      </div>
                    )}
                  </div>
                </div>
                <div className="border-t-2 border-black bg-[#0b0d13] px-3 py-2 flex flex-wrap gap-1 text-[9px]">
                  {medal.milestones.map((m) => (
                    <span
                      key={m.milestone_pct}
                      className="inline-flex items-center gap-1 rounded-lg border-2 border-black bg-[#171c2b] px-2 py-1"
                    >
                      <span className="font-bold text-amber-200">{m.milestone_pct}%</span>
                      <span className="text-muted">
                        {m.reward_tickets > 0 ? `+${m.reward_tickets} tickets` : ''}
                        {m.reward_coins > 0 ? `+${m.reward_coins} monedas` : ''}
                      </span>
                    </span>
                  ))}
                </div>
                <footer className="border-t-2 border-black px-3 py-2 flex justify-end gap-2">
                  <button
                    className="min-h-8 shrink-0 border-2 border-black bg-[#0b0d13] px-2 text-[9px] font-black uppercase text-muted hover:text-white"
                    onClick={() => void openEditMedal(medal)}
                    type="button"
                  >
                    <Pencil />
                    Editar
                  </button>
                  <button
                    className="min-h-8 shrink-0 border-2 border-black bg-[#0b0d13] px-2 text-[9px] font-black uppercase text-rose-200 hover:bg-rose-300 hover:text-ink"
                    onClick={() => void deleteMedal(medal.id)}
                    type="button"
                  >
                    <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                  </button>
                </footer>
              </article>
            ))
          )}
        </div>
      )}

      {medalModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/80 p-3 sm:p-6"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !savingMedal) {
              setMedalModalOpen(false)
            }
          }}
        >
          <section
            aria-labelledby="medal-modal-title"
            aria-modal="true"
            className="my-auto max-h-[calc(100dvh-1.5rem)] w-full max-w-lg overflow-y-auto rounded-2xl border-2 border-black bg-panel p-5 shadow-[0_8px_0_#000] sm:p-6"
            role="dialog"
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-2xl font-black uppercase text-white" id="medal-modal-title">
                  {editingMedalId ? 'Editar medalla' : 'Nueva medalla de franquicia'}
                </h2>
                <p className="mt-1 text-xs text-muted">
                  Configura el diseño visual y el título desbloqueable de la medalla.
                </p>
              </div>
              <button
                aria-label="Cerrar modal"
                className="grid h-9 w-9 place-items-center rounded-xl border-2 border-black text-muted hover:text-white"
                disabled={savingMedal}
                onClick={() => setMedalModalOpen(false)}
                type="button"
              >
                <X aria-hidden="true" className="h-4 w-4" />
              </button>
            </div>

            <div className="grid gap-4">
              {/* Vista previa en tiempo real */}
              <div className="col-span-2 rounded-xl border-2 border-black bg-[#0b0d13] p-4 flex flex-col items-center gap-3">
                <p className="text-[10px] font-black uppercase tracking-wider text-muted">
                  Vista previa en tiempo real
                </p>
                <MedalBadge
                  seriesName={medalForm.series_name || 'Serie'}
                  centerImageUrl={medalForm.center_image_url || null}
                  primaryColor={medalForm.primary_color}
                  accentColor={medalForm.accent_color}
                  frameStyle={medalForm.frame_style}
                  size="lg"
                  earned={true}
                />
                {!medalForm.center_image_url && (
                  <p className="text-[10px] text-muted">
                    Añade una URL de imagen central para verla en el medallón.
                  </p>
                )}
              </div>

              <form className="grid gap-4" onSubmit={(event) => void saveMedal(event)}>
                <label className="text-[10px] font-black uppercase tracking-wider text-muted">
                  Franquicia / serie
                  <div className="mt-1.5 flex gap-2">
                    <select
                      className="min-h-10 flex-1 rounded-xl border-2 border-black bg-[#0b0d13] px-3 text-xs font-bold text-white outline-none focus:border-violet-300"
                      onChange={(event) =>
                        setMedalForm((current) => ({ ...current, series_name: event.target.value }))}
                      value={medalForm.series_name}
                    >
                      <option value="">Escribir o seleccionar franquicia</option>
                      {existingSeries.map((series) => (
                        <option key={series} value={series}>
                          {series}
                        </option>
                      ))}
                    </select>
                    <input
                      className="min-h-10 w-[200px] rounded-xl border-2 border-black bg-[#0b0d13] px-3 text-xs font-bold text-white outline-none focus:border-violet-300"
                      list="medal-series-datalist"
                      maxLength={120}
                      onChange={(event) => setMedalForm((current) => ({ ...current, series_name: event.target.value }))}
                      placeholder="Nueva franquicia..."
                      value={medalForm.series_name}
                    />
                    <datalist id="medal-series-datalist">
                      {existingSeries.map((series) => (
                        <option key={series} value={series} />
                      ))}
                    </datalist>
                  </div>
                  <p className="mt-1 text-[9px] text-muted">
                    Selecciona una franquicia existente o escribe una nueva. Debe coincidir con el álbum de colección.
                  </p>
                </label>

                <label className="text-[10px] font-black uppercase tracking-wider text-muted">
                  Imagen central (URL)
                  <input
                    className="mt-1.5 min-h-10 w-full rounded-xl border-2 border-black bg-[#0b0d13] px-3 text-xs font-medium text-white outline-none focus:border-violet-300"
                    onChange={(event) => setMedalForm((current) => ({ ...current, center_image_url: event.target.value }))}
                    placeholder="https://ejemplo.com/imagen-centro.png"
                    value={medalForm.center_image_url}
                  />
                  <p className="mt-1 text-[9px] text-muted">
                    Imagen que se muestra en el centro del medallón (personaje o portada).
                  </p>
                </label>

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="text-[10px] font-black uppercase tracking-wider text-muted">
                    Color principal
                    <div className="mt-1.5 flex gap-2 items-end">
                      <input
                        className="flex-1 h-10 rounded-xl border-2 border-black bg-[#0b0d13] px-3 text-xs font-bold text-white outline-none focus:border-violet-300"
                        maxLength={7}
                        onChange={(event) => {
                          const value = event.target.value
                          setMedalForm((current) => ({ ...current, primary_color: value }))
                        }}
                        placeholder="#RRGGBB"
                        value={medalForm.primary_color}
                      />
                      <input
                        aria-label="Selector de color principal"
                        className="h-10 w-12 rounded-xl border-2 border-black cursor-pointer"
                        onChange={(event) => selectColor('primary_color', event.target.value)}
                        type="color"
                        value={medalForm.primary_color}
                      />
                    </div>
                    <div className="flex flex-wrap gap-1 mt-2">
                      {colorSwatches.map((color) => (
                        <button
                          key={color}
                          className={`h-7 w-7 rounded-full border-2 border-black ${
                            medalForm.primary_color === color ? 'ring-2 ring-white' : ''
                          }`}
                          onClick={() => selectColor('primary_color', color)}
                          style={{ backgroundColor: color }}
                          title={color}
                          type="button"
                        />
                      ))}
                    </div>
                  </label>
                  <label className="text-[10px] font-black uppercase tracking-wider text-muted">
                    Color de acento (listón)
                    <div className="mt-1.5 flex gap-2 items-end">
                      <input
                        className="flex-1 h-10 rounded-xl border-2 border-black bg-[#0b0d13] px-3 text-xs font-bold text-white outline-none focus:border-violet-300"
                        maxLength={7}
                        onChange={(event) => {
                          const value = event.target.value
                          setMedalForm((current) => ({ ...current, accent_color: value }))
                        }}
                        placeholder="#RRGGBB"
                        value={medalForm.accent_color}
                      />
                      <input
                        aria-label="Selector de color de acento"
                        className="h-10 w-12 rounded-xl border-2 border-black cursor-pointer"
                        onChange={(event) => selectColor('accent_color', event.target.value)}
                        type="color"
                        value={medalForm.accent_color}
                      />
                    </div>
                    <div className="flex flex-wrap gap-1 mt-2">
                      {colorSwatches.map((color) => (
                        <button
                          key={color}
                          className={`h-7 w-7 rounded-full border-2 border-black ${
                            medalForm.accent_color === color ? 'ring-2 ring-white' : ''
                          }`}
                          onClick={() => selectColor('accent_color', color)}
                          style={{ backgroundColor: color }}
                          title={color}
                          type="button"
                        />
                      ))}
                    </div>
                  </label>
                </div>

                <label className="text-[10px] font-black uppercase tracking-wider text-muted">
                  Estilo de marco
                  <select
                    className="mt-1.5 min-h-10 w-full rounded-xl border-2 border-black bg-[#0b0d13] px-3 text-xs font-bold text-white outline-none focus:border-violet-300"
                    onChange={(event) =>
                      setMedalForm((current) => ({
                        ...current,
                        frame_style: event.target.value as 'classic' | 'ornate' | 'modern' | 'imperial' | 'epic' | 'neon',
                      }))
                    }
                    value={medalForm.frame_style}
                  >
                    {frameStyleOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="text-[10px] font-black uppercase tracking-wider text-muted">
                  Título desbloqueable
                  <div className="mt-1.5 flex gap-2">
                    <select
                      className="min-h-10 flex-1 rounded-xl border-2 border-black bg-[#0b0d13] px-3 text-xs font-medium text-white outline-none focus:border-violet-300"
                      onChange={(event) =>
                        setMedalForm((current) => ({
                          ...current,
                          unlockable_title_id: event.target.value || null,
                        }))
                      }
                      value={medalForm.unlockable_title_id ?? ''}
                    >
                      <option value="">Ninguno (opcional)</option>
                      {titleItems.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                    <input
                      className="min-h-10 w-[200px] rounded-xl border-2 border-black bg-[#0b0d13] px-3 text-xs font-medium text-white outline-none focus:border-violet-300"
                      list="medal-title-datalist"
                      onChange={(event) =>
                        setMedalForm((current) => ({
                          ...current,
                          unlockable_title_id: event.target.value || null,
                        }))
                      }
                      placeholder="UUID del título (opcional)"
                      value={medalForm.unlockable_title_id ?? ''}
                    />
                    <datalist id="medal-title-datalist">
                      {titleItems.map((item) => (
                        <option key={item.id} value={item.id} />
                      ))}
                    </datalist>
                  </div>
                  <p className="mt-1 text-[9px] text-muted">
                    UUID de un ítem tipo &ldquo;title&rdquo; que se otorga al completar la franquicia al 100 %.
                  </p>
                </label>

                <div className="flex flex-wrap justify-end gap-2">
                  <button
                    className="min-h-10 rounded-xl border-2 border-black bg-[#0b0d13] px-4 text-xs font-black uppercase text-muted hover:text-white"
                    disabled={savingMedal}
                    onClick={() => setMedalModalOpen(false)}
                    type="button"
                  >
                    Cancelar
                  </button>
                  <button
                    className="inline-flex min-h-10 items-center gap-2 rounded-xl border-2 border-black bg-violet-300 px-5 text-xs font-black uppercase text-ink shadow-[0_3px_0_#000] disabled:opacity-50"
                    disabled={savingMedal || !medalForm.series_name.trim()}
                    type="submit"
                  >
                    {savingMedal && <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />}
                    {savingMedal ? 'Guardando...' : editingMedalId ? 'Guardar medalla' : 'Crear medalla'}
                  </button>
                </div>
              </form>
            </div>
          </section>
        </div>
      )}

      {milestonesModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/80 p-3 sm:p-6"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !savingMilestones) {
              setMilestonesModalOpen(false)
            }
          }}
        >
          <section
            aria-labelledby="milestones-modal-title"
            aria-modal="true"
            className="my-auto max-h-[calc(100dvh-1.5rem)] w-full max-w-lg overflow-y-auto rounded-2xl border-2 border-black bg-panel p-5 shadow-[0_8px_0_#000] sm:p-6"
            role="dialog"
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-2xl font-black uppercase text-white" id="milestones-modal-title">
                  Configurar hitos
                </h2>
                <p className="mt-1 text-xs text-muted">
                  Define recompensas escaladas para el 25 %, 50 % y 100 % de completado.
                </p>
              </div>
              <button
                aria-label="Cerrar modal"
                className="grid h-9 w-9 place-items-center rounded-xl border-2 border-black text-muted hover:text-white"
                disabled={savingMilestones}
                onClick={() => setMilestonesModalOpen(false)}
                type="button"
              >
                <X aria-hidden="true" className="h-4 w-4" />
              </button>
            </div>

            <form className="grid gap-4" onSubmit={(event) => void saveMilestones(event)}>
              <div className="rounded-xl border-2 border-black bg-[#0b0d13] p-3">
                <p className="mb-3 text-[10px] font-black uppercase text-violet-200">
                  Hitos por franquicia
                </p>
                <div className="grid gap-2">
                  {milestones.map((m, index) => (
                    <div
                      className="grid gap-2 sm:grid-cols-4 items-end"
                      key={`milestone-${index}`}
                    >
                      <div className="flex flex-col gap-1">
                        <span className="text-[9px] font-black uppercase text-muted">
                          {m.milestone_pct}%
                        </span>
                        <select
                          className="min-h-9 rounded-xl border-2 border-black bg-[#0b0d13] px-2.5 text-xs font-bold text-white outline-none focus:border-violet-300"
                          onChange={(event) =>
                            setMilestones((current) => {
                              const next = [...current]
                              next[index] = { ...next[index], milestone_pct: Number(event.target.value) }
                              return next
                            })}
                          value={String(m.milestone_pct)}
                        >
                          <option value="25">25 %</option>
                          <option value="50">50 %</option>
                          <option value="100">100 %</option>
                        </select>
                      </div>
                      <div className="flex flex-col gap-1">
                        <span className="text-[9px] font-black uppercase text-muted">Tickets</span>
                        <input
                          className="min-h-9 rounded-xl border-2 border-black bg-[#0b0d13] px-2.5 text-xs font-bold text-white outline-none focus:border-violet-300"
                          onChange={(event) =>
                            setMilestones((current) => {
                              const next = [...current]
                              next[index] = { ...next[index], reward_tickets: event.target.value }
                              return next
                            })}
                          value={m.reward_tickets}
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <span className="text-[9px] font-black uppercase text-muted">Monedas</span>
                        <input
                          className="min-h-9 rounded-xl border-2 border-black bg-[#0b0d13] px-2.5 text-xs font-bold text-white outline-none focus:border-violet-300"
                          onChange={(event) =>
                            setMilestones((current) => {
                              const next = [...current]
                              next[index] = { ...next[index], reward_coins: event.target.value }
                              return next
                            })}
                          value={m.reward_coins}
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <span className="text-[9px] font-black uppercase text-muted">Título (UUID)</span>
                        <input
                          className="min-h-9 rounded-xl border-2 border-black bg-[#0b0d13] px-2.5 text-xs font-medium text-white outline-none focus:border-violet-300"
                          onChange={(event) =>
                            setMilestones((current) => {
                              const next = [...current]
                              next[index] = { ...next[index], title_item_id: event.target.value || null }
                              return next
                            })}
                          value={m.title_item_id ?? ''}
                        />
                      </div>
                      <button
                        className="shrink-0 grid h-9 w-9 place-items-center rounded-lg border-2 border-black bg-[#0b0d13] text-[9px] font-black uppercase text-rose-200 hover:bg-rose-300 hover:text-ink"
                        onClick={() => void removeMilestoneRow(index)}
                        type="button"
                      >
                        <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                  <button
                    className="min-h-9 inline-flex items-center gap-1.5 rounded-xl border-2 border-black bg-[#0b0d13] px-3 text-[9px] font-black uppercase text-emerald-200 hover:bg-emerald-200 hover:text-ink"
                    onClick={(event) => {
                      event.preventDefault()
                      void addMilestoneRow()
                    }}
                    type="button"
                  >
                    <Plus aria-hidden="true" className="h-3 w-3" />
                    Añadir hito
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap justify-end gap-2">
                <button
                  className="min-h-10 rounded-xl border-2 border-black bg-[#0b0d13] px-4 text-xs font-black uppercase text-muted hover:text-white"
                  disabled={savingMilestones}
                  onClick={() => setMilestonesModalOpen(false)}
                  type="button"
                >
                  Cancelar
                </button>
                <button
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl border-2 border-black bg-violet-300 px-5 text-xs font-black uppercase text-ink shadow-[0_3px_0_#000] disabled:opacity-50"
                  disabled={savingMilestones}
                  type="submit"
                >
                  {savingMilestones ? <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" /> : <Save aria-hidden="true" className="h-4 w-4" />}
                  {savingMilestones ? 'Guardando...' : 'Guardar hitos'}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </section>
  )
}
