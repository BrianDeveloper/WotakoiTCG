import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowLeft, Check, Gift, LoaderCircle, Medal, Minus, RefreshCw, Search, ShieldCheck, UserRound, Users, X } from 'lucide-react'
import type { CardRarity, TradingCardData } from '../../components/cards/TradingCard'
import { MedalBadge } from '../../components/MedalBadge'
import { useToast } from '../../components/toast/useToast'
import { apiRequest } from '../../lib/api'
import { CollapsibleAdminSection } from './CollapsibleAdminSection'

type AdminUserRow = {
  id: string
  handle: string
  display_name: string
  avatar_url: string | null
  created_at: string
  role: string
  cards_count: number
  tickets: number
  coins: number
}

type FranchiseMedal = {
  id: string
  series_name: string
  center_image_url: string | null
  primary_color: string
  accent_color: string
  frame_style: string
  unlockable_title_id: string | null
}

type UserMedal = {
  franchise_id: string
  medal_earned: boolean
  medal_earned_at: string | null
  franchise: FranchiseMedal
}

const rarityBadge: Record<CardRarity, { short: string; className: string }> = {
  common: { short: 'C', className: 'bg-slate-300 text-ink' },
  rare: { short: 'R', className: 'bg-sky-300 text-ink' },
  epic: { short: 'SR', className: 'bg-[#c4b5fd] text-ink' },
  legendary: { short: 'SSR', className: 'bg-amber-300 text-ink' },
  mythic: { short: 'UR', className: 'bg-rose-300 text-ink' },
}

export function AdminUsersPanel({
  cards,
  onToggle,
  open,
  token,
}: {
  cards: TradingCardData[]
  onToggle: () => void
  open: boolean
  token: string
}) {
  const showToast = useToast()
  const [users, setUsers] = useState<AdminUserRow[]>([])
  const [loading, setLoading] = useState(false)
  const [loadedOnce, setLoadedOnce] = useState(false)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')

  const [selectedUser, setSelectedUser] = useState<AdminUserRow | null>(null)
  const [cardQuery, setCardQuery] = useState('')
  const [cardRarity, setCardRarity] = useState<CardRarity | 'all'>('all')
  const [selectedCardIds, setSelectedCardIds] = useState<Set<string>>(new Set())
  const [quantity, setQuantity] = useState(1)
  const [granting, setGranting] = useState(false)

  // Medal management state
  const [selectedUserForMedals, setSelectedUserForMedals] = useState<AdminUserRow | null>(null)
  const [userMedals, setUserMedals] = useState<UserMedal[]>([])
  const [availableMedals, setAvailableMedals] = useState<FranchiseMedal[]>([])
  const [medalsLoading, setMedalsLoading] = useState(false)
  const [assigningMedal, setAssigningMedal] = useState(false)
  const [medalToAssign, setMedalToAssign] = useState<string | null>(null)

  const loadUsers = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const response = await apiRequest<{ users: AdminUserRow[] }>('/api/admin/users', token)
      setUsers(response.users)
      setLoadedOnce(true)
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'No se pudieron cargar los usuarios.')
    } finally {
      setLoading(false)
    }
  }, [token])

  const loadAvailableMedals = useCallback(async () => {
    try {
      const response = await apiRequest<{ medals: FranchiseMedal[] }>('/api/admin/medals', token)
      setAvailableMedals(response.medals)
    } catch (loadError) {
      console.error('Unable to load available medals.', loadError)
    }
  }, [token])

  const loadUserMedals = useCallback(async (userId: string) => {
    setMedalsLoading(true)
    try {
      const response = await apiRequest<{ medals: UserMedal[] }>(
        `/api/admin/users/${userId}/medals`,
        token,
      )
      setUserMedals(response.medals)
    } catch (loadError) {
      console.error('Unable to load user medals.', loadError)
      setUserMedals([])
    } finally {
      setMedalsLoading(false)
    }
  }, [token])

  useEffect(() => {
    if (open && !loadedOnce && !loading) {
      void Promise.resolve().then(loadUsers)
    }
  }, [loadUsers, loadedOnce, loading, open])

  useEffect(() => {
    if (selectedUserForMedals) {
      void loadUserMedals(selectedUserForMedals.id)
    }
  }, [selectedUserForMedals, loadUserMedals])

  useEffect(() => {
    void loadAvailableMedals()
  }, [loadAvailableMedals])

  const filteredUsers = useMemo(() => {
    const clean = query.trim().toLocaleLowerCase()
    if (!clean) return users
    return users.filter(
      (user) =>
        user.handle.toLocaleLowerCase().includes(clean) ||
        user.display_name.toLocaleLowerCase().includes(clean),
    )
  }, [query, users])

  const filteredCards = useMemo(() => {
    const clean = cardQuery.trim().toLocaleLowerCase()
    return cards
      .filter((card) => {
        if (cardRarity !== 'all' && card.rarity !== cardRarity) return false
        if (!clean) return true
        return (
          card.name.toLocaleLowerCase().includes(clean) ||
          card.series_name.toLocaleLowerCase().includes(clean)
        )
      })
      .slice(0, 60)
  }, [cardQuery, cardRarity, cards])

  const userMedalIds = useMemo(() => new Set(userMedals.map((m) => m.franchise_id)), [userMedals])

  const openGrantModal = (user: AdminUserRow) => {
    setSelectedUser(user)
    setCardQuery('')
    setCardRarity('all')
    setSelectedCardIds(new Set())
    setQuantity(1)
  }

  const openMedalModal = (user: AdminUserRow) => {
    setSelectedUserForMedals(user)
  }

  const toggleCardSelection = (cardId: string) => {
    setSelectedCardIds((current) => {
      const next = new Set(current)
      if (next.has(cardId)) next.delete(cardId)
      else if (next.size < 50) next.add(cardId)
      return next
    })
  }

  const grantCards = async () => {
    if (!selectedUser || selectedCardIds.size === 0) return
    setGranting(true)
    try {
      const result = await apiRequest<{ grantedCount: number }>(
        `/api/admin/users/${selectedUser.id}/cards`,
        token,
        {
          method: 'POST',
          body: JSON.stringify({
            card_ids: [...selectedCardIds],
            quantity,
          }),
        },
      )
      setUsers((current) =>
        current.map((user) =>
          user.id === selectedUser.id
            ? { ...user, cards_count: user.cards_count + result.grantedCount }
            : user,
        ),
      )
      showToast(
        `Se asignaron ${result.grantedCount} carta(s) a @${selectedUser.handle}.`,
      )
      setSelectedUser(null)
    } catch (grantError) {
      showToast(
        grantError instanceof Error ? grantError.message : 'No se pudieron asignar las cartas.',
      )
    } finally {
      setGranting(false)
    }
  }

  const assignMedal = async (franchiseId: string) => {
    if (!selectedUserForMedals) return
    setAssigningMedal(true)
    try {
      await apiRequest(
        `/api/admin/users/${selectedUserForMedals.id}/medals`,
        token,
        {
          method: 'POST',
          body: JSON.stringify({ franchise_id: franchiseId }),
        },
      )
      showToast('Medalla asignada.')
      setMedalToAssign(null)
      void loadUserMedals(selectedUserForMedals.id)
    } catch (assignError) {
      showToast(
        assignError instanceof Error ? assignError.message : 'No se pudo asignar la medalla.',
      )
    } finally {
      setAssigningMedal(false)
    }
  }

  const removeMedal = async (franchiseId: string) => {
    if (!selectedUserForMedals) return
    if (!window.confirm('¿Quitar esta medalla al usuario?')) return
    try {
      await apiRequest(
        `/api/admin/users/${selectedUserForMedals.id}/medals/${franchiseId}`,
        token,
        { method: 'DELETE' },
      )
      showToast('Medalla quitada.')
      void loadUserMedals(selectedUserForMedals.id)
    } catch (removeError) {
      showToast(
        removeError instanceof Error ? removeError.message : 'No se pudo quitar la medalla.',
      )
    }
  }

  return (
    <>
      <CollapsibleAdminSection
        badge={`${users.length} registrados`}
        icon={<Users aria-hidden="true" className="h-5 w-5 text-emerald-200" />}
        id="admin-users"
        onToggle={onToggle}
        open={open}
        subtitle="Consulta los usuarios registrados y asigna cartas o medallas a su colección."
        title="Usuarios y asignación"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="relative min-w-[220px] flex-1">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
            />
            <input
              aria-label="Buscar usuario por @handle o nombre"
              className="min-h-10 w-full rounded-xl border-2 border-black bg-[#0b0d13] pl-9 pr-3 text-sm text-white outline-none focus:border-violet-300"
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar por @handle o nombre..."
              type="search"
              value={query}
            />
          </label>
          <button
            className="inline-flex min-h-10 items-center gap-2 rounded-xl border-2 border-black bg-[#0b0d13] px-3 text-xs font-black uppercase text-white hover:bg-panel-raised disabled:opacity-50"
            disabled={loading}
            onClick={() => void loadUsers()}
            type="button"
          >
            {loading ? (
              <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw aria-hidden="true" className="h-4 w-4" />
            )}
            Actualizar
          </button>
        </div>

        {error && (
          <p className="mt-4 border-2 border-rose-950 bg-rose-950/40 px-4 py-3 text-sm text-rose-100">
            {error}
          </p>
        )}

        {loading && !loadedOnce ? (
          <div className="mt-4 flex items-center gap-2 text-sm text-muted">
            <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
            Cargando usuarios...
          </div>
        ) : filteredUsers.length === 0 ? (
          <p className="mt-4 rounded-xl border-2 border-dashed border-border px-4 py-6 text-center text-sm text-muted">
            No se encontraron usuarios con ese criterio.
          </p>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {filteredUsers.map((user) => (
              <article
                className="flex flex-col justify-between gap-3 rounded-xl border-2 border-black bg-[#0b0d13] p-4 shadow-[0_3px_0_#000]"
                key={user.id}
              >
                <div className="flex items-start gap-3">
                  <div className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-full border-2 border-black bg-panel">
                    {user.avatar_url ? (
                      <img
                        alt=""
                        className="h-full w-full object-cover"
                        referrerPolicy="no-referrer"
                        src={user.avatar_url}
                      />
                    ) : (
                      <UserRound aria-hidden="true" className="h-5 w-5 text-muted" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="truncate text-sm font-black text-white">{user.display_name}</p>
                      {user.role === 'admin' && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-black bg-violet-300 px-2 py-0.5 text-[9px] font-black uppercase text-ink">
                          <ShieldCheck aria-hidden="true" className="h-3 w-3" />
                          Admin
                        </span>
                      )}
                    </div>
                    <p className="truncate text-xs font-bold text-violet-200">@{user.handle}</p>
                    <p className="mt-1 text-[11px] text-muted">
                      Registro: {new Date(user.created_at).toLocaleDateString('es-ES')}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs">
                  <div className="flex flex-wrap gap-2 font-bold text-muted">
                    <span className="rounded-lg border border-black bg-panel px-2 py-1 text-white">
                      {user.cards_count} cartas
                    </span>
                    <span className="rounded-lg border border-black bg-panel px-2 py-1">
                      {user.tickets} tickets · {user.coins} monedas
                    </span>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border-2 border-black bg-emerald-200 px-3 text-xs font-black uppercase text-ink shadow-[0_2px_0_#000] hover:brightness-95"
                      onClick={() => openGrantModal(user)}
                      type="button"
                    >
                      <Gift aria-hidden="true" className="h-3.5 w-3.5" />
                      Dar carta
                    </button>
                    <button
                      className={`inline-flex min-h-9 items-center gap-1.5 rounded-xl border-2 border-black px-3 text-xs font-black uppercase shadow-[0_2px_0_#000] ${
                        availableMedals.length === 0 ? 'bg-[#171c2b] text-muted cursor-not-allowed' : 'bg-violet-300 text-ink hover:bg-violet-200'
                      }`}
                      disabled={availableMedals.length === 0}
                      onClick={() => openMedalModal(user)}
                      type="button"
                    >
                      <Medal aria-hidden="true" className="h-3.5 w-3.5" />
                      Medallas
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </CollapsibleAdminSection>

      {selectedUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/80 p-3 sm:p-6"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !granting) setSelectedUser(null)
          }}
        >
          <section
            aria-labelledby="grant-cards-title"
            aria-modal="true"
            className="my-auto w-full max-w-3xl overflow-hidden rounded-2xl border-2 border-black bg-panel shadow-[0_8px_0_#000]"
            role="dialog"
          >
            <header className="flex items-center justify-between gap-3 border-b-2 border-black px-4 py-3 sm:px-5">
              <div>
                <p className="text-[10px] font-black uppercase tracking-[0.2em] text-emerald-200">
                  Asignar a @{selectedUser.handle}
                </p>
                <h3 className="mt-1 font-display text-xl font-black uppercase text-white" id="grant-cards-title">
                  Elegir cartas para {selectedUser.display_name}
                </h3>
              </div>
              <button
                aria-label="Cerrar selector de cartas"
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full border-2 border-black bg-[#0b0d13] text-muted hover:text-white disabled:opacity-50"
                disabled={granting}
                onClick={() => setSelectedUser(null)}
                type="button"
              >
                <X aria-hidden="true" className="h-4 w-4" />
              </button>
            </header>

            <div className="grid gap-4 p-4 sm:p-5">
              <div className="flex flex-wrap gap-2">
                <label className="relative min-w-[200px] flex-1">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
                  />
                  <input
                    aria-label="Buscar carta por nombre o serie"
                    className="min-h-10 w-full rounded-xl border-2 border-black bg-[#0b0d13] pl-9 pr-3 text-sm text-white outline-none focus:border-violet-300"
                    onChange={(event) => setCardQuery(event.target.value)}
                    placeholder="Buscar carta o serie..."
                    type="search"
                    value={cardQuery}
                  />
                </label>
                <select
                  aria-label="Filtrar por rareza"
                  className="min-h-10 rounded-xl border-2 border-black bg-[#0b0d13] px-3 text-xs font-bold text-white outline-none focus:border-violet-300"
                  onChange={(event) => setCardRarity(event.target.value as CardRarity | 'all')}
                  value={cardRarity}
                >
                  <option value="all">Todas las rarezas</option>
                  <option value="common">Común (C)</option>
                  <option value="rare">Rara (R)</option>
                  <option value="epic">Épica (SR)</option>
                  <option value="legendary">Legendaria (SSR)</option>
                  <option value="mythic">Mítica (UR)</option>
                </select>
                <label className="flex items-center gap-2 rounded-xl border-2 border-black bg-[#0b0d13] px-3 text-xs font-bold text-muted">
                  Copias:
                  <input
                    aria-label="Cantidad de copias"
                    className="w-14 bg-transparent text-center text-sm font-black text-white outline-none"
                    max={10}
                    min={1}
                    onChange={(event) =>
                      setQuantity(Math.max(1, Math.min(10, Number(event.target.value) || 1)))
                    }
                    type="number"
                    value={quantity}
                  />
                </label>
              </div>

              <div className="grid max-h-[48vh] grid-cols-2 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-3 md:grid-cols-4">
                {filteredCards.map((card) => {
                  const selected = selectedCardIds.has(card.id)
                  const badge = rarityBadge[card.rarity]
                  return (
                    <button
                      aria-pressed={selected}
                      className={`group relative flex flex-col overflow-hidden rounded-xl border-2 border-black text-left transition ${
                        selected
                          ? 'bg-emerald-950/50 ring-2 ring-emerald-300'
                          : 'bg-[#0b0d13] hover:bg-[#161b2a]'
                      }`}
                      key={card.id}
                      onClick={() => toggleCardSelection(card.id)}
                      type="button"
                    >
                      <div className="relative aspect-[3/4] w-full overflow-hidden bg-panel">
                        {card.image_url ? (
                          <img
                            alt={card.name}
                            className="h-full w-full object-cover"
                            referrerPolicy="no-referrer"
                            src={card.image_url}
                          />
                        ) : (
                          <div className="grid h-full place-items-center text-[11px] font-bold text-muted">
                            Sin imagen
                          </div>
                        )}
                        <span
                          className={`absolute left-1.5 top-1.5 rounded-md border border-black px-1.5 py-0.5 text-[10px] font-black ${badge.className}`}
                        >
                          {badge.short}
                        </span>
                        {selected && (
                          <span className="absolute right-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-full border-2 border-black bg-emerald-300 text-ink">
                            <Check aria-hidden="true" className="h-3.5 w-3.5" />
                          </span>
                        )}
                      </div>
                      <div className="p-2">
                        <p className="truncate text-xs font-black text-white">{card.name}</p>
                        <p className="truncate text-[10px] text-muted">{card.series_name}</p>
                      </div>
                    </button>
                  )
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t-2 border-black pt-4">
                <p className="text-xs font-bold text-muted">
                  {selectedCardIds.size} carta(s) seleccionada(s) · {selectedCardIds.size * quantity} total a entregar
                </p>
                <div className="flex gap-2">
                  <button
                    className="min-h-10 rounded-xl border-2 border-black bg-[#0b0d13] px-4 text-xs font-black uppercase text-muted"
                    disabled={granting}
                    onClick={() => setSelectedUser(null)}
                    type="button"
                  >
                    Cancelar
                  </button>
                  <button
                    className="inline-flex min-h-10 items-center gap-2 rounded-xl border-2 border-black bg-emerald-200 px-4 text-xs font-black uppercase text-ink shadow-[0_3px_0_#000] disabled:cursor-not-allowed disabled:opacity-50"
                    disabled={granting || selectedCardIds.size === 0}
                    onClick={() => void grantCards()}
                    type="button"
                  >
                    {granting ? (
                      <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
                    ) : (
                      <Gift aria-hidden="true" className="h-4 w-4" />
                    )}
                    {granting ? 'Asignando...' : 'Asignar cartas'}
                  </button>
                </div>
              </div>
            </div>
          </section>
        </div>
      )}

      {selectedUserForMedals && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/80 p-3 sm:p-6"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !assigningMedal) setSelectedUserForMedals(null)
          }}
        >
          <section
            aria-labelledby="user-medals-title"
            aria-modal="true"
            className="my-auto w-full max-w-3xl overflow-y-auto rounded-2xl border-2 border-black bg-panel shadow-[0_8px_0_#000] sm:p-6"
            role="dialog"
          >
            <header className="flex items-center justify-between gap-3 mb-4 border-b-2 border-black pb-3">
              <div>
                <button
                  aria-label="Volver a usuarios"
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border-2 border-black bg-[#0b0d13] px-3 text-xs font-black uppercase text-muted hover:text-white"
                  onClick={() => setSelectedUserForMedals(null)}
                  type="button"
                >
                  <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" />
                  Volver
                </button>
                <p className="mt-1 text-[10px] font-black uppercase tracking-[0.2em] text-violet-200">
                  Medallas de @{selectedUserForMedals.handle}
                </p>
                <h3 className="font-display text-xl font-black uppercase text-white" id="user-medals-title">
                  {selectedUserForMedals.display_name}
                </h3>
              </div>
              {medalsLoading && (
                <LoaderCircle aria-hidden="true" className="h-5 w-5 animate-spin text-violet-200" />
              )}
            </header>

            <div className="grid gap-4">
              {/* Medallas actuales del usuario */}
              <div>
                <p className="mb-3 text-[10px] font-black uppercase tracking-wider text-muted">
                  Medallas asignadas ({userMedals.length})
                </p>
                {userMedals.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-black bg-[#0b0d13] p-4 text-center text-xs text-muted">
                    Este usuario no tiene medallas asignadas.
                  </p>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {userMedals.map((userMedal) => {
                      const f = userMedal.franchise
                      return (
                        <article
                          className="flex flex-col overflow-hidden rounded-xl border-2 border-black bg-[#0e1119] shadow-[0_4px_0_#000]"
                          key={f.id}
                        >
                          <div className="p-3">
                            <div className="flex items-center justify-between gap-2 mb-2">
                              <h4 className="truncate font-bold text-white">{f.series_name}</h4>
                              <button
                                className="shrink-0 grid h-7 w-7 place-items-center rounded-lg border-2 border-black bg-[#0b0d13] text-rose-200 hover:bg-rose-300 hover:text-ink"
                                onClick={() => void removeMedal(f.id)}
                                title="Quitar medalla"
                                type="button"
                              >
                                <Minus aria-hidden="true" className="h-3.5 w-3.5" />
                              </button>
                            </div>
                            <MedalBadge
                              seriesName={f.series_name}
                              centerImageUrl={f.center_image_url}
                              primaryColor={f.primary_color}
                              accentColor={f.accent_color}
                              frameStyle={f.frame_style as 'classic' | 'ornate' | 'modern'}
                              size="md"
                              earned={userMedal.medal_earned}
                            />
                            <div className="mt-2 text-[10px] text-muted">
                              {userMedal.medal_earned_at
                                ? `Ganada: ${new Date(userMedal.medal_earned_at).toLocaleDateString('es-ES')}`
                                : 'Sin fecha'}
                            </div>
                          </div>
                        </article>
                      )
                    })}
                  </div>
                )}
              </div>

              {/* Asignar nueva medalla */}
              <div>
                <p className="mb-3 text-[10px] font-black uppercase tracking-wider text-muted">
                  Asignar nueva medalla
                </p>
                <div className="rounded-xl border-2 border-black bg-[#0b0d13] p-4">
                  <div className="flex flex-wrap gap-2">
                    <select
                      className="min-h-10 flex-1 rounded-xl border-2 border-black bg-[#0b0d13] px-3 text-xs font-bold text-white outline-none focus:border-violet-300"
                      disabled={assigningMedal}
                      onChange={(event) => setMedalToAssign(event.target.value || null)}
                      value={medalToAssign ?? ''}
                    >
                      <option value="">Seleccionar medalla</option>
                      {availableMedals.filter((m) => !userMedalIds.has(m.id)).map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.series_name}
                        </option>
                      ))}
                    </select>
                    <button
                      className="min-h-10 rounded-xl border-2 border-black bg-violet-300 px-4 text-xs font-black uppercase text-ink shadow-[0_3px_0_#000] disabled:opacity-50 disabled:cursor-not-allowed"
                      disabled={assigningMedal || !medalToAssign}
                      onClick={() => {
                        if (medalToAssign) void assignMedal(medalToAssign)
                      }}
                      type="button"
                    >
                      {assigningMedal ? 'Asignando...' : 'Asignar'}
                    </button>
                  </div>
                </div>
                {availableMedals.length === 0 && (
                  <p className="mt-2 text-[10px] text-muted">
                    No hay medallas configuradas. Crea medallas en la sección de Medallas primero.
                  </p>
                )}
              </div>
            </div>
          </section>
        </div>
      )}
    </>
  )
}
