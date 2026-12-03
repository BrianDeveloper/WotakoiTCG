import { useCallback, useEffect, useState } from 'react'
import { LoaderCircle, Users } from 'lucide-react'
import { useAuth } from '../../auth/useAuth'
import type { TradingCardData } from '../../components/cards/TradingCard'
import { apiRequest } from '../../lib/api'
import { SocialPanel } from '../profile/SocialPanel'

type SelectableCard = TradingCardData & { inventoryId: string }

export function SocialPage() {
  const { session } = useAuth()
  const token = session?.access_token ?? ''
  const [ownCards, setOwnCards] = useState<SelectableCard[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadCards = useCallback(async () => {
    if (!token) return
    setLoading(true)
    setError('')
    try {
      const response = await apiRequest<{ selectableCards: SelectableCard[] }>(
        '/api/profile/me',
        token,
      )
      setOwnCards(response.selectableCards ?? [])
    } catch (loadError) {
      setError(
        loadError instanceof Error ? loadError.message : 'No se pudieron cargar tus cartas.',
      )
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    void Promise.resolve().then(loadCards)
  }, [loadCards])

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b-2 border-black pb-5">
        <div>
          <p className="inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.24em] text-violet-200">
            <Users aria-hidden="true" className="h-3.5 w-3.5" />
            Comunidad
          </p>
          <h1 className="mt-2 font-display text-3xl font-black uppercase tracking-tight sm:text-4xl">
            Social
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-muted">
            Busca otros coleccionistas, gestiona tus amistades, envía regalos y propón intercambios.
          </p>
        </div>
      </div>

      {error && (
        <p className="mb-5 border-2 border-rose-950 bg-rose-950/40 px-4 py-3 text-sm text-rose-100">
          {error}
        </p>
      )}

      {loading ? (
        <div className="flex items-center gap-2 rounded-2xl border-2 border-black bg-panel p-6 text-sm text-muted shadow-[0_6px_0_#000]">
          <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
          Cargando sección social...
        </div>
      ) : (
        session?.user.id && (
          <SocialPanel
            onInventoryChanged={() => void loadCards()}
            ownCards={ownCards}
            token={token}
            userId={session.user.id}
          />
        )
      )}
    </div>
  )
}
