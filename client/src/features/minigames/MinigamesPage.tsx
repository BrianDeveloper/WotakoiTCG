import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  ArrowLeft,
  Brain,
  CircleHelp,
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
import { apiRequest } from '../../lib/api'
import { useHomeData } from '../home/useHomeData'

type GameCode = 'guess_character' | 'silhouette_express' | 'memory' | 'series_trivia'

type GameProgress = {
  code: GameCode
  title: string
  maxCoins: number
  plays: number
  coinsEarned: number
  completedAt: string | null
  remainingCoins: number
}

type ProgressResponse = {
  games: GameProgress[]
  coinsEarned: number
  dailyCoinLimit: number
  resetAt: string
}

type GameSession = {
  sessionId: string
  publicState: Record<string, unknown>
  state: Record<string, unknown>
  isPractice: boolean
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
  ignored?: boolean
  matched?: boolean
  attempts?: number
  hint?: string
  answer?: string
  score?: number
  coinsAwarded?: number
  practice?: boolean
  round?: number
  challenge?: Record<string, unknown>
  revealed?: RevealedCard[]
  matchedIndices?: number[]
  error?: string
}

type GameDefinition = {
  code: GameCode
  title: string
  description: string
  icon: typeof Gamepad2
}

const gameDefinitions: GameDefinition[] = [
  {
    code: 'guess_character',
    title: 'Adivina el personaje',
    description: 'Descubre quién es con cinco intentos y pistas progresivas.',
    icon: Eye,
  },
  {
    code: 'silhouette_express',
    title: 'Silueta Express',
    description: 'Tres rondas rápidas. Cada acierto suma veinte monedas.',
    icon: Sparkles,
  },
  {
    code: 'memory',
    title: 'Memorama',
    description: 'Encuentra las seis parejas en un tablero de 4 × 3.',
    icon: Brain,
  },
  {
    code: 'series_trivia',
    title: 'Trivia de series',
    description: 'Responde cinco preguntas para ganar monedas.',
    icon: CircleHelp,
  },
]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function getString(value: unknown) {
  return typeof value === 'string' ? value : ''
}

function getRecordArray(value: unknown): Array<Record<string, unknown>> {
  return Array.isArray(value) ? value.filter(isRecord) : []
}

function getNumberArray(value: unknown): number[] {
  return Array.isArray(value)
    ? value.filter((item): item is number => typeof item === 'number' && Number.isInteger(item))
    : []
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
  const [memoryFaces, setMemoryFaces] = useState<Record<number, RevealedCard['card']>>({})
  const [matchedIndices, setMatchedIndices] = useState<number[]>([])
  const [memoryLocked, setMemoryLocked] = useState(false)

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

  const selectedDefinition = useMemo(
    () => gameDefinitions.find((game) => game.code === selectedGame) ?? null,
    [selectedGame],
  )

  const enterGame = (code: GameCode) => {
    setSelectedGame(code)
    setActiveSession(null)
    setChallenge(null)
    setResult(null)
    setAnswer('')
    setSuggestions([])
    setMemoryFaces({})
    setMatchedIndices([])
    setMemoryLocked(false)
  }

  const returnToLobby = () => {
    setSelectedGame(null)
    setActiveSession(null)
    setChallenge(null)
    setResult(null)
    setAnswer('')
    setSuggestions([])
    setMemoryFaces({})
    setMatchedIndices([])
    setMemoryLocked(false)
    void loadProgress()
  }

  const startGame = async (practice = false) => {
    if (!selectedGame) return
    setStarting(true)
    setResult(null)
    setAnswer('')
    try {
      const started = await apiRequest<GameSession>(`/api/minigames/${selectedGame}/start`, token, {
        method: 'POST',
        body: JSON.stringify({ practice }),
      })
      setActiveSession(started)
      const rounds = getRecordArray(started.publicState.rounds)
      setChallenge(
        selectedGame === 'silhouette_express' || selectedGame === 'series_trivia'
          ? rounds[0] ?? null
          : started.publicState,
      )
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
      setMemoryLocked(false)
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
      if (next.challenge) setChallenge(next.challenge)
      if (next.complete) {
        showToast(
          activeSession.isPractice
            ? 'Práctica terminada: no se entregaron monedas.'
            : `Partida terminada: +${next.coinsAwarded ?? 0} monedas.`,
        )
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
    if (!activeSession || submitting || memoryLocked || matchedIndices.includes(index)) return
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
      const revealed = parseRevealedCards(next.revealed)
      if (revealed.length > 0) {
        setMemoryFaces((current) => {
          const updated = { ...current }
          for (const item of revealed) updated[item.index] = item.card
          return updated
        })
      }
      if (next.matchedIndices) setMatchedIndices(next.matchedIndices)
      if (revealed.length === 2 && !next.matched) {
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
        showToast(`Memorama terminado: +${next.coinsAwarded ?? 0} monedas.`)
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
  const dailyChallengeUsed = Boolean(
    gameProgress
    && (selectedGame === 'guess_character' || selectedGame === 'memory')
    && gameProgress.plays > 0,
  )
  const capped = Boolean(gameProgress && gameProgress.remainingCoins <= 0)
  const currentRound = challenge && typeof challenge.round === 'number'
    ? challenge.round
    : result?.round ?? 1
  const imageUrl = challenge ? getString(challenge.imageUrl) : ''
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
            <p className="text-[9px] font-black uppercase tracking-wider text-muted">Monedas ganadas hoy</p>
            <p className="mt-1 text-xl font-black tabular-nums text-amber-200">
              {progress?.coinsEarned ?? 0}
              <span className="ml-1 text-xs text-muted">/ {progress?.dailyCoinLimit ?? 300}</span>
            </p>
          </div>
        </header>

        <div className="grid gap-4 sm:grid-cols-2">
          {gameDefinitions.map((game) => {
            const Icon = game.icon
            const item = progress?.games.find((entry) => entry.code === game.code)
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
                    <h2 className="font-display text-lg font-black uppercase">{game.title}</h2>
                    <p className="mt-1 text-xs leading-5 text-muted">{game.description}</p>
                  </div>
                </div>
                <div className="mt-5 flex items-center justify-between border-t-2 border-black pt-3 text-[10px] font-bold">
                  <span className="text-muted">Hoy</span>
                  <span className="text-amber-200">
                    {item?.coinsEarned ?? 0} / {item?.maxCoins ?? 0} monedas
                  </span>
                </div>
                <button
                  className="mt-4 min-h-11 border-2 border-black bg-violet-300 px-4 text-xs font-black uppercase text-ink shadow-[0_3px_0_#000] transition hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-45"
                  onClick={() => enterGame(game.code)}
                  type="button"
                >
                  Entrar al juego
                </button>
              </article>
            )
          })}
        </div>
        <p className="mt-5 text-center text-[10px] leading-5 text-muted">
          Las recompensas las valida el servidor. El límite es de 300 monedas por día.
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
            {gameProgress.coinsEarned} / {gameProgress.maxCoins} monedas hoy
          </p>
        )}
      </header>

      {!activeSession ? (
        <section className="mx-auto max-w-2xl border-2 border-black bg-panel p-5 shadow-[0_5px_0_#000] sm:p-8">
          <p className="text-sm leading-6 text-muted">{selectedDefinition?.description}</p>
          {selectedGame === 'guess_character' ? (
            <div className="mt-6 grid gap-3 sm:grid-cols-2">
              <button
                className="min-h-12 border-2 border-black bg-violet-300 px-4 text-xs font-black uppercase text-ink shadow-[0_3px_0_#000] disabled:opacity-40"
                disabled={starting || dailyChallengeUsed}
                onClick={() => void startGame(false)}
                type="button"
              >
                {starting ? 'Preparando...' : dailyChallengeUsed ? 'Reto diario completado' : 'Jugar reto diario'}
              </button>
              <button
                className="min-h-12 border-2 border-black bg-panel px-4 text-xs font-black uppercase text-white shadow-[0_3px_0_#000] disabled:opacity-40"
                disabled={starting}
                onClick={() => void startGame(true)}
                type="button"
              >
                Modo práctica · 0 monedas
              </button>
            </div>
          ) : (
            <button
              className="mt-6 min-h-12 w-full border-2 border-black bg-violet-300 px-4 text-xs font-black uppercase text-ink shadow-[0_3px_0_#000] disabled:opacity-40"
              disabled={starting || capped || dailyChallengeUsed}
              onClick={() => void startGame()}
              type="button"
            >
              {starting
                ? 'Preparando partida...'
                : dailyChallengeUsed
                  ? 'Recompensa diaria obtenida'
                  : capped
                    ? 'Límite diario alcanzado'
                    : 'Comenzar'}
            </button>
          )}
        </section>
      ) : (
        <section className="grid gap-5 border-2 border-black bg-panel p-4 shadow-[0_5px_0_#000] sm:p-6">
          {selectedGame === 'guess_character' && (
            <div className="grid justify-items-center gap-4">
              <div className="w-full max-w-[220px] overflow-hidden">
                <TradingCard
                  card={makeChallengeCard(imageUrl, 'Personaje misterioso')}
                  display="image"
                  imageZoom={([4.5, 3.65, 2.8, 1.95, 1.15][Math.min(result?.attempts ?? 0, 4)])}
                />
              </div>
              <p className="text-xs font-black uppercase text-violet-200">
                Intento {(result?.attempts ?? 0) + 1} de 5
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
              {result?.hint && !isComplete && (
                <p className="w-full max-w-lg border-2 border-black bg-[#0e1119] px-4 py-3 text-center text-sm font-bold text-amber-100">
                  {result.hint}
                </p>
              )}
            </div>
          )}

          {selectedGame === 'silhouette_express' && (
            <div className="grid justify-items-center gap-4">
              {!isComplete && (
                <>
                  <p className="text-xs font-black uppercase text-violet-200">Ronda {currentRound} de 3</p>
                  <div className="w-full max-w-[220px]">
                    <TradingCard
                      card={makeChallengeCard(imageUrl, 'Silueta misteriosa')}
                      display="image"
                      imageEffect="silhouette"
                    />
                  </div>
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
                  <p className="text-xs font-black uppercase text-violet-200">Pregunta {currentRound} de 5</p>
                  {imageUrl && (
                    <div className="w-full max-w-[190px]">
                      <TradingCard
                        card={makeChallengeCard(imageUrl, 'Personaje de trivia')}
                        display="image"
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
              <p className="text-xs font-black uppercase text-violet-200">
                Parejas encontradas: {matchedIndices.length / 2} de 6
              </p>
              {!isComplete && (
                <div className="grid w-full max-w-2xl grid-cols-4 gap-2 sm:gap-3">
                  {Array.from({ length: cardCount }, (_, index) => {
                    const card = memoryFaces[index]
                    const matched = matchedIndices.includes(index)
                    return (
                      <button
                        aria-label={card ? `Carta revelada: ${card.name}` : `Voltear carta ${index + 1}`}
                        className="min-w-0 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-violet-200 disabled:cursor-default"
                        disabled={submitting || memoryLocked || matched}
                        key={index}
                        onClick={() => void flipMemoryCard(index)}
                        type="button"
                      >
                        <TradingCard
                          card={card
                            ? makeMemoryCard(card)
                            : makeChallengeCard('', `Carta ${index + 1}`)}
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
              <p className="font-display text-xl font-black uppercase text-emerald-200">
                {result.correct ? '¡Reto completado!' : 'Partida completada'}
              </p>
              {selectedGame === 'guess_character' && result.answer && (
                <p className="text-sm text-muted">Respuesta: <strong className="text-white">{result.answer}</strong></p>
              )}
              {typeof result.coinsAwarded === 'number' && (
                <p className="text-sm font-black text-amber-200">
                  {activeSession.isPractice ? 'Práctica: 0 monedas' : `+${result.coinsAwarded} monedas`}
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
        <ul className="absolute inset-x-0 top-full z-10 mt-1 border-2 border-black bg-[#10131d] shadow-[0_4px_0_#000]">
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
