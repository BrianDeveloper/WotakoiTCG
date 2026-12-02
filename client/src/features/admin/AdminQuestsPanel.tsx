import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Coins, ListChecks, LoaderCircle, Plus, Save, Ticket, Trash2 } from 'lucide-react'
import { useToast } from '../../components/toast/useToast'
import { apiRequest } from '../../lib/api'
import { CollapsibleAdminSection } from './CollapsibleAdminSection'

type QuestEventType = 'daily_gift' | 'ticket_drop' | 'banner_pull' | 'minigame'

type DailyQuestRecord = {
  id: string
  quest_code: string
  title: string
  description: string
  event_type: QuestEventType
  target: number
  reward_tickets: number
  reward_coins: number
  is_active: boolean
  created_at: string
}

type QuestForm = {
  quest_code: string
  title: string
  description: string
  event_type: QuestEventType
  target: string
  reward_tickets: string
  reward_coins: string
  is_active: boolean
}

const eventTypeLabels: Record<QuestEventType, string> = {
  daily_gift: 'Regalo diario',
  ticket_drop: 'Bloque de tickets',
  banner_pull: 'Tirada en banner',
  minigame: 'Completar minijuego',
}

function emptyQuestForm(): QuestForm {
  return {
    quest_code: '',
    title: '',
    description: '',
    event_type: 'minigame',
    target: '1',
    reward_tickets: '1',
    reward_coins: '20',
    is_active: true,
  }
}

function toQuestCode(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 60)
}

export function AdminQuestsPanel({
  token,
  open,
  onToggle,
}: {
  token: string
  open: boolean
  onToggle: () => void
}) {
  const showToast = useToast()
  const [quests, setQuests] = useState<DailyQuestRecord[]>([])
  const [drafts, setDrafts] = useState<Record<string, QuestForm>>({})
  const [newQuest, setNewQuest] = useState<QuestForm>(emptyQuestForm)
  const [loading, setLoading] = useState(true)
  const [savingId, setSavingId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState('')

  const loadQuests = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const result = await apiRequest<{ quests: DailyQuestRecord[] }>('/api/admin/quests', token)
      setQuests(result.quests)
      const nextDrafts: Record<string, QuestForm> = {}
      for (const quest of result.quests) {
        nextDrafts[quest.id] = {
          quest_code: quest.quest_code,
          title: quest.title,
          description: quest.description,
          event_type: quest.event_type,
          target: String(quest.target),
          reward_tickets: String(quest.reward_tickets),
          reward_coins: String(quest.reward_coins),
          is_active: quest.is_active,
        }
      }
      setDrafts(nextDrafts)
    } catch (loadError) {
      console.error('Unable to load daily quests.', loadError)
      setError(loadError instanceof Error ? loadError.message : 'No se pudieron cargar las misiones.')
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    void Promise.resolve().then(loadQuests)
  }, [loadQuests])

  const updateDraft = (id: string, patch: Partial<QuestForm>) => {
    setDrafts((current) => ({
      ...current,
      [id]: { ...current[id], ...patch },
    }))
  }

  const saveQuest = async (id: string) => {
    const draft = drafts[id]
    if (!draft) return
    const target = Number(draft.target)
    const reward_tickets = Number(draft.reward_tickets)
    const reward_coins = Number(draft.reward_coins)
    if (
      !draft.title.trim()
      || !Number.isInteger(target) || target < 1 || target > 100
      || !Number.isInteger(reward_tickets) || reward_tickets < 0 || reward_tickets > 100
      || !Number.isInteger(reward_coins) || reward_coins < 0 || reward_coins > 100_000
      || (reward_tickets === 0 && reward_coins === 0)
    ) {
      showToast('Revisa título, objetivo y que otorgue al menos tickets o monedas.')
      return
    }
    setSavingId(id)
    try {
      const res = await apiRequest<{ quest: DailyQuestRecord }>(`/api/admin/quests/${id}`, token, {
        method: 'PATCH',
        body: JSON.stringify({
          title: draft.title.trim(),
          description: draft.description.trim(),
          event_type: draft.event_type,
          target,
          reward_tickets,
          reward_coins,
          is_active: draft.is_active,
        }),
      })
      setQuests((current) => current.map((item) => (item.id === id ? res.quest : item)))
      showToast('Misión diaria actualizada.')
    } catch (saveError) {
      console.error('Unable to save daily quest.', saveError)
      showToast(saveError instanceof Error ? saveError.message : 'No se pudo guardar la misión.')
    } finally {
      setSavingId(null)
    }
  }

  const createQuest = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const target = Number(newQuest.target)
    const reward_tickets = Number(newQuest.reward_tickets)
    const reward_coins = Number(newQuest.reward_coins)
    if (
      !newQuest.quest_code.trim()
      || !newQuest.title.trim()
      || !Number.isInteger(target) || target < 1 || target > 100
      || !Number.isInteger(reward_tickets) || reward_tickets < 0 || reward_tickets > 100
      || !Number.isInteger(reward_coins) || reward_coins < 0 || reward_coins > 100_000
      || (reward_tickets === 0 && reward_coins === 0)
    ) {
      showToast('Completa código, título, objetivo y al menos una recompensa.')
      return
    }
    setCreating(true)
    try {
      const res = await apiRequest<{ quest: DailyQuestRecord }>('/api/admin/quests', token, {
        method: 'POST',
        body: JSON.stringify({
          quest_code: newQuest.quest_code.trim(),
          title: newQuest.title.trim(),
          description: newQuest.description.trim(),
          event_type: newQuest.event_type,
          target,
          reward_tickets,
          reward_coins,
          is_active: newQuest.is_active,
        }),
      })
      setQuests((current) => [...current, res.quest])
      setDrafts((current) => ({
        ...current,
        [res.quest.id]: {
          quest_code: res.quest.quest_code,
          title: res.quest.title,
          description: res.quest.description,
          event_type: res.quest.event_type,
          target: String(res.quest.target),
          reward_tickets: String(res.quest.reward_tickets),
          reward_coins: String(res.quest.reward_coins),
          is_active: res.quest.is_active,
        },
      }))
      setNewQuest(emptyQuestForm())
      showToast('Misión diaria creada.')
    } catch (createError) {
      console.error('Unable to create daily quest.', createError)
      showToast(createError instanceof Error ? createError.message : 'No se pudo crear la misión.')
    } finally {
      setCreating(false)
    }
  }

  const deleteQuest = async (quest: DailyQuestRecord) => {
    if (!window.confirm(`¿Eliminar la misión "${quest.title}"?`)) return
    setSavingId(quest.id)
    try {
      await apiRequest<{ deleted: boolean }>(`/api/admin/quests/${quest.id}`, token, {
        method: 'DELETE',
      })
      setQuests((current) => current.filter((item) => item.id !== quest.id))
      showToast('Misión eliminada.')
    } catch (deleteError) {
      console.error('Unable to delete daily quest.', deleteError)
      showToast(deleteError instanceof Error ? deleteError.message : 'No se pudo eliminar la misión.')
    } finally {
      setSavingId(null)
    }
  }

  return (
    <CollapsibleAdminSection
      accentClass="text-amber-200"
      badge={`${quests.filter((q) => q.is_active).length} activas`}
      eyebrow="Administración de recompensas"
      icon={<ListChecks aria-hidden="true" className="h-5 w-5" />}
      id="admin-quests"
      onToggle={onToggle}
      open={open}
      subtitle="Edita objetivos, títulos y recompensas en tickets o monedas de las misiones diarias."
      title="Misiones diarias"
    >
      {error && (
        <p className="mb-4 border-2 border-rose-950 bg-rose-950/40 px-4 py-3 text-sm text-rose-100">
          {error}
        </p>
      )}

      {loading ? (
        <div className="flex items-center gap-2 py-6 text-sm text-muted">
          <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
          Cargando misiones diarias...
        </div>
      ) : (
        <div className="grid gap-6">
          <div className="grid gap-4 md:grid-cols-2">
            {quests.map((quest) => {
              const draft = drafts[quest.id]
              if (!draft) return null
              const busy = savingId === quest.id
              return (
                <article
                  className="grid gap-3 rounded-2xl border-2 border-black bg-[#0b0d13] p-4 shadow-[0_4px_0_#000]"
                  key={quest.id}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-lg border border-black bg-[#171c2b] px-2.5 py-1 text-[10px] font-black text-violet-200">
                      {quest.quest_code}
                    </span>
                    <div className="flex items-center gap-2">
                      <label className="flex cursor-pointer items-center gap-1.5 text-[10px] font-black uppercase text-white">
                        <input
                          checked={draft.is_active}
                          className="h-4 w-4 accent-emerald-200"
                          disabled={busy}
                          onChange={(event) => updateDraft(quest.id, { is_active: event.target.checked })}
                          type="checkbox"
                        />
                        Activa
                      </label>
                      <button
                        aria-label={`Eliminar ${quest.title}`}
                        className="grid h-8 w-8 place-items-center rounded-lg border border-black bg-panel text-rose-200 hover:bg-rose-300 hover:text-ink"
                        disabled={busy}
                        onClick={() => void deleteQuest(quest)}
                        type="button"
                      >
                        <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <label className="text-[9px] font-black uppercase tracking-wider text-muted">
                    Título
                    <input
                      className="mt-1 min-h-10 w-full rounded-lg border-2 border-black bg-panel px-2.5 text-xs font-bold text-white outline-none focus:border-violet-300"
                      disabled={busy}
                      maxLength={80}
                      onChange={(event) => updateDraft(quest.id, { title: event.target.value })}
                      value={draft.title}
                    />
                  </label>

                  <label className="text-[9px] font-black uppercase tracking-wider text-muted">
                    Descripción
                    <input
                      className="mt-1 min-h-10 w-full rounded-lg border-2 border-black bg-panel px-2.5 text-xs text-white outline-none focus:border-violet-300"
                      disabled={busy}
                      maxLength={300}
                      onChange={(event) => updateDraft(quest.id, { description: event.target.value })}
                      value={draft.description}
                    />
                  </label>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-[9px] font-black uppercase tracking-wider text-muted">
                      Evento
                      <select
                        className="mt-1 min-h-10 w-full rounded-lg border-2 border-black bg-panel px-2 text-xs font-bold text-white outline-none focus:border-violet-300"
                        disabled={busy}
                        onChange={(event) => updateDraft(quest.id, { event_type: event.target.value as QuestEventType })}
                        value={draft.event_type}
                      >
                        {Object.entries(eventTypeLabels).map(([value, label]) => (
                          <option key={value} value={value}>{label}</option>
                        ))}
                      </select>
                    </label>
                    <label className="text-[9px] font-black uppercase tracking-wider text-muted">
                      Objetivo (1–100)
                      <input
                        className="mt-1 min-h-10 w-full rounded-lg border-2 border-black bg-panel px-2.5 text-xs font-bold text-white outline-none focus:border-violet-300"
                        disabled={busy}
                        max={100}
                        min={1}
                        onChange={(event) => updateDraft(quest.id, { target: event.target.value })}
                        type="number"
                        value={draft.target}
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-[9px] font-black uppercase tracking-wider text-muted">
                      Tickets (0–100)
                      <span className="relative mt-1 block">
                        <Ticket aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-amber-100" />
                        <input
                          className="min-h-10 w-full rounded-lg border-2 border-black bg-panel pl-8 pr-2 text-xs font-bold text-white outline-none focus:border-violet-300"
                          disabled={busy}
                          max={100}
                          min={0}
                          onChange={(event) => updateDraft(quest.id, { reward_tickets: event.target.value })}
                          type="number"
                          value={draft.reward_tickets}
                        />
                      </span>
                    </label>
                    <label className="text-[9px] font-black uppercase tracking-wider text-muted">
                      Monedas (0–100k)
                      <span className="relative mt-1 block">
                        <Coins aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-yellow-200" />
                        <input
                          className="min-h-10 w-full rounded-lg border-2 border-black bg-panel pl-8 pr-2 text-xs font-bold text-white outline-none focus:border-violet-300"
                          disabled={busy}
                          max={100_000}
                          min={0}
                          onChange={(event) => updateDraft(quest.id, { reward_coins: event.target.value })}
                          type="number"
                          value={draft.reward_coins}
                        />
                      </span>
                    </label>
                  </div>

                  <button
                    className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border-2 border-black bg-amber-200 px-3 text-xs font-black uppercase text-ink shadow-[0_3px_0_#000] disabled:opacity-50"
                    disabled={busy}
                    onClick={() => void saveQuest(quest.id)}
                    type="button"
                  >
                    {busy ? <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" /> : <Save aria-hidden="true" className="h-4 w-4" />}
                    {busy ? 'Guardando...' : 'Guardar misión'}
                  </button>
                </article>
              )
            })}
          </div>

          {/* Create new quest */}
          <form
            className="grid gap-3 rounded-2xl border-2 border-black bg-[#0b0d13] p-4 shadow-[0_4px_0_#000]"
            onSubmit={(event) => void createQuest(event)}
          >
            <div className="flex items-center gap-2">
              <Plus aria-hidden="true" className="h-4 w-4 text-emerald-200" />
              <h3 className="font-display text-lg font-black uppercase text-white">Crear nueva misión diaria</h3>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <label className="text-[9px] font-black uppercase tracking-wider text-muted">
                Título
                <input
                  className="mt-1 min-h-10 w-full rounded-lg border-2 border-black bg-panel px-2.5 text-xs font-bold text-white outline-none focus:border-violet-300"
                  maxLength={80}
                  onChange={(event) =>
                    setNewQuest((current) => ({
                      ...current,
                      title: event.target.value,
                      quest_code: current.quest_code || toQuestCode(event.target.value),
                    }))
                  }
                  placeholder="Ej: Juega un minijuego"
                  required
                  value={newQuest.title}
                />
              </label>
              <label className="text-[9px] font-black uppercase tracking-wider text-muted">
                Código único
                <input
                  className="mt-1 min-h-10 w-full rounded-lg border-2 border-black bg-panel px-2.5 text-xs font-bold text-white outline-none focus:border-violet-300"
                  maxLength={60}
                  onChange={(event) => setNewQuest((current) => ({ ...current, quest_code: toQuestCode(event.target.value) }))}
                  pattern="[a-z0-9_]{2,60}"
                  placeholder="play_minigame"
                  required
                  value={newQuest.quest_code}
                />
              </label>
              <label className="text-[9px] font-black uppercase tracking-wider text-muted sm:col-span-2 lg:col-span-1">
                Descripción
                <input
                  className="mt-1 min-h-10 w-full rounded-lg border-2 border-black bg-panel px-2.5 text-xs text-white outline-none focus:border-violet-300"
                  maxLength={300}
                  onChange={(event) => setNewQuest((current) => ({ ...current, description: event.target.value }))}
                  placeholder="Completa una partida diaria de minijuegos."
                  value={newQuest.description}
                />
              </label>
              <label className="text-[9px] font-black uppercase tracking-wider text-muted">
                Evento disparador
                <select
                  className="mt-1 min-h-10 w-full rounded-lg border-2 border-black bg-panel px-2 text-xs font-bold text-white outline-none focus:border-violet-300"
                  onChange={(event) => setNewQuest((current) => ({ ...current, event_type: event.target.value as QuestEventType }))}
                  value={newQuest.event_type}
                >
                  {Object.entries(eventTypeLabels).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </label>
              <label className="text-[9px] font-black uppercase tracking-wider text-muted">
                Objetivo (veces)
                <input
                  className="mt-1 min-h-10 w-full rounded-lg border-2 border-black bg-panel px-2.5 text-xs font-bold text-white outline-none focus:border-violet-300"
                  max={100}
                  min={1}
                  onChange={(event) => setNewQuest((current) => ({ ...current, target: event.target.value }))}
                  required
                  type="number"
                  value={newQuest.target}
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="text-[9px] font-black uppercase tracking-wider text-muted">
                  Tickets
                  <input
                    className="mt-1 min-h-10 w-full rounded-lg border-2 border-black bg-panel px-2.5 text-xs font-bold text-white outline-none focus:border-violet-300"
                    max={100}
                    min={0}
                    onChange={(event) => setNewQuest((current) => ({ ...current, reward_tickets: event.target.value }))}
                    required
                    type="number"
                    value={newQuest.reward_tickets}
                  />
                </label>
                <label className="text-[9px] font-black uppercase tracking-wider text-muted">
                  Monedas
                  <input
                    className="mt-1 min-h-10 w-full rounded-lg border-2 border-black bg-panel px-2.5 text-xs font-bold text-white outline-none focus:border-violet-300"
                    max={100_000}
                    min={0}
                    onChange={(event) => setNewQuest((current) => ({ ...current, reward_coins: event.target.value }))}
                    required
                    type="number"
                    value={newQuest.reward_coins}
                  />
                </label>
              </div>
            </div>
            <div className="flex justify-end">
              <button
                className="inline-flex min-h-10 items-center gap-2 rounded-xl border-2 border-black bg-emerald-200 px-5 text-xs font-black uppercase text-ink shadow-[0_3px_0_#000] disabled:opacity-50"
                disabled={creating}
                type="submit"
              >
                {creating ? <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" /> : <Plus aria-hidden="true" className="h-4 w-4" />}
                {creating ? 'Creando...' : 'Crear misión'}
              </button>
            </div>
          </form>
        </div>
      )}
    </CollapsibleAdminSection>
  )
}
