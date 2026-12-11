import { useCallback, useEffect, useMemo, useState, type FocusEvent, type FormEvent } from 'react'
import { Gift, LoaderCircle, Search, Send, UserPlus, Users, X } from 'lucide-react'
import type { CardRarity, TradingCardData } from '../../components/cards/TradingCard'
import { useToast } from '../../components/toast/useToast'
import { apiRequest } from '../../lib/api'
import { CardSelectionModal } from '../../components/CardSelectionModal'
import { MedalBadge } from '../../components/MedalBadge'

type SocialUser = {
  id: string
  handle: string
  display_name: string
  avatar_url: string | null
}

type FriendRow = {
  user_low: string
  user_high: string
  requested_by: string
  status: 'pending' | 'accepted'
  created_at: string
  peer: SocialUser | null
  incoming: boolean
}

type TradeItem = {
  owner_id: string
  userCardId: string
  card: TradingCardData | null
}

type TradeOffer = {
  id: string
  proposer_id: string
  recipient_id: string
  status: string
  expires_at: string
  peer: SocialUser | null
  items: TradeItem[]
}

type GiftRecord = {
  id: string
  sender_id: string
  recipient_id: string
  status: string
  created_at: string
  peer: SocialUser | null
  card: TradingCardData | null
}

type OwnCard = TradingCardData & { inventoryId: string }

type SocialData = {
  friendships: FriendRow[]
  offers: TradeOffer[]
  gifts: GiftRecord[]
}

type ProfileSummary = {
  id: string
  handle: string
  display_name: string
  avatar_url: string | null
  banner_url: string | null
  about_me: string | null
  top_card_id: string | null
  created_at: string | null
  profile_privacy: string | null
  collection_count: number | null
  collection_by_rarity: Record<string, number> | null
  top_card: TradingCardData | null
  friends_count: number | null
  equipped: Array<{
    itemType: string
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

const rarityNames: Record<CardRarity, string> = {
  common: 'Común',
  rare: 'Rara',
  epic: 'Épica',
  legendary: 'Legendaria',
  mythic: 'Mítica',
}

const privacyLabels: Record<string, string> = {
  public: 'Público',
  friends_only: 'Solo amigos',
  private: 'Privado',
}

type ProfileSummaryModalProps = {
  open: boolean
  onClose: () => void
  summary: ProfileSummary | null
  loading: boolean
}

function ProfileSummaryModal({
  open,
  onClose,
  summary,
  loading,
}: ProfileSummaryModalProps) {
  const canView = summary?.collection_count !== null
  const rarityOptions: Array<{ value: CardRarity; label: string }> = [
    { value: 'mythic', label: 'Mítica' },
    { value: 'legendary', label: 'Legendaria' },
    { value: 'epic', label: 'Épica' },
    { value: 'rare', label: 'Rara' },
    { value: 'common', label: 'Común' },
  ]

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') onClose()
  }

  const registeredDate = summary?.created_at ? new Date(summary.created_at).toLocaleDateString('es-ES') : ''

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-[100] grid place-items-center overflow-y-auto bg-black/80 p-4 backdrop-blur-sm"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
      onKeyDown={handleKeyDown}
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-summary-modal-title"
    >
      <section
        className="my-auto w-full max-w-3xl overflow-hidden rounded-2xl border-2 border-black bg-panel shadow-[0_8px_0_#000]"
      >
        <header className="relative h-48 overflow-hidden border-b-2 border-black bg-[#0b0d13]">
          {summary?.banner_url ? (
            <img
              alt={`Banner de ${summary.display_name}`}
              className="absolute inset-0 h-full w-full object-cover"
              src={summary.banner_url}
            />
          ) : (
            <div className="absolute inset-0 h-full w-full bg-gradient-to-b from-[#0b0d13]/90 via-[#0b0d13]/60 to-transparent" />
          )}
          <button
            aria-label="Cerrar resumen"
            className="absolute right-4 top-4 z-10 grid h-10 w-10 place-items-center rounded-full border-2 border-black bg-[#0b0d13]/90 text-muted hover:text-white"
            onClick={onClose}
            type="button"
          >
            <X aria-hidden="true" className="h-5 w-5" />
          </button>
          <div className="absolute -bottom-10 left-4 z-20 flex items-end gap-3 pb-2">
            <div className="shrink-0 relative">
              {summary?.avatar_url ? (
                <img
                  alt={`Avatar de ${summary.display_name}`}
                  className="h-28 w-28 shrink-0 rounded-full border-6 border-black bg-panel object-cover"
                  src={summary.avatar_url}
                />
              ) : (
                <span className="grid h-28 w-28 shrink-0 place-items-center rounded-full border-6 border-black bg-violet-300 text-ink">
                  <UserPlus aria-hidden="true" className="h-12 w-12" />
                </span>
              )}
            </div>
          </div>
        </header>

        <div className="relative -mt-12 px-4 sm:px-6 pt-12 pb-4">
          <div className="flex items-start gap-4">
            <div className="flex-1 min-w-0">
              <h2 className="font-display text-2xl font-black uppercase tracking-tight text-white sm:text-3xl">
                {summary?.display_name}
              </h2>
              <p className="mt-1 truncate text-xs font-bold text-muted">
                @{summary?.handle}
              </p>
              <p className="mt-1 inline-flex items-center gap-1 text-[9px] text-muted">
                <span
                  className="rounded border border-black px-1.5 py-0.5 text-[8px] font-bold"
                  className={summary?.profile_privacy === 'private' ? 'bg-rose-900 text-rose-200 border-rose-500' : summary?.profile_privacy === 'friends_only' ? 'bg-amber-900 text-amber-200 border-amber-500' : 'bg-emerald-900 text-emerald-200 border-emerald-500'}
                >
                  {privacyLabels[summary?.profile_privacy ?? 'public']}
                </span>
              </p>
              {canView && summary?.about_me && (
                <p className="mt-2 text-xs leading-5 text-muted">{summary.about_me}</p>
              )}
              {canView && summary?.equipped?.some((item) => item.itemType === 'title') && (
                <p className="mt-1 truncate text-[10px] font-black text-amber-200">
                  «{summary.equipped.find((item) => item.itemType === 'title')?.displayText}»
                </p>
              )}
              {!canView && (
                <p className="mt-2 text-xs text-muted">
                  Este perfil es privado y no comparte su colección.
                </p>
              )}
            </div>
          </div>

          <div className="mt-4 border-t-2 border-black pt-3 flex items-center justify-between gap-4 text-xs text-muted sm:text-sm">
            <div className="flex flex-col gap-0.5">
              <span className="font-black uppercase tracking-wider">Desde</span>
              <span className="text-white">{registeredDate}</span>
            </div>
            <div className="flex flex-col gap-0.5">
              <span className="font-black uppercase tracking-wider">Amigos</span>
              <span className="text-white tabular-nums">{summary?.friends_count ?? 0}</span>
            </div>
            <div className="flex flex-col gap-0.5">
              <span className="font-black uppercase tracking-wider">Colección</span>
              <span className="text-white tabular-nums">{summary?.collection_count ?? 0}</span>
            </div>
          </div>

          {canView && summary && (
            <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <section className="rounded-xl border-2 border-black bg-[#0e1119] p-3 shadow-[0_3px_0_#000]">
                <p className="text-[9px] font-black uppercase tracking-wider text-muted mb-2">
                  Bio
                </p>
                <p className="text-xs leading-5 text-white/80">
                  {summary.about_me || 'Sin biografía.'}
                </p>
              </section>

              <section className="rounded-xl border-2 border-black bg-[#0e1119] p-3 shadow-[0_3px_0_#000]">
                <p className="text-[9px] font-black uppercase tracking-wider text-muted mb-2">
                  Colección por rareza
                </p>
                <div className="grid gap-1">
                  {rarityOptions.map((option) => (
                    <div className="flex items-center justify-between rounded border-2 border-black bg-[#0b0d13] px-2 py-1" key={option.value}>
                      <span className="text-[9px] font-bold text-muted">{option.label}</span>
                      <span className="text-xs font-black tabular-nums text-white">
                        {summary.collection_by_rarity?.[option.value] ?? 0}
                      </span>
                    </div>
                  ))}
                </div>
              </section>

              <section className="rounded-xl border-2 border-black bg-[#0e1119] p-3 shadow-[0_3px_0_#000]">
                <p className="text-[9px] font-black uppercase tracking-wider text-muted mb-2">
                  Top Card
                </p>
                {summary.top_card ? (
                  <div className="flex items-center gap-2">
                    <TradingCard card={summary.top_card} compact className="w-20" />
                    <div className="flex-1 min-w-0">
                      <p className="truncate text-xs font-bold text-white">{summary.top_card.name}</p>
                      <p className="truncate text-[9px] text-muted">{summary.top_card.series_name}</p>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-muted">Sin carta destacada.</p>
                )}
              </section>

              <section className="rounded-xl border-2 border-black bg-[#0e1119] p-3 shadow-[0_3px_0_#000]">
                <p className="text-[9px] font-black uppercase tracking-wider text-muted mb-2">
                  Medallas
                </p>
                <div className="flex gap-2">
                  {summary.medals?.filter((m) => m.earned).map((medal) => (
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
                  ))}
                  {summary.medals?.length && !summary.medals.some((m) => m.earned) && (
                    <div className="text-[10px] text-muted">Sin medallas ganadas.</div>
                  )}
                  {!summary.medals?.length && (
                    <div className="text-[10px] text-muted">Sin medallas ganadas.</div>
                  )}
                </div>
              </section>
            </div>
          )}
        </div>

        <footer className="border-t-2 border-black px-4 py-3 sm:px-5 flex justify-end">
          <button
            className="min-h-10 inline-flex items-center justify-center gap-2 rounded-xl border-2 border-black bg-violet-300 px-4 text-xs font-black uppercase text-ink shadow-[0_3px_0_#000]"
            onClick={onClose}
            type="button"
          >
            <X aria-hidden="true" className="h-4 w-4" />
            Cerrar
          </button>
        </footer>
      </section>
    </div>
  )
}

export function SocialPanel({
  token,
  userId,
  ownCards,
  onInventoryChanged,
  embedded = false,
}: {
  token: string
  userId: string
  ownCards: OwnCard[]
  onInventoryChanged: () => void
  embedded?: boolean
}) {
  const showToast = useToast()
  const [data, setData] = useState<SocialData>({ friendships: [], offers: [], gifts: [] })
  const [searchText, setSearchText] = useState('')
  const [searchResults, setSearchResults] = useState<SocialUser[]>([])
  const [searching, setSearching] = useState(false)
  const [selectedFriendId, setSelectedFriendId] = useState('')
  const [friendCards, setFriendCards] = useState<TradingCardData[]>([])
  const [offeredCardId, setOfferedCardId] = useState('')
  const [requestedCardId, setRequestedCardId] = useState('')
  const [giftCardId, setGiftCardId] = useState('')
  const [acting, setActing] = useState<string | null>(null)
  const [error, setError] = useState('')

  // Profile summary modal
  const [summaryOpen, setSummaryOpen] = useState(false)
  const [summaryUser, setSummaryUser] = useState<SocialUser | null>(null)
  const [summary, setSummary] = useState<ProfileSummary | null>(null)
  const [loadingSummary, setLoadingSummary] = useState(false)

  // Card selection modals
  const [giftModalOpen, setGiftModalOpen] = useState(false)
  const [tradeModalOpen, setTradeModalOpen] = useState(false)

  const loadSocial = useCallback(async () => {
    try {
      const result = await apiRequest<SocialData>('/api/social', token)
      setData(result)
      setError('')
    } catch (loadError) {
      console.error('Unable to load social data.', loadError)
      setError(loadError instanceof Error ? loadError.message : 'No se pudieron cargar los datos sociales.')
    }
  }, [token])

  useEffect(() => {
    void Promise.resolve().then(loadSocial)
  }, [loadSocial])

  const friends = data.friendships.filter((item) => item.status === 'accepted' && item.peer)
  const incomingRequests = data.friendships.filter((item) => item.status === 'pending' && item.incoming && item.peer)
  const outgoingRequests = data.friendships.filter((item) => item.status === 'pending' && !item.incoming && item.peer)
  const selectedFriend = friends.find((friend) => friend.peer?.id === selectedFriendId)?.peer ?? null
  const tradeableOwnCards = useMemo(() => ownCards.filter((card) => !card.is_untradeable), [ownCards])

  const searchUsers = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const handle = searchText.trim().replace(/^@/, '')
    if (handle.length < 2) return
    setSearching(true)
    try {
      const result = await apiRequest<{ users: SocialUser[] }>(
        `/api/users/search?handle=${encodeURIComponent(handle)}`,
        token,
      )
      setSearchResults(result.users)
      if (result.users.length === 0) showToast('No se encontraron coleccionistas.')
    } catch (searchError) {
      console.error('Unable to search users.', searchError)
      showToast(searchError instanceof Error ? searchError.message : 'No se pudo buscar.')
    } finally {
      setSearching(false)
    }
  }

  const sendFriendRequest = async (user: SocialUser) => {
    setActing(user.id)
    try {
      const result = await apiRequest<{ status: string }>('/api/friendships', token, {
        method: 'POST',
        body: JSON.stringify({ handle: user.handle }),
      })
      showToast(result.status === 'accepted' ? 'Ahora son amigos.' : 'Solicitud de amistad enviada.')
      await loadSocial()
    } catch (requestError) {
      console.error('Unable to send friend request.', requestError)
      showToast(requestError instanceof Error ? requestError.message : 'No se pudo enviar la solicitud.')
    } finally {
      setActing(null)
    }
  }

  const respondFriend = async (otherId: string, accept: boolean) => {
    setActing(otherId)
    try {
      await apiRequest(`/api/friendships/${otherId}`, token, {
        method: 'PATCH',
        body: JSON.stringify({ accept }),
      })
      showToast(accept ? 'Solicitud aceptada.' : 'Solicitud rechazada.')
      await loadSocial()
    } catch (responseError) {
      console.error('Unable to respond to friend request.', responseError)
      showToast(responseError instanceof Error ? responseError.message : 'No se pudo actualizar la solicitud.')
    } finally {
      setActing(null)
    }
  }

  const removeFriend = async (otherId: string) => {
    setActing(otherId)
    try {
      await apiRequest(`/api/friendships/${otherId}`, token, { method: 'DELETE' })
      showToast('Amistad eliminada.')
      if (selectedFriendId === otherId) {
        setSelectedFriendId('')
        setFriendCards([])
      }
      await loadSocial()
    } catch (removeError) {
      console.error('Unable to remove friend.', removeError)
      showToast(removeError instanceof Error ? removeError.message : 'No se pudo eliminar la amistad.')
    } finally {
      setActing(null)
    }
  }

  const openProfileSummary = async (user: SocialUser) => {
    setSummaryUser(user)
    setSummary(null)
    setLoadingSummary(true)
    setSummaryOpen(true)
    try {
      const result = await apiRequest<{ profile: ProfileSummary }>(`/api/users/${user.id}/summary`, token)
      setSummary(result.profile)
    } catch (summaryError) {
      console.error('Unable to load profile summary.', summaryError)
      showToast(summaryError instanceof Error ? summaryError.message : 'No se pudo cargar el resumen del perfil.')
    } finally {
      setLoadingSummary(false)
    }
  }

  const selectFriend = async (friendId: string) => {
    setSelectedFriendId(friendId)
    setFriendCards([])
    setRequestedCardId('')
    if (!friendId) return
    setActing('loading-friend-cards')
    try {
      const result = await apiRequest<{ cards: TradingCardData[] }>(`/api/users/${friendId}/trade-cards`, token)
      setFriendCards(result.cards)
    } catch (cardsError) {
      console.error('Unable to load friend collection for trade.', cardsError)
      showToast(cardsError instanceof Error ? cardsError.message : 'No se pudo cargar su colección.')
    } finally {
      setActing(null)
    }
  }

  const createTrade = async () => {
    if (!selectedFriend || !offeredCardId || !requestedCardId) return
    setActing('trade')
    try {
      await apiRequest('/api/trades', token, {
        method: 'POST',
        body: JSON.stringify({
          recipient_id: selectedFriend.id,
          offered_card_ids: [offeredCardId],
          requested_card_ids: [requestedCardId],
        }),
      })
      showToast('Propuesta de intercambio enviada.')
      setOfferedCardId('')
      setRequestedCardId('')
      await loadSocial()
    } catch (tradeError) {
      console.error('Unable to create trade offer.', tradeError)
      showToast(tradeError instanceof Error ? tradeError.message : 'No se pudo enviar el intercambio.')
    } finally {
      setActing(null)
    }
  }

  const respondTrade = async (offer: TradeOffer, action: 'accept' | 'decline' | 'cancel') => {
    setActing(offer.id)
    try {
      await apiRequest(`/api/trades/${offer.id}`, token, {
        method: 'PATCH',
        body: JSON.stringify({ action }),
      })
      showToast(action === 'accept' ? 'Intercambio completado.' : 'Propuesta cerrada.')
      await Promise.all([loadSocial(), onInventoryChanged()])
    } catch (tradeError) {
      console.error('Unable to respond to trade offer.', tradeError)
      showToast(tradeError instanceof Error ? tradeError.message : 'No se pudo actualizar el intercambio.')
    } finally {
      setActing(null)
    }
  }

  const sendGift = async () => {
    if (!selectedFriend || !giftCardId) return
    setActing('gift')
    try {
      await apiRequest('/api/gifts', token, {
        method: 'POST',
        body: JSON.stringify({ recipient_id: selectedFriend.id, user_card_id: giftCardId }),
      })
      showToast(`Carta enviada a @${selectedFriend.handle}.`)
      setGiftCardId('')
      await Promise.all([loadSocial(), onInventoryChanged()])
    } catch (giftError) {
      console.error('Unable to send card gift.', giftError)
      showToast(giftError instanceof Error ? giftError.message : 'No se pudo enviar el regalo.')
    } finally {
      setActing(null)
    }
  }

  const incomingOffer = (offer: TradeOffer) => offer.recipient_id === userId
  const actionableOffers = data.offers.filter((offer) => offer.status === 'pending')

  return (
    <section
      id="profile-friends"
      className={embedded ? 'scroll-mt-24' : 'mt-8 scroll-mt-24 border-t-2 border-black pt-8'}
    >
      <div className="mb-5">
        <p className="inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-violet-200">
          <Users aria-hidden="true" className="h-4 w-4" />
          Comunidad
        </p>
        <h2 className="mt-1 font-display text-2xl font-black uppercase">Amigos y transferencias</h2>
      </div>

      {error && (
        <p className="mb-4 border-2 border-rose-950 bg-rose-950/40 p-3 text-xs text-rose-100">
          {error}
          <button className="ml-2 underline" onClick={() => void loadSocial()} type="button">Reintentar</button>
        </p>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-2">
        <div className="grid gap-5">
          <section className="border-2 border-black bg-panel p-4 shadow-[0_4px_0_#000]">
            <h3 className="font-display text-lg font-black uppercase">Encontrar coleccionistas</h3>
            <form className="mt-3 flex gap-2" onSubmit={(event) => void searchUsers(event)}>
              <label className="min-w-0 flex-1">
                <span className="sr-only">Buscar por usuario</span>
                <input
                  className="min-h-10 w-full min-w-0 border-2 border-black bg-[#0b0d13] px-3 text-sm text-white outline-none placeholder:text-muted focus:border-violet-300"
                  maxLength={25}
                  onChange={(event) => setSearchText(event.target.value)}
                  placeholder="Buscar @usuario"
                  value={searchText}
                />
              </label>
              <button
                className="grid h-10 w-10 shrink-0 place-items-center border-2 border-black bg-violet-300 text-ink disabled:opacity-50"
                disabled={searching}
                type="submit"
              >
                {searching ? <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" /> : <Search aria-hidden="true" className="h-4 w-4" />}
              </button>
            </form>
            <div className="mt-3 grid gap-2">
              {searchResults.map((result) => {
                const relation = data.friendships.find((friendship) => friendship.peer?.id === result.id)
                const label = relation?.status === 'accepted'
                  ? 'Amigos'
                  : relation?.incoming
                    ? 'Responder'
                    : relation
                      ? 'Enviada'
                      : 'Agregar'
                return (
                  <div
                    className="flex min-w-0 items-center gap-2 border border-black bg-[#0e1119] p-2 cursor-pointer"
                    key={result.id}
                    onClick={() => void openProfileSummary(result)}
                  >
                    {result.avatar_url ? (
                      <img
                        alt={`Avatar de ${result.display_name}`}
                        className="h-8 w-8 shrink-0 rounded-full border-2 border-black object-cover"
                        src={result.avatar_url}
                      />
                    ) : (
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border-2 border-black bg-violet-300 text-ink">
                        <UserPlus aria-hidden="true" className="h-4 w-4" />
                      </span>
                    )}
                    <span className="min-w-0 flex-1 truncate text-xs font-bold">
                      {result.display_name} <span className="text-muted">@{result.handle}</span>
                    </span>
                    <button
                      className="inline-flex min-h-8 shrink-0 items-center gap-1 border-2 border-black bg-panel px-2 text-[9px] font-black uppercase text-white disabled:opacity-50"
                      disabled={Boolean(relation) || acting === result.id}
                      onClick={(event) => {
                        event.stopPropagation()
                        void sendFriendRequest(result)
                      }}
                      type="button"
                    >
                      {acting === result.id ? <LoaderCircle aria-hidden="true" className="h-3 w-3 animate-spin" /> : <UserPlus aria-hidden="true" className="h-3 w-3" />}
                      {label}
                    </button>
                  </div>
                )
              })}
            </div>
          </section>

          <section className="border-2 border-black bg-panel p-4 shadow-[0_4px_0_#000]">
            <h3 className="font-display text-lg font-black uppercase">Solicitudes</h3>
            {incomingRequests.length === 0 && outgoingRequests.length === 0 ? (
              <p className="mt-3 text-xs text-muted">No tienes solicitudes pendientes.</p>
            ) : (
              <div className="mt-3 grid gap-2">
                {incomingRequests.map((item) => item.peer && (
                  <div className="flex min-w-0 flex-wrap items-center gap-2 border border-black bg-[#0e1119] p-2" key={item.peer.id}>
                    <span className="min-w-0 flex-1 truncate text-xs font-bold">@{item.peer.handle}</span>
                    <button className="min-h-8 border-2 border-black bg-emerald-200 px-2 text-[9px] font-black uppercase text-ink disabled:opacity-50" disabled={acting === item.peer.id} onClick={(event) => { event.stopPropagation(); void respondFriend(item.peer!.id, true) }} type="button">Aceptar</button>
                    <button className="min-h-8 border-2 border-black bg-panel px-2 text-[9px] font-black uppercase text-muted disabled:opacity-50" disabled={acting === item.peer.id} onClick={(event) => { event.stopPropagation(); void respondFriend(item.peer!.id, false) }} type="button">Rechazar</button>
                  </div>
                ))}
                {outgoingRequests.map((item) => item.peer && (
                  <p className="border border-black bg-[#0e1119] p-2 text-xs text-muted" key={item.peer.id}>
                    Solicitud enviada a @{item.peer.handle}
                  </p>
                ))}
              </div>
            )}
          </section>

          <section className="border-2 border-black bg-panel p-4 shadow-[0_4px_0_#000]">
            <h3 className="font-display text-lg font-black uppercase">Amigos · {friends.length}</h3>
            {friends.length === 0 ? (
              <p className="mt-3 text-xs text-muted">Aún no tienes amigos en el club.</p>
            ) : (
              <div className="mt-3 grid gap-2">
                {friends.map((item) => item.peer && (
                  <div
                    className="flex min-w-0 items-center gap-2 border border-black bg-[#0e1119] p-2 cursor-pointer"
                    key={item.peer.id}
                    onClick={(event) => {
                      event.stopPropagation()
                      void openProfileSummary(item.peer!)
                      void selectFriend(item.peer.id)
                    }}
                  >
                    {item.peer.avatar_url ? (
                      <img
                        alt={`Avatar de ${item.peer.display_name}`}
                        className="h-8 w-8 shrink-0 rounded-full border-2 border-black object-cover"
                        src={item.peer.avatar_url}
                      />
                    ) : (
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border-2 border-black bg-violet-300 text-ink">
                        <Users aria-hidden="true" className="h-4 w-4" />
                      </span>
                    )}
                    <span className="min-w-0 flex-1 truncate text-xs font-bold">
                      {item.peer.display_name} <span className="text-muted">@{item.peer.handle}</span>
                    </span>
                    <button
                      className="min-h-8 shrink-0 border-2 border-black bg-panel px-2 text-[9px] font-black uppercase text-rose-200"
                      onClick={(event) => {
                        event.stopPropagation()
                        void removeFriend(item.peer!.id)
                      }}
                      type="button"
                    >
                      Quitar
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        <div className="grid gap-5">
          <section className="border-2 border-black bg-panel p-4 shadow-[0_4px_0_#000]">
            <h3 className="font-display text-lg font-black uppercase">Enviar carta</h3>
            <div className="mt-3 grid gap-2">
              <label>
                <span className="sr-only">Amigo destinatario</span>
                <select
                  className="min-h-10 w-full min-w-0 border-2 border-black bg-[#0b0d13] px-3 text-xs font-bold text-white"
                  onChange={(event) => void selectFriend(event.target.value)}
                  value={selectedFriendId}
                >
                  <option value="">Selecciona un amigo</option>
                  {friends.map((friend) => friend.peer && (
                    <option key={friend.peer.id} value={friend.peer.id}>@{friend.peer.handle}</option>
                  ))}
                </select>
              </label>
              <label>
                <span className="sr-only">Carta para regalar</span>
                <button
                  className="min-h-10 w-full min-w-0 border-2 border-black bg-[#0b0d13] px-3 text-xs font-bold text-left text-white disabled:opacity-50 text-left"
                  disabled={!selectedFriendId}
                  onClick={() => {
                    if (!selectedFriendId) return
                    setGiftModalOpen(true)
                  }}
                  type="button"
                >
                  {giftCardId ? (
                    <span className="truncate inline-block max-w-[200px]">
                      {ownCards.find((c) => c.inventoryId === giftCardId)?.name ?? 'Carta elegida'}
                    </span>
                  ) : (
                    'Elige una carta elegible'
                  )}
                </button>
              </label>
              <button
                className="inline-flex min-h-10 items-center justify-center gap-2 border-2 border-black bg-violet-300 px-3 text-xs font-black uppercase text-ink disabled:opacity-40"
                disabled={!selectedFriend || !giftCardId || acting === 'gift'}
                onClick={() => void sendGift()}
                type="button"
              >
                {acting === 'gift' ? <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" /> : <Gift aria-hidden="true" className="h-4 w-4" />}
                Enviar regalo
              </button>
            </div>
          </section>

          <section className="border-2 border-black bg-panel p-4 shadow-[0_4px_0_#000]">
            <h3 className="font-display text-lg font-black uppercase">Proponer intercambio</h3>
            <div className="mt-3 grid gap-2">
              <label>
                <span className="sr-only">Amigo para intercambiar</span>
                <select
                  className="min-h-10 w-full min-w-0 border-2 border-black bg-[#0b0d13] px-3 text-xs font-bold text-white"
                  onChange={(event) => void selectFriend(event.target.value)}
                  value={selectedFriendId}
                >
                  <option value="">Selecciona un amigo</option>
                  {friends.map((friend) => friend.peer && (
                    <option key={friend.peer.id} value={friend.peer.id}>@{friend.peer.handle}</option>
                  ))}
                </select>
              </label>
              <label>
                <span className="sr-only">Carta que ofreces</span>
                <button
                  className="min-h-10 w-full min-w-0 border-2 border-black bg-[#0b0d13] px-3 text-xs font-bold text-left text-white disabled:opacity-50 text-left"
                  disabled={!selectedFriendId}
                  onClick={() => {
                    if (!selectedFriendId) return
                    setTradeModalOpen(true)
                  }}
                  type="button"
                >
                  {offeredCardId ? (
                    <span className="truncate inline-block max-w-[200px]">
                      {ownCards.find((c) => c.inventoryId === offeredCardId)?.name ?? 'Carta elegida'}
                    </span>
                  ) : (
                    'Elige tu carta para ofrecer'
                  )}
                </button>
              </label>
              <label>
                <span className="sr-only">Carta solicitada</span>
                <select
                  className="min-h-10 w-full min-w-0 border-2 border-black bg-[#0b0d13] px-3 text-xs font-bold text-white disabled:opacity-50"
                  disabled={!selectedFriendId}
                  onChange={(event) => setRequestedCardId(event.target.value)}
                  value={requestedCardId}
                >
                  <option value="">{acting === 'loading-friend-cards' ? 'Cargando...' : 'Carta de tu amigo que solicitas'}</option>
                  {friendCards.map((card) => (
                    <option key={card.id} value={card.id}>{card.name} · {rarityNames[card.rarity]}</option>
                  ))}
                </select>
              </label>
              <button
                className="inline-flex min-h-10 items-center justify-center gap-2 border-2 border-black bg-emerald-200 px-3 text-xs font-black uppercase text-ink disabled:opacity-40"
                disabled={!selectedFriend || !offeredCardId || !requestedCardId || acting === 'trade'}
                onClick={() => void createTrade()}
                type="button"
              >
                {acting === 'trade' ? <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" /> : <Send aria-hidden="true" className="h-4 w-4" />}
                Enviar propuesta
              </button>
            </div>
          </section>

          <section className="border-2 border-black bg-panel p-4 shadow-[0_4px_0_#000]">
            <h3 className="font-display text-lg font-black uppercase">Intercambios pendientes</h3>
            {actionableOffers.length === 0 ? (
              <p className="mt-3 text-xs text-muted">No hay propuestas activas.</p>
            ) : (
              <div className="mt-3 grid gap-3">
                {actionableOffers.map((offer) => {
                  const isIncoming = incomingOffer(offer)
                  const sentItems = offer.items.filter((item) => item.owner_id === offer.proposer_id)
                  const requestedItems = offer.items.filter((item) => item.owner_id === offer.recipient_id)
                  return (
                    <article className="border-2 border-black bg-[#0e1119] p-3" key={offer.id}>
                      <p className="text-[10px] font-bold text-muted">
                        {isIncoming ? `De @${offer.peer?.handle ?? 'usuario'}` : `Para @${offer.peer?.handle ?? 'usuario'}`}
                      </p>
                      <p className="mt-2 text-xs font-black">
                        Ofrece: {sentItems.map((item) => item.card?.name ?? 'Carta').join(', ')}
                      </p>
                      <p className="mt-1 text-xs text-muted">
                        Solicita: {requestedItems.map((item) => item.card?.name ?? 'Carta').join(', ')}
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {isIncoming ? (
                          <>
                            <button
                              className="min-h-8 border-2 border-black bg-emerald-200 px-3 text-[9px] font-black uppercase text-ink disabled:opacity-50"
                              disabled={acting === offer.id}
                              onClick={() => void respondTrade(offer, 'accept')}
                              type="button"
                            >
                              Aceptar
                            </button>
                            <button
                              className="min-h-8 border-2 border-black bg-panel px-3 text-[9px] font-black uppercase text-muted disabled:opacity-50"
                              disabled={acting === offer.id}
                              onClick={() => void respondTrade(offer, 'decline')}
                              type="button"
                            >
                              Rechazar
                            </button>
                          </>
                        ) : (
                          <button
                            className="inline-flex min-h-8 items-center gap-1 border-2 border-black bg-panel px-3 text-[9px] font-black uppercase text-rose-200 disabled:opacity-50"
                            disabled={acting === offer.id}
                            onClick={() => void respondTrade(offer, 'cancel')}
                            type="button"
                          >
                            <X aria-hidden="true" className="h-3 w-3" /> Cancelar
                          </button>
                        )}
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </section>

          {data.gifts.length > 0 && (
            <section className="border-2 border-black bg-panel p-4 shadow-[0_4px_0_#000]">
              <h3 className="font-display text-lg font-black uppercase">Regalos recientes</h3>
              <div className="mt-3 grid gap-2">
                {data.gifts.slice(0, 5).map((gift) => (
                  <p className="border border-black bg-[#0e1119] p-2 text-[10px] text-muted" key={gift.id}>
                    {gift.sender_id === gift.peer?.id ? 'Recibiste' : 'Enviaste'}{' '}
                    <strong className="text-white">{gift.card?.name ?? 'una carta'}</strong>{' '}
                    {gift.sender_id === gift.peer?.id ? `de @${gift.peer.handle}` : `a @${gift.peer?.handle ?? 'usuario'}`}
                  </p>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>

      {giftModalOpen && (
        <CardSelectionModal
          token={token}
          open={giftModalOpen}
          onClose={() => setGiftModalOpen(false)}
          onSelect={(card) => {
            setGiftCardId(card.userCardId)
            setGiftModalOpen(false)
          }}
          eligibleCards={ownCards.map((card) => ({
            ...card,
            userCardId: card.inventoryId,
          }))}
          excludeCardIds={[giftCardId]}
          untradeableAllowed={false}
          title="Enviar regalo"
        />
      )}

      {tradeModalOpen && (
        <CardSelectionModal
          token={token}
          open={tradeModalOpen}
          onClose={() => setTradeModalOpen(false)}
          onSelect={(card) => {
            setOfferedCardId(card.userCardId)
            setTradeModalOpen(false)
          }}
          eligibleCards={tradeableOwnCards.map((card) => ({
            ...card,
            userCardId: card.inventoryId,
          }))}
          excludeCardIds={[offeredCardId]}
          untradeableAllowed={false}
          title="Proponer intercambio"
        />
      )}

      {summaryOpen && (
        <ProfileSummaryModal
          open={summaryOpen}
          onClose={() => {
            setSummaryOpen(false)
            setSummary(null)
            setSummaryUser(null)
          }}
          summary={summary}
          loading={loadingSummary}
        />
      )}
    </section>
  )
}
