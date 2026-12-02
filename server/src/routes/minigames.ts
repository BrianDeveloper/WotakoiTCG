import { randomInt } from 'node:crypto'
import { Router, type Response } from 'express'
import { z } from 'zod'
import { requireUser } from '../middleware/requireUser.js'
import { supabaseAdmin } from '../lib/supabaseAdmin.js'

const gameCodes = ['guess_character', 'silhouette_express', 'memory', 'series_trivia'] as const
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
  isPractice: z.boolean(),
})
const answerSchema = z.union([
  z.object({ answer: z.string().trim().min(1).max(100) }).strict(),
  z.object({ index: z.number().int().min(0).max(11) }).strict(),
])
const progressSchema = z.object({
  game_code: gameCodeSchema,
  plays: z.number().int(),
  coins_earned: z.number().int(),
  completed_at: z.string().nullable(),
})

const gameDefinitions = [
  { code: 'guess_character', title: 'Adivina el personaje', maxCoins: 120 },
  { code: 'silhouette_express', title: 'Silueta Express', maxCoins: 60 },
  { code: 'memory', title: 'Memorama', maxCoins: 60 },
  { code: 'series_trivia', title: 'Trivia de series', maxCoins: 50 },
] as const

type MinigameCard = z.infer<typeof cardSchema>

function shuffle<T>(values: T[]): T[] {
  const shuffled = [...values]
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = randomInt(index + 1)
    ;[shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]]
  }
  return shuffled
}

async function sampleCards(count: number) {
  const result = await supabaseAdmin.rpc('sample_minigame_cards', { p_count: count })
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
      rounds: cards.map((card) => ({ imageUrl: card.image_url })),
    },
    solution: {
      rounds: cards.map((card) => ({ answer: card.name })),
    },
  }
}

function makeMemoryChallenge(cards: MinigameCard[]) {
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
    publicPayload: { cardCount: board.length },
    solution: { board },
  }
}

function makeTriviaChallenge(cards: MinigameCard[]) {
  const seriesNames = [...new Set(cards.map((card) => card.series_name.trim()).filter(Boolean))]
  const distinctCards = [...new Map(cards.map((card) => [card.id, card])).values()]
  if (seriesNames.length < 4 || distinctCards.length < 5) return null

  const questions = shuffle(distinctCards).slice(0, 5).map((card) => {
    const alternatives = shuffle(seriesNames.filter((name) => name !== card.series_name)).slice(0, 3)
    return {
      question: `¿A qué serie pertenece ${card.name}?`,
      imageUrl: card.image_url,
      choices: shuffle([card.series_name, ...alternatives]),
      answer: card.series_name,
    }
  })

  return {
    publicPayload: {
      rounds: questions.map(({ question, imageUrl, choices }) => ({ question, imageUrl, choices })),
    },
    solution: { rounds: questions.map(({ answer }) => ({ answer })) },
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
  const { data, error } = await supabaseAdmin
    .from('minigame_daily_progress')
    .select('game_code, plays, coins_earned, completed_at')
    .eq('user_id', userId)
    .eq('play_day', today)

  if (error) {
    console.error('Unable to load daily minigame progress.', error)
    response.status(500).json({ error: 'Unable to load minigame progress.' })
    return
  }
  const parsedProgress = z.array(progressSchema).safeParse(data ?? [])
  if (!parsedProgress.success) {
    console.error('Minigame daily progress has an invalid shape.', parsedProgress.error)
    response.status(500).json({ error: 'Minigame progress data is invalid.' })
    return
  }
  const progressByGame = new Map(parsedProgress.data.map((item) => [item.game_code, item]))
  const coinsEarned = parsedProgress.data.reduce((total, item) => total + item.coins_earned, 0)
  response.json({
    games: gameDefinitions.map((game) => {
      const progress = progressByGame.get(game.code)
      return {
        ...game,
        plays: progress?.plays ?? 0,
        coinsEarned: progress?.coins_earned ?? 0,
        completedAt: progress?.completed_at ?? null,
        remainingCoins: Math.max(0, game.maxCoins - (progress?.coins_earned ?? 0)),
      }
    }),
    coinsEarned,
    dailyCoinLimit: 300,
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
  const body = z.object({ practice: z.boolean().default(false) }).strict().safeParse(request.body ?? {})
  if (!gameCode.success || !body.success) {
    response.status(400).json({ error: 'Invalid minigame request.' })
    return
  }
  if (body.data.practice && gameCode.data !== 'guess_character') {
    response.status(400).json({ error: 'Practice mode is only available for Guess the Character.' })
    return
  }

  let publicPayload: Record<string, unknown>
  let solution: Record<string, unknown>
  if (gameCode.data === 'guess_character') {
    const sampled = await sampleCards(1)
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
    publicPayload = { imageUrl: card.image_url, attemptLimit: 5 }
    solution = { answer: card.name, seriesName: card.series_name }
  } else if (gameCode.data === 'silhouette_express') {
    const sampled = await sampleCards(3)
    if (sampled.error) {
      console.error('Unable to sample cards for Silhouette Express.', sampled.error)
      response.status(500).json({ error: 'Unable to prepare Silhouette Express.' })
      return
    }
    if (sampled.cards === null || sampled.cards.length < 3) {
      response.status(409).json({ error: 'At least three active cards with images are needed.' })
      return
    }
    ({ publicPayload, solution } = makeSilhouetteChallenge(sampled.cards))
  } else if (gameCode.data === 'memory') {
    const sampled = await sampleCards(6)
    if (sampled.error) {
      console.error('Unable to sample cards for Memory.', sampled.error)
      response.status(500).json({ error: 'Unable to prepare the memory board.' })
      return
    }
    if (sampled.cards === null || sampled.cards.length < 6) {
      response.status(409).json({ error: 'At least six active cards with images are needed.' })
      return
    }
    ({ publicPayload, solution } = makeMemoryChallenge(sampled.cards))
  } else {
    const sampled = await sampleCards(100)
    if (sampled.error) {
      console.error('Unable to sample cards for Series Trivia.', sampled.error)
      response.status(500).json({ error: 'Unable to prepare Series Trivia.' })
      return
    }
    if (sampled.cards === null) {
      response.status(409).json({ error: 'Active cards with images are needed for trivia.' })
      return
    }
    const challenge = makeTriviaChallenge(sampled.cards)
    if (!challenge) {
      response.status(409).json({ error: 'Trivia needs five cards from at least four different series.' })
      return
    }
    ({ publicPayload, solution } = challenge)
  }

  const { data, error } = await supabaseAdmin.rpc('start_minigame_session', {
    p_user_id: response.locals.userId,
    p_game_code: gameCode.data,
    p_is_practice: body.data.practice,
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
