import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  ArrowLeft,
  Brain,
  CircleHelp,
  Clock,
  Eye,
  Gamepad2,
  LoaderCircle,
  RotateCcw,
  Send,
  Sparkles,
} from 'lucide-react'
import { useAuth } from '../../auth/useAuth'
import { TradingCard, type CardRarity, type TradingCardData } from '../../components/cards/TradingCard'
import { useToast } from '../../components/toast/useToast'
import { apiBlobRequest, apiRequest } from '../../lib/api'
import { useHomeData } from '../home/useHomeData'

type GameCode = 'guess_character' | 'silhouette_express' | 'memory' | 'series_trivia'

type GameProgress = {
  code: GameCode
  title: string
  description?: string
  rewardType?: 'coins' | 'tickets' | 'both'
  maxCoins: number
  maxTickets?: number
  roundsCount?: number
  timeLimitSeconds?: number
  attemptsLimit?: number
  pairsCount?: number
  isActive?: boolean
  plays: number
  coinsEarned: number
  ticketsEarned?: number
  completedAt: string | null
  remainingCoins: number
}

type ProgressResponse = {
  games: GameProgress[]
  coinsEarned: number
  ticketsEarned?: number
  dailyCoinLimit: number
  dailyTicketLimit?: number
  resetAt: string
}

type GameSession = {
  sessionId: string
  publicState: Record<string, unknown>
  state: Record<string, unknown>
  expiresAt: string
  serverNow: string
}

type RevealedCard = {
  index: number
  card: {
    id: string
    name: string
    seriesName: string
    imageUrl: string
    rarity: CardRarity
  }
}

type GameActionResult = {
  complete?: boolean
  correct?: boolean
  failed?: boolean
  timedOut?: boolean
  ignored?: boolean
  matched?: boolean
  attempts?: number
  moves?: number
  hint?: string
  hints?: string[]
  guesses?: string[]
  answer?: string
  seriesName?: string
  score?: number
  coinsAwarded?: number
  ticketsAwarded?: number
  round?: number
  challenge?: Record<string, unknown>
  revealed?: RevealedCard[]
  matchedIndices?: number[]
  error?: string
}

function formatRewardSummary(coins: number, tickets = 0) {
  const parts: string[] = []
  if (coins > 0) parts.push(`${coins} monedas`)
  if (tickets > 0) parts.push(`${tickets} tickets`)
  return parts.length > 0 ? parts.join(' + ') : '0 monedas'
}

function formatEarnedVsMax(earnedCoins: number, maxCoins: number, earnedTickets = 0, maxTickets = 0) {
  const parts: string[] = []
  if (maxCoins > 0 || earnedCoins > 0) parts.push(`${earnedCoins} / ${maxCoins} monedas`)
  if (maxTickets > 0 || earnedTickets > 0) parts.push(`${earnedTickets} / ${maxTickets} tickets`)
  return parts.length > 0 ? parts.join(' · ') : '0 monedas'
}

type GameDefinition = {
  code: GameCode
  title: string
  description: string
  instructions: string
  icon: typeof Gamepad2
}

const gameDefinitions: GameDefinition[] = [
  {
    code: 'guess_character',
    title: 'Adivina el personaje',
    description: 'Descubre quién es con cinco intentos y pistas progresivas.',
    instructions:
      'Observa la imagen ampliada e intenta adivinar el personaje en hasta 5 intentos. Cada fallo amplía el encuadre y desbloquea una pista progresiva (serie, inicial, longitud y patrón). Ganas hasta 120 monedas según tu rapidez.',
    icon: Eye,
  },
  {
    code: 'silhouette_express',
    title: 'Silueta Express',
    description: 'Tres rondas diarias en negativo. Cada acierto suma 20 monedas.',
    instructions:
      'Identifica a 3 personajes diarios mostrados en negativo, uno por ronda. Cada respuesta correcta suma 20 monedas (hasta 60 monedas en total).',
    icon: Sparkles,
  },
  {
    code: 'memory',
    title: 'Memorama',
    description: 'Completa el 4 × 3 en menos de 3 min. Hasta 50 monedas según movimientos.',
    instructions:
      'Encuentra las 6 parejas de cartas en el tablero de 4 × 3 antes de que termine el límite de 3 minutos. Cuantos menos movimientos necesites, mayor será tu recompensa; si el tiempo se agota, pierdes la partida diaria.',
    icon: Brain,
  },
  {
    code: 'series_trivia',
    title: 'Trivia de series',
    description: 'Cinco preguntas de series distintas para ganar monedas.',
    instructions:
      'Responde 5 preguntas consecutivas sobre personajes de 5 series diferentes eligiendo la serie correcta entre 4 opciones. Cada acierto suma 10 monedas (hasta 50 monedas).',
    icon: CircleHelp,
  },
]

const memoryRewardTiers = [
  { label: '≤ 8 movs', coins: 50 },
  { label: '9–10 movs', coins: 40 },
  { label: '11–13 movs', coins: 30 },
  { label: '14–16 movs', coins: 20 },
  { label: '17+ movs', coins: 10 },
] as const

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function getString(value: unknown) {
  return typeof value === 'string' ? value : ''
}

function getStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : []
}

function getRecordArray(value: unknown): Array<Record<string, unknown>> {
  return Array.isArray(value) ? value.filter(isRecord) : []
}

function getNumberArray(value: unknown): number[] {
  return Array.isArray(value)
    ? value.filter((item): item is number => typeof item === 'number' && Number.isInteger(item))
    : []
}

function formatCountdown(seconds: number) {
  const safe = Math.max(0, Math.floor(seconds))
  const mins = Math.floor(safe / 60)
  const secs = safe % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

function parseRevealedCards(value: unknown): RevealedCard[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    if (!isRecord(item) || !isRecord(item.card)) return []
    const card = item.card
    const rarity = parseRarity(card.rarity)
    if (
      typeof item.index !== 'number'
      || typeof card.id !== 'string'
      || typeof card.name !== 'string'
      || typeof card.seriesName !== 'string'
      || typeof card.imageUrl !== 'string'
      || rarity === null
    ) return []
    return [{
      index: item.index,
      card: {
        id: card.id,
        name: card.name,
        seriesName: card.seriesName,
        imageUrl: card.imageUrl,
        rarity,
      },
    }]
  })
}

function parseRarity(value: unknown): CardRarity | null {
  switch (value) {
    case 'common':
    case 'rare':
    case 'epic':
    case 'legendary':
    case 'mythic':
      return value
    default:
      return null
  }
}

function makeChallengeCard(imageUrl: string, label: string): TradingCardData {
  return {
    id: label,
    name: label,
    series_name: 'Reto',
    rarity: 'rare',
    image_url: imageUrl || null,
    is_untradeable: false,
  }
}

function makeMemoryCard(card: RevealedCard['card']): TradingCardData {
  return {
    id: card.id,
    name: card.name,
    series_name: card.seriesName,
    rarity: card.rarity,
    image_url: card.imageUrl,
    is_untradeable: false,
  }
}

function ProtectedChallengeCanvas({
  path,
  token,
  label,
}: {
  path: string
  token: string
  label: string
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [loadedPath, setLoadedPath] = useState('')
  const [errorMessage, setErrorMessage] = useState('')

  useEffect(() => {
    if (!path || !token) return
    const controller = new AbortController()
    let active = true

    const drawBlob = async () => {
      try {
        const blob = await apiBlobRequest(path, token, { signal: controller.signal })
        if (!active) return

        const canvas = canvasRef.current
        if (!canvas) return
        const context = canvas.getContext('2d')
        if (!context) return

        const bitmap = await createImageBitmap(blob)
        if (!active) {
          bitmap.close()
          return
        }
        canvas.width = bitmap.width
        canvas.height = bitmap.height
        context.clearRect(0, 0, bitmap.width, bitmap.height)
        context.drawImage(bitmap, 0, 0)
        bitmap.close()
        setErrorMessage('')
        setLoadedPath(path)
      } catch (err) {
        if (!active || controller.signal.aborted) return
        console.error('Unable to render protected challenge image.', err)
        setErrorMessage('No se pudo cargar la imagen del reto.')
        setLoadedPath(path)
      }
    }

    void drawBlob()
    return () => {
      active = false
      controller.abort()
    }
  }, [path, token])

  const isLoading = loadedPath !== path

  return (
    <article
      aria-label={label}
      className="relative isolate flex aspect-[2/3] w-full select-none flex-col overflow-hidden rounded-2xl border-2 border-black bg-[#0b0d13] shadow-[0_4px_0_#000,0_0_18px_rgba(125,211,252,0.22)]"
      data-trading-card
      draggable={false}
      onContextMenu={(event) => event.preventDefault()}
      onDragStart={(event) => event.preventDefault()}
      style={{ WebkitUserSelect: 'none', userSelect: 'none' }}
    >
      <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-[14px] border-2 border-sky-300 bg-[#121622]">
        <div className="h-1.5 w-full shrink-0 bg-sky-300" />
        <div className="relative min-h-0 flex-1 overflow-hidden bg-[#1a2030]">
          <canvas
            aria-label={label}
            className="pointer-events-none block h-full w-full select-none object-cover object-top"
            draggable={false}
            ref={canvasRef}
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 z-10 select-none"
            draggable={false}
            onContextMenu={(event) => event.preventDefault()}
            onDragStart={(event) => event.preventDefault()}
          />
          {isLoading && (
            <div className="absolute inset-0 z-20 grid place-items-center bg-[#121622]/90 text-violet-200">
              <LoaderCircle aria-hidden="true" className="h-7 w-7 animate-spin" />
            </div>
          )}
          {!isLoading && errorMessage && (
            <div className="absolute inset-0 z-20 grid place-items-center bg-[#121622]/95 p-3 text-center text-xs font-bold text-rose-200">
              {errorMessage}
            </div>
          )}
        </div>
      </div>
    </article>
  )
}

export function MinigamesPage() {
  const { session } = useAuth()
  const showToast = useToast()
  const { refresh: refreshHome } = useHomeData()
  const token = session?.access_token ?? ''
  const [progress, setProgress] = useState<ProgressResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [progressError, setProgressError] = useState('')
  const [selectedGame, setSelectedGame] = useState<GameCode | null>(null)
  const [activeSession, setActiveSession] = useState<GameSession | null>(null)
  const [challenge, setChallenge] = useState<Record<string, unknown> | null>(null)
  const [result, setResult] = useState<GameActionResult | null>(null)
  const [answer, setAnswer] = useState('')
  const [suggestions, setSuggestions] = useState<string[]>([])
  const [suggestionError, setSuggestionError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [starting, setStarting] = useState(false)

  // Guess Character persisted progress
  const [guessAttempts, setGuessAttempts] = useState(0)
  const [guessHints, setGuessHints] = useState<string[]>([])
  const [guessHistory, setGuessHistory] = useState<string[]>([])

  // Memory state + 3-minute countdown
  const [memoryFaces, setMemoryFaces] = useState<Record<number, RevealedCard['card']>>({})
  const [matchedIndices, setMatchedIndices] = useState<number[]>([])
  const [memoryMoves, setMemoryMoves] = useState(0)
  const [memoryLocked, setMemoryLocked] = useState(false)
  const [memoryRemainingSeconds, setMemoryRemainingSeconds] = useState<number | null>(null)
  const [clockOffsetMs, setClockOffsetMs] = useState(0)
  const timeoutSubmittedRef = useRef(false)

  const loadProgress = useCallback(async () => {
    setLoading(true)
    try {
      const data = await apiRequest<ProgressResponse>('/api/minigames', token)
      setProgress(data)
      setProgressError('')
    } catch (error) {
      console.error('Unable to load minigame progress.', error)
      const message = error instanceof Error ? error.message : 'No se pudo cargar el progreso.'
      setProgressError(message)
      showToast(message)
    } finally {
      setLoading(false)
    }
  }, [showToast, token])

  useEffect(() => {
    void Promise.resolve().then(loadProgress)
  }, [loadProgress])

  useEffect(() => {
    const query = answer.trim()
    if (
      query.length < 2
      || !token
      || (selectedGame !== 'guess_character' && selectedGame !== 'silhouette_express')
      || result?.complete
    ) {
      return
    }
    let active = true
    const timer = window.setTimeout(() => {
      void apiRequest<{ suggestions: string[] }>(
        `/api/minigames/search?q=${encodeURIComponent(query)}`,
        token,
      ).then((data) => {
        if (active) {
          setSuggestions(data.suggestions)
          setSuggestionError('')
        }
      }).catch((error: unknown) => {
        if (!active) return
        console.error('Unable to load character suggestions.', error)
        setSuggestions([])
        setSuggestionError('No se pudieron cargar sugerencias.')
      })
    }, 220)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [answer, result?.complete, selectedGame, token])

  const submitMemoryTimeout = useCallback(async (sessionId: string) => {
    if (timeoutSubmittedRef.current) return
    timeoutSubmittedRef.current = true
    setSubmitting(true)
    try {
      const next = await apiRequest<GameActionResult>(
        `/api/minigames/sessions/${sessionId}/answer`,
        token,
        {
          method: 'POST',
          body: JSON.stringify({ timeout: true }),
        },
      )
      setResult(next)
      if (typeof next.moves === 'number') setMemoryMoves(next.moves)
      showToast('¡Se acabó el tiempo! Partida terminada con 0 monedas.')
      await Promise.all([loadProgress(), refreshHome()])
    } catch (error) {
      console.error('Unable to close expired memory session.', error)
    } finally {
      setSubmitting(false)
    }
  }, [loadProgress, refreshHome, showToast, token])

  useEffect(() => {
    if (
      selectedGame !== 'memory'
      || !activeSession
      || result?.complete
    ) {
      return
    }
    const expiresAtMs = Date.parse(activeSession.expiresAt)
    if (!Number.isFinite(expiresAtMs)) return

    const updateTick = () => {
      const remaining = Math.max(0, Math.ceil((expiresAtMs - (Date.now() + clockOffsetMs)) / 1000))
      setMemoryRemainingSeconds(remaining)
      if (remaining === 0 && !timeoutSubmittedRef.current) {
        void submitMemoryTimeout(activeSession.sessionId)
      }
    }

    const timer = window.setInterval(updateTick, 250)
    return () => window.clearInterval(timer)
  }, [activeSession, clockOffsetMs, result?.complete, selectedGame, submitMemoryTimeout])

  const selectedDefinition = useMemo(
    () => gameDefinitions.find((game) => game.code === selectedGame) ?? null,
    [selectedGame],
  )

  const resetSessionUi = () => {
    setActiveSession(null)
    setChallenge(null)
    setResult(null)
    setAnswer('')
    setSuggestions([])
    setSuggestionError('')
    setGuessAttempts(0)
    setGuessHints([])
    setGuessHistory([])
    setMemoryFaces({})
    setMatchedIndices([])
    setMemoryMoves(0)
    setMemoryLocked(false)
    setMemoryRemainingSeconds(null)
    timeoutSubmittedRef.current = false
  }

  const enterGame = (code: GameCode) => {
    setSelectedGame(code)
    resetSessionUi()
  }

  const returnToLobby = () => {
    setSelectedGame(null)
    resetSessionUi()
    void loadProgress()
  }

  const startGame = async () => {
    if (!selectedGame) return
    setStarting(true)
    setResult(null)
    setAnswer('')
    timeoutSubmittedRef.current = false
    try {
      const started = await apiRequest<GameSession>(`/api/minigames/${selectedGame}/start`, token, {
        method: 'POST',
        body: JSON.stringify({}),
      })
      setActiveSession(started)
      const rounds = getRecordArray(started.publicState.rounds)
      const savedRound = typeof started.state.round === 'number' ? started.state.round : 0
      setChallenge(
        selectedGame === 'silhouette_express' || selectedGame === 'series_trivia'
          ? rounds[savedRound] ?? null
          : started.publicState,
      )

      setGuessAttempts(typeof started.state.attempts === 'number' ? started.state.attempts : 0)
      setGuessHints(getStringArray(started.state.hints))
      setGuessHistory(getStringArray(started.state.guesses))

      const savedMatched = parseRevealedCards(started.state.matchedCards)
      const savedFirst = parseRevealedCards(
        typeof started.state.firstIndex === 'number' && isRecord(started.state.firstCard)
          ? [{ index: started.state.firstIndex, card: started.state.firstCard }]
          : [],
      )
      const restoredFaces: Record<number, RevealedCard['card']> = {}
      for (const card of [...savedMatched, ...savedFirst]) restoredFaces[card.index] = card.card
      setMemoryFaces(restoredFaces)
      setMatchedIndices(getNumberArray(started.state.matched))
      setMemoryMoves(typeof started.state.moves === 'number' ? started.state.moves : 0)
      setMemoryLocked(false)

      const serverNowMs = Date.parse(started.serverNow)
      const expiresAtMs = Date.parse(started.expiresAt)
      const offset = Number.isFinite(serverNowMs) ? serverNowMs - Date.now() : 0
      setClockOffsetMs(offset)
      if (selectedGame === 'memory' && Number.isFinite(expiresAtMs)) {
        const remaining = Math.max(0, Math.ceil((expiresAtMs - (Date.now() + offset)) / 1000))
        setMemoryRemainingSeconds(remaining)
      } else {
        setMemoryRemainingSeconds(null)
      }
    } catch (error) {
      console.error('Unable to start minigame session.', error)
      showToast(error instanceof Error ? error.message : 'No se pudo iniciar el minijuego.')
    } finally {
      setStarting(false)
    }
  }

  const sendAnswer = async (value: string) => {
    if (!selectedGame || !activeSession || !value.trim()) return
    setSubmitting(true)
    try {
      const next = await apiRequest<GameActionResult>(
        `/api/minigames/sessions/${activeSession.sessionId}/answer`,
        token,
        {
          method: 'POST',
          body: JSON.stringify({ answer: value.trim() }),
        },
      )
      setAnswer('')
      setSuggestions([])
      setResult(next)
      if (typeof next.attempts === 'number') setGuessAttempts(next.attempts)
      if (Array.isArray(next.hints)) setGuessHints(next.hints)
      if (Array.isArray(next.guesses)) setGuessHistory(next.guesses)
      if (next.challenge) setChallenge(next.challenge)
      if (next.complete) {
        showToast(`Partida terminada: +${formatRewardSummary(next.coinsAwarded ?? 0, next.ticketsAwarded ?? 0)}.`)
        await Promise.all([loadProgress(), refreshHome()])
      }
    } catch (error) {
      console.error('Unable to submit minigame answer.', error)
      showToast(error instanceof Error ? error.message : 'No se pudo enviar la respuesta.')
    } finally {
      setSubmitting(false)
    }
  }

  const submitAnswer = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    await sendAnswer(answer)
  }

  const changeAnswer = (value: string) => {
    setAnswer(value)
    if (value.trim().length < 2) {
      setSuggestions([])
      setSuggestionError('')
    }
  }

  const chooseSuggestion = (value: string) => {
    setAnswer(value)
    setSuggestions([])
    setSuggestionError('')
  }

  const flipMemoryCard = async (index: number) => {
    if (
      !activeSession
      || submitting
      || memoryLocked
      || matchedIndices.includes(index)
      || result?.complete
    ) return
    setSubmitting(true)
    try {
      const next = await apiRequest<GameActionResult>(
        `/api/minigames/sessions/${activeSession.sessionId}/answer`,
        token,
        {
          method: 'POST',
          body: JSON.stringify({ index }),
        },
      )
      if (typeof next.moves === 'number') setMemoryMoves(next.moves)
      if (next.timedOut) {
        setResult(next)
        showToast('¡Se acabó el tiempo! Partida terminada con 0 monedas.')
        await Promise.all([loadProgress(), refreshHome()])
        return
      }

      const revealed = parseRevealedCards(next.revealed)
      if (revealed.length > 0) {
        setMemoryFaces((current) => {
          const updated = { ...current }
          for (const item of revealed) updated[item.index] = item.card
          return updated
        })
      }
      if (next.matchedIndices) setMatchedIndices(next.matchedIndices)
      if (revealed.length === 2 && !next.matched && !next.complete) {
        setMemoryLocked(true)
        window.setTimeout(() => {
          setMemoryFaces((current) => {
            const updated = { ...current }
            for (const item of revealed) delete updated[item.index]
            return updated
          })
          setMemoryLocked(false)
        }, 850)
      }
      if (next.complete) {
        setResult(next)
        showToast(`Memorama terminado: +${formatRewardSummary(next.coinsAwarded ?? 0, next.ticketsAwarded ?? 0)}.`)
        await Promise.all([loadProgress(), refreshHome()])
      }
    } catch (error) {
      console.error('Unable to flip memory card.', error)
      showToast(error instanceof Error ? error.message : 'No se pudo voltear la carta.')
    } finally {
      setSubmitting(false)
    }
  }

  const gameProgress = selectedGame
    ? progress?.games.find((game) => game.code === selectedGame)
    : null
  const dailyChallengeUsed = Boolean(gameProgress && gameProgress.plays > 0)
  const capped = Boolean(gameProgress && gameProgress.remainingCoins <= 0)
  const savedRoundNumber = activeSession && typeof activeSession.state.round === 'number'
    ? activeSession.state.round + 1
    : 1
  const currentRound = challenge && typeof challenge.round === 'number'
    ? challenge.round
    : result?.round ?? savedRoundNumber
  const cardCount = activeSession && typeof activeSession.publicState.cardCount === 'number'
    ? activeSession.publicState.cardCount
    : 12

  if (loading && !progress) {
    return (
      <div className="grid min-h-[50vh] place-items-center text-xs font-black uppercase tracking-wider text-muted">
        <span className="inline-flex items-center gap-2">
          <LoaderCircle aria-hidden="true" className="h-5 w-5 animate-spin text-violet-200" />
          Cargando minijuegos...
        </span>
      </div>
    )
  }

  if (!progress) {
    return (
      <div className="mx-auto max-w-2xl border-2 border-rose-950 bg-rose-950/40 p-5 text-sm text-rose-100">
        <p>{progressError || 'No se pudo cargar el progreso de minijuegos.'}</p>
        <button
          className="mt-3 min-h-10 border-2 border-black bg-panel px-3 text-xs font-bold text-white"
          onClick={() => void loadProgress()}
          type="button"
        >
          Reintentar
        </button>
      </div>
    )
  }

  if (!selectedGame) {
    return (
      <div className="mx-auto w-full max-w-6xl">
        <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-violet-200">
              <Gamepad2 aria-hidden="true" className="h-4 w-4" />
              Juega y gana
            </p>
            <h1 className="mt-1 font-display text-3xl font-black uppercase sm:text-4xl">Minijuegos</h1>
          </div>
          <div className="border-2 border-black bg-panel px-4 py-3 text-right shadow-[0_4px_0_#000]">
            <p className="text-[9px] font-black uppercase tracking-wider text-muted">Recompensas ganadas hoy</p>
            <p className="mt-1 text-xl font-black tabular-nums text-amber-200">
              {progress?.coinsEarned ?? 0}
              <span className="ml-1 text-xs text-muted">/ {progress?.dailyCoinLimit ?? 300} monedas</span>
            </p>
            {(progress?.dailyTicketLimit ?? 0) > 0 && (
              <p className="mt-0.5 text-xs font-black tabular-nums text-violet-200">
                {progress?.ticketsEarned ?? 0} / {progress?.dailyTicketLimit ?? 0} tickets
              </p>
            )}
          </div>
        </header>

        <div className="grid gap-4 sm:grid-cols-2">
          {gameDefinitions.map((game) => {
            const Icon = game.icon
            const item = progress?.games.find((entry) => entry.code === game.code)
            const playedToday = (item?.plays ?? 0) > 0
            const isActive = item?.isActive ?? true
            return (
              <article
                className="flex min-w-0 flex-col border-2 border-black bg-panel p-4 shadow-[0_5px_0_#000] sm:p-5"
                key={game.code}
              >
                <div className="flex items-start gap-3">
                  <span className="grid h-11 w-11 shrink-0 place-items-center border-2 border-black bg-violet-300 text-ink">
                    <Icon aria-hidden="true" className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="font-display text-lg font-black uppercase">{item?.title ?? game.title}</h2>
                      <span
                        className={`rounded-lg border-2 border-black px-2 py-0.5 text-[9px] font-black uppercase ${
                          !isActive
                            ? 'bg-rose-300 text-ink'
                            : playedToday
                              ? 'bg-emerald-300 text-ink'
                              : 'bg-[#0b0d13] text-violet-200'
                        }`}
                      >
                        {!isActive ? 'Desactivado' : playedToday ? 'Jugado hoy' : '1 partida diaria'}
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-5 text-muted">{item?.description ?? game.description}</p>
                  </div>
                </div>
                <div className="mt-5 flex items-center justify-between border-t-2 border-black pt-3 text-[10px] font-bold">
                  <span className="text-muted">Hoy</span>
                  <span className="text-amber-200">
                    {formatEarnedVsMax(
                      item?.coinsEarned ?? 0,
                      item?.maxCoins ?? 0,
                      item?.ticketsEarned ?? 0,
                      item?.maxTickets ?? 0,
                    )}
                  </span>
                </div>
                <button
                  className="mt-4 min-h-11 border-2 border-black bg-violet-300 px-4 text-xs font-black uppercase text-ink shadow-[0_3px_0_#000] transition hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-45"
                  disabled={!isActive}
                  onClick={() => enterGame(game.code)}
                  type="button"
                >
                  {!isActive ? 'No disponible' : playedToday ? 'Partida diaria completada' : 'Entrar al juego'}
                </button>
              </article>
            )
          })}
        </div>
        <p className="mt-5 text-center text-[10px] leading-5 text-muted">
          Una partida diaria por cada minijuego con retos distintos cada día. El servidor valida cada jugada para evitar trampas.
        </p>
      </div>
    )
  }

  const currentRoundPayload = challenge ?? {}
  const currentQuestion = getString(currentRoundPayload.question)
  const choices = Array.isArray(currentRoundPayload.choices)
    ? currentRoundPayload.choices.filter((choice): choice is string => typeof choice === 'string')
    : []
  const isComplete = result?.complete === true
  const isTimedOut = result?.timedOut === true

  const protectedImagePath = activeSession && !isComplete
    ? selectedGame === 'guess_character'
      ? `/api/minigames/sessions/${activeSession.sessionId}/image?attempt=${guessAttempts}`
      : selectedGame === 'silhouette_express' || selectedGame === 'series_trivia'
        ? `/api/minigames/sessions/${activeSession.sessionId}/image?round=${currentRound}`
        : ''
    : ''

  return (
    <div className="mx-auto w-full max-w-5xl">
      <button
        className="mb-5 inline-flex min-h-9 items-center gap-2 text-xs font-black uppercase text-muted transition hover:text-white"
        onClick={returnToLobby}
        type="button"
      >
        <ArrowLeft aria-hidden="true" className="h-4 w-4" />
        Volver al lobby
      </button>

      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-violet-200">Modo de juego</p>
          <h1 className="mt-1 font-display text-2xl font-black uppercase sm:text-3xl">
            {selectedDefinition?.title}
          </h1>
        </div>
        {gameProgress && (
          <p className="border-2 border-black bg-panel px-3 py-2 text-[10px] font-black text-amber-200">
            {formatEarnedVsMax(
              gameProgress.coinsEarned,
              gameProgress.maxCoins,
              gameProgress.ticketsEarned ?? 0,
              gameProgress.maxTickets ?? 0,
            )}{' '}
            hoy
          </p>
        )}
      </header>

      {!activeSession ? (
        <section className="mx-auto max-w-2xl border-2 border-black bg-panel p-5 shadow-[0_5px_0_#000] sm:p-8">
          <p className="text-[10px] font-black uppercase tracking-[0.18em] text-violet-200">
            Cómo se juega
          </p>
          <p className="mt-2 text-sm leading-6 text-white/85">
            {gameProgress?.description ?? selectedDefinition?.instructions}
          </p>
          {selectedGame === 'memory' && (
            <div className="mt-4 rounded-xl border-2 border-black bg-[#0b0d13] p-3">
              <p className="text-[10px] font-black uppercase tracking-wider text-violet-200">
                Parejas: {gameProgress?.pairsCount ?? 6} · Límite:{' '}
                {formatCountdown(
                  gameProgress?.timeLimitSeconds && gameProgress.timeLimitSeconds > 0
                    ? gameProgress.timeLimitSeconds
                    : 180,
                )}
              </p>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-5">
                {memoryRewardTiers.map((tier) => (
                  <div className="rounded-lg border border-black bg-[#121622] px-2 py-1.5 text-center" key={tier.label}>
                    <p className="text-[10px] font-bold text-muted">{tier.label}</p>
                    <p className="text-xs font-black text-amber-200">{tier.coins}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
          <button
            className="mt-6 min-h-12 w-full border-2 border-black bg-violet-300 px-4 text-xs font-black uppercase text-ink shadow-[0_3px_0_#000] transition hover:bg-violet-200 disabled:cursor-not-allowed disabled:opacity-40"
            disabled={starting || capped || dailyChallengeUsed}
            onClick={() => void startGame()}
            type="button"
          >
            {starting
              ? 'Preparando partida...'
              : dailyChallengeUsed
                ? 'Partida diaria completada'
                : capped
                  ? 'Límite diario alcanzado'
                  : 'Jugar'}
          </button>
        </section>
      ) : (
        <section className="grid gap-5 border-2 border-black bg-panel p-4 shadow-[0_5px_0_#000] sm:p-6">
          {selectedGame === 'guess_character' && (
            <div className="grid justify-items-center gap-4">
              {!isComplete && protectedImagePath && (
                <div className="w-full max-w-[220px]">
                  <ProtectedChallengeCanvas
                    label="Personaje misterioso"
                    path={protectedImagePath}
                    token={token}
                  />
                </div>
              )}
              <p className="text-xs font-black uppercase text-violet-200">
                Intento {Math.min(guessAttempts + 1, Number(activeSession.publicState.attemptLimit ?? gameProgress?.attemptsLimit ?? 5))} de{' '}
                {Number(activeSession.publicState.attemptLimit ?? gameProgress?.attemptsLimit ?? 5)}
              </p>
              {!isComplete && (
                <AnswerForm
                  answer={answer}
                  disabled={submitting}
                  error={suggestionError}
                  onAnswerChange={changeAnswer}
                  onSelectSuggestion={chooseSuggestion}
                  onSubmit={(event) => void submitAnswer(event)}
                  suggestions={suggestions}
                />
              )}
              {guessHints.length > 0 && !isComplete && (
                <div className="grid w-full max-w-lg gap-2">
                  {guessHints.map((hintItem, idx) => (
                    <p
                      className="border-2 border-black bg-[#0e1119] px-4 py-2.5 text-center text-xs font-bold text-amber-100 sm:text-sm"
                      key={`${idx}-${hintItem}`}
                    >
                      <span className="mr-2 text-[10px] font-black uppercase text-violet-200">
                        Pista {idx + 1}:
                      </span>
                      {hintItem}
                    </p>
                  ))}
                </div>
              )}
              {guessHistory.length > 0 && !isComplete && (
                <div className="flex flex-wrap justify-center gap-1.5">
                  {guessHistory.map((item, idx) => (
                    <span
                      className="rounded-lg border border-black bg-[#0b0d13] px-2.5 py-1 text-[10px] font-bold text-rose-200 line-through"
                      key={`${idx}-${item}`}
                    >
                      {item}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {selectedGame === 'silhouette_express' && (
            <div className="grid justify-items-center gap-4">
              {!isComplete && (
                <>
                  <p className="text-xs font-black uppercase text-violet-200">
                    Ronda {currentRound} de{' '}
                    {Array.isArray(activeSession.publicState.rounds)
                      ? activeSession.publicState.rounds.length
                      : (gameProgress?.roundsCount ?? 3)}
                  </p>
                  {protectedImagePath && (
                    <div className="w-full max-w-[220px]">
                      <ProtectedChallengeCanvas
                        label="Silueta en negativo"
                        path={protectedImagePath}
                        token={token}
                      />
                    </div>
                  )}
                  <AnswerForm
                    answer={answer}
                    disabled={submitting}
                    error={suggestionError}
                    onAnswerChange={changeAnswer}
                    onSelectSuggestion={chooseSuggestion}
                    onSubmit={(event) => void submitAnswer(event)}
                    suggestions={suggestions}
                  />
                </>
              )}
              {result && (
                <p className="text-sm font-bold text-white">
                  {result.correct ? '¡Correcto!' : `La respuesta era ${result.answer ?? 'otra carta'}.`}
                  {!isComplete && ` · Puntos: ${result.score ?? 0}`}
                </p>
              )}
            </div>
          )}

          {selectedGame === 'series_trivia' && (
            <div className="grid justify-items-center gap-4">
              {!isComplete && (
                <>
                  <p className="text-xs font-black uppercase text-violet-200">
                    Pregunta {currentRound} de{' '}
                    {Array.isArray(activeSession.publicState.rounds)
                      ? activeSession.publicState.rounds.length
                      : (gameProgress?.roundsCount ?? 5)}
                  </p>
                  {protectedImagePath && (
                    <div className="w-full max-w-[190px]">
                      <ProtectedChallengeCanvas
                        label="Personaje de trivia"
                        path={protectedImagePath}
                        token={token}
                      />
                    </div>
                  )}
                  <h2 className="text-center text-base font-black">{currentQuestion}</h2>
                  <div className="grid w-full max-w-xl gap-2 sm:grid-cols-2">
                    {choices.map((choice) => (
                      <button
                        className="min-h-12 border-2 border-black bg-[#0e1119] px-3 text-left text-xs font-bold text-white transition hover:bg-violet-300 hover:text-ink disabled:opacity-50"
                        disabled={submitting}
                        key={choice}
                        onClick={() => {
                          setAnswer(choice)
                          void sendAnswer(choice)
                        }}
                        type="button"
                      >
                        {choice}
                      </button>
                    ))}
                  </div>
                </>
              )}
              {result && (
                <p className="text-sm font-bold text-white">
                  {result.correct ? '¡Correcto!' : `La respuesta correcta era ${result.answer ?? 'otra serie'}.`}
                  {!isComplete && ` · Puntos: ${result.score ?? 0}`}
                </p>
              )}
            </div>
          )}

          {selectedGame === 'memory' && (
            <div className="grid justify-items-center gap-4">
              <div className="flex w-full max-w-lg flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-black bg-[#0b0d13] px-3.5 py-2.5 text-xs font-black uppercase">
                <span className="text-violet-200">
                  Parejas: {matchedIndices.length / 2} / {Math.max(1, cardCount / 2)}
                </span>
                <span className="text-white tabular-nums">
                  Movimientos: {memoryMoves}
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 tabular-nums ${
                    (memoryRemainingSeconds ?? 180) <= 15
                      ? 'text-rose-300'
                      : (memoryRemainingSeconds ?? 180) <= 30
                        ? 'text-amber-200'
                        : 'text-emerald-200'
                  }`}
                >
                  <Clock aria-hidden="true" className="h-3.5 w-3.5" />
                  {formatCountdown(memoryRemainingSeconds ?? 180)}
                </span>
              </div>
              {!isComplete && (
                <div className="grid w-full max-w-lg grid-cols-4 gap-2 sm:gap-2.5">
                  {Array.from({ length: cardCount }, (_, index) => {
                    const card = memoryFaces[index]
                    const matched = matchedIndices.includes(index)
                    return (
                      <button
                        aria-label={card ? `Carta revelada: ${card.name}` : `Voltear carta ${index + 1}`}
                        className="min-w-0 rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-violet-200 disabled:cursor-default"
                        disabled={submitting || memoryLocked || matched}
                        key={index}
                        onClick={() => void flipMemoryCard(index)}
                        type="button"
                      >
                        <TradingCard
                          card={card
                            ? makeMemoryCard(card)
                            : makeChallengeCard('', `Carta ${index + 1}`)}
                          compact
                          display={card ? 'image' : 'back'}
                        />
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          {isComplete && (
            <div className="grid justify-items-center gap-3 border-t-2 border-black pt-5 text-center">
              <p
                className={`font-display text-xl font-black uppercase ${
                  isTimedOut || result.failed ? 'text-rose-300' : 'text-emerald-200'
                }`}
              >
                {isTimedOut
                  ? '¡Tiempo agotado!'
                  : result.correct
                    ? '¡Reto completado!'
                    : 'Partida completada'}
              </p>
              {isTimedOut && (
                <p className="text-xs text-muted">
                  Se acabaron los 3 minutos. Movimientos realizados: <strong className="text-white">{result.moves ?? memoryMoves}</strong>
                </p>
              )}
              {selectedGame === 'memory' && !isTimedOut && (
                <p className="text-xs text-muted">
                  Tablero completado en <strong className="text-white">{result.moves ?? memoryMoves}</strong> movimientos.
                </p>
              )}
              {selectedGame === 'guess_character' && result.answer && (
                <p className="text-sm text-muted">
                  Respuesta: <strong className="text-white">{result.answer}</strong>
                  {result.seriesName ? ` (${result.seriesName})` : ''}
                </p>
              )}
              {(typeof result.coinsAwarded === 'number' || typeof result.ticketsAwarded === 'number') && (
                <p className="text-sm font-black text-amber-200">
                  +{formatRewardSummary(result.coinsAwarded ?? 0, result.ticketsAwarded ?? 0)}
                </p>
              )}
              <button
                className="mt-2 inline-flex min-h-10 items-center gap-2 border-2 border-black bg-violet-300 px-4 text-xs font-black uppercase text-ink"
                onClick={returnToLobby}
                type="button"
              >
                <RotateCcw aria-hidden="true" className="h-4 w-4" />
                Volver a juegos
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  )
}

function AnswerForm({
  answer,
  disabled,
  error,
  suggestions,
  onAnswerChange,
  onSelectSuggestion,
  onSubmit,
}: {
  answer: string
  disabled: boolean
  error: string
  suggestions: string[]
  onAnswerChange: (value: string) => void
  onSelectSuggestion: (value: string) => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
}) {
  return (
    <form className="relative w-full max-w-lg" onSubmit={onSubmit}>
      <label className="block text-left text-[10px] font-black uppercase tracking-wider text-muted">
        Tu respuesta
        <input
          autoComplete="off"
          className="mt-2 min-h-12 w-full min-w-0 border-2 border-black bg-[#0b0d13] px-3 text-sm font-bold normal-case text-white outline-none placeholder:text-muted focus:border-violet-300"
          maxLength={100}
          onChange={(event) => onAnswerChange(event.target.value)}
          placeholder="Escribe el nombre..."
          value={answer}
        />
      </label>
      {error && <p className="mt-1 text-[10px] text-rose-200">{error}</p>}
      {suggestions.length > 0 && (
        <ul className="absolute inset-x-0 top-full z-20 mt-1 border-2 border-black bg-[#10131d] shadow-[0_4px_0_#000]">
          {suggestions.map((suggestion) => (
            <li key={suggestion}>
              <button
                className="min-h-10 w-full px-3 text-left text-xs font-bold text-white hover:bg-violet-300 hover:text-ink"
                onClick={() => onSelectSuggestion(suggestion)}
                type="button"
              >
                {suggestion}
              </button>
            </li>
          ))}
        </ul>
      )}
      <button
        className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 border-2 border-black bg-violet-300 px-4 text-xs font-black uppercase text-ink disabled:opacity-45"
        disabled={disabled || answer.trim().length === 0}
        type="submit"
      >
        {disabled
          ? <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
          : <Send aria-hidden="true" className="h-4 w-4" />}
        Comprobar
      </button>
    </form>
  )
}
