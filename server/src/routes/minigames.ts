import { randomInt } from 'node:crypto'
import { Router, type Response } from 'express'
import sharp from 'sharp'
import { z } from 'zod'
import { requireUser } from '../middleware/requireUser.js'
import { supabaseAdmin } from '../lib/supabaseAdmin.js'

const gameCodes = ['guess_character', 'silhouette_express', 'memory', 'series_trivia'] as const
type GameCode = (typeof gameCodes)[number]
const gameCodeSchema = z.enum(gameCodes)
const cardSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  series_name: z.string().min(1),
  image_url: z.string().url(),
  rarity: z.enum(['common', 'rare', 'epic', 'legendary', 'mythic']),
})
const sessionSchema = z.object({
  sessionId: z.string().uuid(),
  publicState: z.record(z.string(), z.unknown()),
  state: z.record(z.string(), z.unknown()),
  expiresAt: z.string(),
  serverNow: z.string(),
})
const answerSchema = z.union([
  z.object({ answer: z.string().trim().min(1).max(100) }).strict(),
  z.object({ index: z.number().int().min(0).max(23) }).strict(),
  z.object({ timeout: z.literal(true) }).strict(),
])
const progressSchema = z.object({
  game_code: gameCodeSchema,
  plays: z.number().int(),
  coins_earned: z.number().int(),
  tickets_earned: z.number().int().default(0),
  completed_at: z.string().nullable(),
})

type MinigameConfigRow = {
  game_code: GameCode
  title: string
  description: string
  reward_type: 'tickets' | 'coins' | 'both'
  reward_tickets: number
  reward_coins: number
  rounds_count: number
  time_limit_seconds: number
  attempts_limit: number
  pairs_count: number
  is_active: boolean
}

type MinigameCard = z.infer<typeof cardSchema>

const processedImageCache = new Map<string, Buffer>()
const MAX_IMAGE_CACHE_ENTRIES = 60
const MAX_SOURCE_IMAGE_BYTES = 12 * 1024 * 1024

function cacheProcessedImage(key: string, buffer: Buffer) {
  if (processedImageCache.size >= MAX_IMAGE_CACHE_ENTRIES) {
    const oldestKey = processedImageCache.keys().next().value
    if (oldestKey) processedImageCache.delete(oldestKey)
  }
  processedImageCache.set(key, buffer)
}

async function fetchSourceImageBuffer(imageUrl: string): Promise<Buffer> {
  const parsedUrl = new URL(imageUrl)
  if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
    throw new Error('Unsupported image protocol.')
  }
  const upstream = await fetch(parsedUrl.toString(), {
    signal: AbortSignal.timeout(10_000),
  })
  if (!upstream.ok) {
    throw new Error(`Unable to fetch source image (${upstream.status}).`)
  }
  const contentLength = Number(upstream.headers.get('content-length') ?? '0')
  if (Number.isFinite(contentLength) && contentLength > MAX_SOURCE_IMAGE_BYTES) {
    throw new Error('Source image exceeds size limit.')
  }
  const arrayBuffer = await upstream.arrayBuffer()
  if (arrayBuffer.byteLength > MAX_SOURCE_IMAGE_BYTES) {
    throw new Error('Source image exceeds size limit.')
  }
  return Buffer.from(arrayBuffer)
}

async function buildGuessCropImage(source: Buffer, attempt: number): Promise<Buffer> {
  const image = sharp(source).rotate()
  const metadata = await image.metadata()
  const width = metadata.width ?? 400
  const height = metadata.height ?? 600
  const zoomFactors = [0.26, 0.38, 0.54, 0.74, 0.95] as const
  const factor = zoomFactors[Math.max(0, Math.min(attempt, zoomFactors.length - 1))]

  const cropWidth = Math.max(24, Math.round(width * factor))
  const cropHeight = Math.max(24, Math.round(height * factor))
  const centerX = Math.round(width * 0.5)
  const centerY = Math.round(height * 0.34)
  const left = Math.max(0, Math.min(width - cropWidth, centerX - Math.round(cropWidth / 2)))
  const top = Math.max(0, Math.min(height - cropHeight, centerY - Math.round(cropHeight / 2)))

  return image
    .extract({ left, top, width: cropWidth, height: cropHeight })
    .resize(400, 600, { fit: 'cover', position: 'top' })
    .webp({ quality: 82 })
    .toBuffer()
}

async function buildSilhouetteNegativeImage(source: Buffer): Promise<Buffer> {
  return sharp(source)
    .rotate()
    .resize(440, 660, { fit: 'cover', position: 'top' })
    .flatten({ background: '#f5f6fa' })
    .negate()
    .webp({ quality: 85 })
    .toBuffer()
}

async function buildTriviaProxyImage(source: Buffer): Promise<Buffer> {
  return sharp(source)
    .rotate()
    .resize(400, 600, { fit: 'cover', position: 'top' })
    .webp({ quality: 85 })
    .toBuffer()
}

function shuffle<T>(values: T[]): T[] {
  const shuffled = [...values]
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = randomInt(index + 1)
    ;[shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]]
  }
  return shuffled
}

async function sampleCards(count: number, gameCode?: GameCode, daily = false) {
  const result = await supabaseAdmin.rpc('sample_minigame_cards', {
    p_count: count,
    p_game_code: gameCode ?? null,
    p_daily: daily,
  })
  if (result.error) {
    return { cards: null, error: result.error }
  }
  const parsed = z.array(cardSchema).safeParse(result.data)
  if (!parsed.success) {
    return { cards: null, error: parsed.error }
  }
  return { cards: parsed.data, error: null }
}

function sendRpcError(
  response: Response,
  error: { code?: string; message?: string },
) {
  if (error.code === 'P0001') {
    response.status(409).json({ error: error.message ?? 'Minigame action was rejected.' })
    return
  }
  console.error('Minigame database operation failed.', error)
  response.status(500).json({ error: 'Unable to process the minigame.' })
}

function makeSilhouetteChallenge(cards: MinigameCard[]) {
  return {
    publicPayload: {
      rounds: cards.map((_, index) => ({ round: index + 1 })),
    },
    solution: {
      rounds: cards.map((card) => ({ answer: card.name, imageUrl: card.image_url })),
    },
  }
}

function makeMemoryChallenge(cards: MinigameCard[], timeLimitSeconds: number) {
  const board = shuffle(cards.flatMap((card) => [
    {
      pairKey: card.id,
      card: {
        id: card.id,
        name: card.name,
        seriesName: card.series_name,
        imageUrl: card.image_url,
        rarity: card.rarity,
      },
    },
    {
      pairKey: card.id,
      card: {
        id: card.id,
        name: card.name,
        seriesName: card.series_name,
        imageUrl: card.image_url,
        rarity: card.rarity,
      },
    },
  ]))
  return {
    publicPayload: { cardCount: board.length, timeLimitSeconds },
    solution: { board },
  }
}

function makeTriviaChallenge(cards: MinigameCard[], roundsCount: number) {
  const bySeries = new Map<string, MinigameCard>()
  for (const card of cards) {
    const cleanSeries = card.series_name.trim()
    const key = cleanSeries.toLocaleLowerCase()
    if (cleanSeries && !bySeries.has(key)) {
      bySeries.set(key, { ...card, series_name: cleanSeries })
    }
  }
  const distinctSeriesCards = [...bySeries.values()]
  const targetRounds = Math.max(1, roundsCount)
  if (distinctSeriesCards.length < targetRounds) return null

  const seriesNames = distinctSeriesCards.map((card) => card.series_name)
  const questions = shuffle(distinctSeriesCards).slice(0, targetRounds).map((card) => {
    const alternatives = shuffle(seriesNames.filter((name) => name !== card.series_name)).slice(
      0,
      Math.min(3, Math.max(1, seriesNames.length - 1)),
    )
    return {
      question: `¿A qué serie pertenece ${card.name}?`,
      imageUrl: card.image_url,
      choices: shuffle([card.series_name, ...alternatives]),
      answer: card.series_name,
    }
  })

  return {
    publicPayload: {
      rounds: questions.map(({ question, choices }, index) => ({
        round: index + 1,
        question,
        choices,
      })),
    },
    solution: {
      rounds: questions.map(({ answer, imageUrl }) => ({ answer, imageUrl })),
    },
  }
}

export const minigamesRouter = Router()
minigamesRouter.use(requireUser)

minigamesRouter.get('/minigames', async (_request, response) => {
  const userId: string = response.locals.userId
  const today = new Date().toISOString().slice(0, 10)
  const resetAt = new Date(
    Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate() + 1),
  ).toISOString()
  const [configsResult, progressResult] = await Promise.all([
    supabaseAdmin
      .from('minigame_configs')
      .select('game_code, title, description, reward_type, reward_tickets, reward_coins, rounds_count, time_limit_seconds, attempts_limit, pairs_count, is_active')
      .order('game_code'),
    supabaseAdmin
      .from('minigame_daily_progress')
      .select('game_code, plays, coins_earned, tickets_earned, completed_at')
      .eq('user_id', userId)
      .eq('play_day', today),
  ])

  if (configsResult.error || progressResult.error) {
    console.error('Unable to load daily minigame progress.', configsResult.error ?? progressResult.error)
    response.status(500).json({ error: 'Unable to load minigame progress.' })
    return
  }
  const parsedProgress = z.array(progressSchema).safeParse(progressResult.data ?? [])
  if (!parsedProgress.success) {
    console.error('Minigame daily progress has an invalid shape.', parsedProgress.error)
    response.status(500).json({ error: 'Minigame progress data is invalid.' })
    return
  }
  const progressByGame = new Map(parsedProgress.data.map((item) => [item.game_code, item]))
  const coinsEarned = parsedProgress.data.reduce((total, item) => total + item.coins_earned, 0)
  const ticketsEarned = parsedProgress.data.reduce((total, item) => total + item.tickets_earned, 0)

  const configs = (configsResult.data ?? []) as MinigameConfigRow[]
  const orderedCodes: GameCode[] = ['guess_character', 'silhouette_express', 'memory', 'series_trivia']
  const configMap = new Map(configs.map((cfg) => [cfg.game_code, cfg]))

  const games = orderedCodes.flatMap((code) => {
    const cfg = configMap.get(code)
    if (!cfg) return []
    const progress = progressByGame.get(code)
    const maxCoins = cfg.reward_type === 'coins' || cfg.reward_type === 'both' ? cfg.reward_coins : 0
    const maxTickets = cfg.reward_type === 'tickets' || cfg.reward_type === 'both' ? cfg.reward_tickets : 0
    return [{
      code: cfg.game_code,
      title: cfg.title,
      description: cfg.description,
      rewardType: cfg.reward_type,
      maxCoins,
      maxTickets,
      roundsCount: cfg.rounds_count,
      timeLimitSeconds: cfg.time_limit_seconds,
      attemptsLimit: cfg.attempts_limit,
      pairsCount: cfg.pairs_count,
      isActive: cfg.is_active,
      plays: progress?.plays ?? 0,
      coinsEarned: progress?.coins_earned ?? 0,
      ticketsEarned: progress?.tickets_earned ?? 0,
      completedAt: progress?.completed_at ?? null,
      remainingCoins: Math.max(0, maxCoins - (progress?.coins_earned ?? 0)),
    }]
  })

  const dailyCoinLimit = games.reduce((sum, g) => sum + (g.isActive ? g.maxCoins : 0), 0)
  const dailyTicketLimit = games.reduce((sum, g) => sum + (g.isActive ? g.maxTickets : 0), 0)

  response.json({
    games,
    coinsEarned,
    ticketsEarned,
    dailyCoinLimit,
    dailyTicketLimit,
    resetAt,
  })
})

minigamesRouter.get('/minigames/search', async (request, response) => {
  const parsedQuery = z.string().trim().min(2).max(40).safeParse(request.query.q)
  if (!parsedQuery.success) {
    response.status(400).json({ error: 'Search with 2–40 characters.' })
    return
  }
  const pattern = `${parsedQuery.data.replace(/[\\%_]/g, '\\$&')}%`
  const { data, error } = await supabaseAdmin
    .from('cards')
    .select('name')
    .eq('is_active', true)
    .ilike('name', pattern)
    .order('name')
    .limit(8)
  if (error) {
    console.error('Unable to search minigame characters.', error)
    response.status(500).json({ error: 'Unable to search characters.' })
    return
  }
  response.json({ suggestions: [...new Set((data ?? []).map((card) => card.name))] })
})

minigamesRouter.post('/minigames/:gameCode/start', async (request, response) => {
  const gameCode = gameCodeSchema.safeParse(request.params.gameCode)
  const body = z.object({}).strict().safeParse(request.body ?? {})
  if (!gameCode.success || !body.success) {
    response.status(400).json({ error: 'Invalid minigame request.' })
    return
  }

  const { data: configData, error: configError } = await supabaseAdmin
    .from('minigame_configs')
    .select('game_code, title, description, reward_type, reward_tickets, reward_coins, rounds_count, time_limit_seconds, attempts_limit, pairs_count, is_active')
    .eq('game_code', gameCode.data)
    .maybeSingle()

  if (configError || !configData) {
    console.error('Unable to load minigame config.', configError)
    response.status(500).json({ error: 'No se pudo cargar la configuración del minijuego.' })
    return
  }
  const config = configData as MinigameConfigRow
  if (!config.is_active) {
    response.status(409).json({ error: 'Este minijuego está desactivado temporalmente.' })
    return
  }

  let publicPayload: Record<string, unknown>
  let solution: Record<string, unknown>
  if (gameCode.data === 'guess_character') {
    const sampled = await sampleCards(1, 'guess_character', true)
    if (sampled.error) {
      console.error('Unable to sample a card for Guess the Character.', sampled.error)
      response.status(500).json({ error: 'Unable to prepare the character challenge.' })
      return
    }
    const card = sampled.cards?.[0]
    if (!card) {
      response.status(409).json({ error: 'No active cards with images are available for minigames.' })
      return
    }
    publicPayload = { attemptLimit: config.attempts_limit, timeLimitSeconds: config.time_limit_seconds }
    solution = { answer: card.name, seriesName: card.series_name, imageUrl: card.image_url }
  } else if (gameCode.data === 'silhouette_express') {
    const rounds = Math.max(1, config.rounds_count)
    const sampled = await sampleCards(rounds, 'silhouette_express', true)
    if (sampled.error) {
      console.error('Unable to sample cards for Silhouette Express.', sampled.error)
      response.status(500).json({ error: 'Unable to prepare Silhouette Express.' })
      return
    }
    if (sampled.cards === null || sampled.cards.length < rounds) {
      response.status(409).json({ error: `Se necesitan al menos ${rounds} cartas activas con imagen.` })
      return
    }
    ;({ publicPayload, solution } = makeSilhouetteChallenge(sampled.cards))
    publicPayload = { ...publicPayload, timeLimitSeconds: config.time_limit_seconds }
  } else if (gameCode.data === 'memory') {
    const pairs = Math.max(2, config.pairs_count)
    const sampled = await sampleCards(pairs, 'memory', true)
    if (sampled.error) {
      console.error('Unable to sample cards for Memory.', sampled.error)
      response.status(500).json({ error: 'Unable to prepare the memory board.' })
      return
    }
    if (sampled.cards === null || sampled.cards.length < pairs) {
      response.status(409).json({ error: `Se necesitan al menos ${pairs} cartas activas con imagen.` })
      return
    }
    ;({ publicPayload, solution } = makeMemoryChallenge(
      sampled.cards,
      config.time_limit_seconds > 0 ? config.time_limit_seconds : 180,
    ))
  } else {
    const rounds = Math.max(1, config.rounds_count)
    const sampled = await sampleCards(Math.max(30, rounds * 5), 'series_trivia', true)
    if (sampled.error) {
      console.error('Unable to sample cards for Series Trivia.', sampled.error)
      response.status(500).json({ error: 'Unable to prepare Series Trivia.' })
      return
    }
    if (sampled.cards === null) {
      response.status(409).json({ error: 'Active cards with images are needed for trivia.' })
      return
    }
    const challenge = makeTriviaChallenge(sampled.cards, rounds)
    if (!challenge) {
      response.status(409).json({
        error: `Trivia de series necesita al menos ${rounds} cartas activas con imagen de ${rounds} series diferentes.`,
      })
      return
    }
    ;({ publicPayload, solution } = challenge)
    publicPayload = { ...publicPayload, timeLimitSeconds: config.time_limit_seconds }
  }

  const { data, error } = await supabaseAdmin.rpc('start_minigame_session', {
    p_user_id: response.locals.userId,
    p_game_code: gameCode.data,
    p_is_practice: false,
    p_public_payload: publicPayload,
    p_solution: solution,
  })
  if (error) {
    sendRpcError(response, error)
    return
  }
  const session = sessionSchema.safeParse(data)
  if (!session.success) {
    console.error('Minigame session response is invalid.', session.error)
    response.status(500).json({ error: 'Minigame session data is invalid.' })
    return
  }
  response.json(session.data)
})

minigamesRouter.get('/minigames/sessions/:sessionId/image', async (request, response) => {
  const sessionId = z.string().uuid().safeParse(request.params.sessionId)
  const roundParam = request.query.round === undefined
    ? null
    : z.coerce.number().int().min(1).max(20).safeParse(request.query.round)
  if (!sessionId.success || (roundParam !== null && !roundParam.success)) {
    response.status(400).json({ error: 'Invalid minigame image request.' })
    return
  }

  const userId: string = response.locals.userId
  const { data: sessionRow, error } = await supabaseAdmin
    .from('minigame_sessions')
    .select('id, user_id, game_code, status, public_payload, solution, state, expires_at')
    .eq('id', sessionId.data)
    .maybeSingle()

  if (error) {
    console.error('Unable to load minigame session image.', error)
    response.status(500).json({ error: 'Unable to load minigame image.' })
    return
  }
  if (!sessionRow || sessionRow.user_id !== userId) {
    response.status(404).json({ error: 'Minigame session not found.' })
    return
  }
  if (sessionRow.status !== 'active' || Date.parse(sessionRow.expires_at) <= Date.now()) {
    response.status(409).json({ error: 'Minigame session is no longer active.' })
    return
  }

  const stateRecord = (sessionRow.state ?? {}) as Record<string, unknown>
  const solutionRecord = (sessionRow.solution ?? {}) as Record<string, unknown>
  const publicRecord = (sessionRow.public_payload ?? {}) as Record<string, unknown>
  let sourceUrl = ''
  let cacheKey = ''
  let mode: 'guess' | 'silhouette' | 'trivia'
  let attempt = 0

  if (sessionRow.game_code === 'guess_character') {
    attempt = Math.max(0, Math.min(14, Number(stateRecord.attempts ?? 0) || 0))
    sourceUrl = typeof solutionRecord.imageUrl === 'string'
      ? solutionRecord.imageUrl
      : typeof publicRecord.imageUrl === 'string'
        ? publicRecord.imageUrl
        : ''
    cacheKey = `${sessionRow.id}:guess:${attempt}`
    mode = 'guess'
  } else if (sessionRow.game_code === 'silhouette_express' || sessionRow.game_code === 'series_trivia') {
    const activeRoundIndex = Math.max(0, Number(stateRecord.round ?? 0) || 0)
    if (roundParam && roundParam.data !== activeRoundIndex + 1) {
      response.status(403).json({ error: 'Solo puedes visualizar la ronda actual.' })
      return
    }
    const solutionRounds = Array.isArray(solutionRecord.rounds) ? solutionRecord.rounds : []
    const publicRounds = Array.isArray(publicRecord.rounds) ? publicRecord.rounds : []
    const currentRoundObj = solutionRounds[activeRoundIndex] as Record<string, unknown> | undefined
    const publicRoundObj = publicRounds[activeRoundIndex] as Record<string, unknown> | undefined
    sourceUrl = typeof currentRoundObj?.imageUrl === 'string'
      ? currentRoundObj.imageUrl
      : typeof publicRoundObj?.imageUrl === 'string'
        ? publicRoundObj.imageUrl
        : ''
    mode = sessionRow.game_code === 'silhouette_express' ? 'silhouette' : 'trivia'
    cacheKey = `${sessionRow.id}:${mode}:${activeRoundIndex}`
  } else {
    response.status(400).json({ error: 'Image endpoint is not available for this minigame.' })
    return
  }

  if (!sourceUrl) {
    response.status(404).json({ error: 'Minigame image not found.' })
    return
  }

  try {
    let outputBuffer = processedImageCache.get(cacheKey)
    if (!outputBuffer) {
      const sourceBuffer = await fetchSourceImageBuffer(sourceUrl)
      if (mode === 'guess') {
        outputBuffer = await buildGuessCropImage(sourceBuffer, attempt)
      } else if (mode === 'silhouette') {
        outputBuffer = await buildSilhouetteNegativeImage(sourceBuffer)
      } else {
        outputBuffer = await buildTriviaProxyImage(sourceBuffer)
      }
      cacheProcessedImage(cacheKey, outputBuffer)
    }

    response.setHeader('Content-Type', 'image/webp')
    response.setHeader('Cache-Control', 'no-store, private')
    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.send(outputBuffer)
  } catch (imageError) {
    console.error('Unable to process minigame image.', imageError)
    response.status(502).json({ error: 'No se pudo procesar la imagen del reto.' })
  }
})

minigamesRouter.post('/minigames/sessions/:sessionId/answer', async (request, response) => {
  const sessionId = z.string().uuid().safeParse(request.params.sessionId)
  const answer = answerSchema.safeParse(request.body)
  if (!sessionId.success || !answer.success) {
    response.status(400).json({ error: 'Invalid minigame answer.' })
    return
  }

  const { data, error } = await supabaseAdmin.rpc('submit_minigame_answer', {
    p_user_id: response.locals.userId,
    p_session_id: sessionId.data,
    p_answer: answer.data,
  })
  if (error) {
    sendRpcError(response, error)
    return
  }
  const result = z.record(z.string(), z.unknown()).safeParse(data)
  if (!result.success) {
    console.error('Minigame answer response is invalid.', result.error)
    response.status(500).json({ error: 'Minigame result data is invalid.' })
    return
  }
  const expired = result.data.error
  if (typeof expired === 'string') {
    response.status(409).json({ error: expired })
    return
  }
  response.json(result.data)
})
