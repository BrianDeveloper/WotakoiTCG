import { Router } from 'express'
import { z } from 'zod'
import { requireUser } from '../middleware/requireUser.js'
import { supabaseAdmin } from '../lib/supabaseAdmin.js'

const claimResultSchema = z.object({
  event_year: z.number().int(),
  day_of_month: z.number().int().min(1).max(31),
  tickets_granted: z.number().int().nonnegative(),
  coins_granted: z.number().int().nonnegative(),
  claimed_at: z.string(),
})

const claimErrorMessages: Record<string, string> = {
  'The advent calendar is only available in December.': 'El calendario solo está disponible durante diciembre.',
  'This advent calendar day is not available yet.': 'Esa casilla todavía no está disponible.',
  'This advent calendar reward was already claimed.': 'Ya reclamaste esta casilla.',
  'Free up ticket space before claiming this reward.': 'Libera espacio en tus tickets antes de reclamar esta recompensa.',
  'Ticket wallet does not exist.': 'No se encontró la billetera de tickets.',
}

export const adventCalendarRouter = Router()
adventCalendarRouter.use(requireUser)

adventCalendarRouter.get('/advent-calendar', async (_request, response) => {
  const userId: string = response.locals.userId
  const now = new Date()
  const year = now.getUTCFullYear()
  const month = now.getUTCMonth() + 1
  const currentDay = month === 12 ? now.getUTCDate() : null
  const eventActive = month === 12

  const [rewards, claims, wallet] = await Promise.all([
    supabaseAdmin
      .from('advent_calendar_rewards')
      .select('day_of_month, reward_tickets, reward_coins, background_url')
      .order('day_of_month'),
    supabaseAdmin
      .from('advent_calendar_claims')
      .select('event_year, day_of_month, reward_tickets, reward_coins, claimed_at')
      .eq('user_id', userId)
      .eq('event_year', year)
      .order('day_of_month', { ascending: false }),
    supabaseAdmin
      .from('wallets')
      .select('tickets, coins')
      .eq('user_id', userId)
      .maybeSingle(),
  ])
  const queryErrors = [rewards.error, claims.error, wallet.error].filter(Boolean)
  if (queryErrors.length > 0) {
    console.error('Unable to load advent calendar data.', queryErrors)
    response.status(500).json({ error: 'No se pudo cargar el calendario de adviento.' })
    return
  }
  const walletData = wallet.data
  if (!walletData) {
    response.status(404).json({ error: 'No se encontró la billetera de esta cuenta.' })
    return
  }

  const rewardRows = rewards.data ?? []
  if (
    rewardRows.length !== 31 ||
    rewardRows.some((reward, index) => reward.day_of_month !== index + 1)
  ) {
    console.error('Advent calendar reward schedule must contain days 1 through 31.')
    response.status(500).json({ error: 'La configuración de premios del calendario está incompleta.' })
    return
  }

  const claimedByDay = new Map((claims.data ?? []).map((claim) => [claim.day_of_month, claim]))
  const days = rewardRows.map((reward) => {
    const claim = claimedByDay.get(reward.day_of_month)
    const isAvailable = eventActive && reward.day_of_month <= (currentDay ?? 0)
    return {
      day: reward.day_of_month,
      rewardTickets: reward.reward_tickets,
      rewardCoins: reward.reward_coins,
      backgroundUrl: reward.background_url,
      isAvailable,
      isClaimed: Boolean(claim),
      canClaim: isAvailable && !claim,
      canAfford: walletData.tickets + reward.reward_tickets <= 100,
      claimedAt: claim?.claimed_at ?? null,
    }
  })

  const availableCount = days.filter((day) => day.isAvailable).length
  const claimedRewards = (claims.data ?? []).map((claim) => ({
    day: claim.day_of_month,
    tickets: claim.reward_tickets,
    coins: claim.reward_coins,
    claimedAt: claim.claimed_at,
  }))

  let nextAvailableAt: string | null = null
  if (month < 12) {
    nextAvailableAt = new Date(Date.UTC(year, 11, 1)).toISOString()
  } else if (currentDay !== null && currentDay < 31) {
    nextAvailableAt = new Date(Date.UTC(year, 11, currentDay + 1)).toISOString()
  }

  response.json({
    year,
    eventActive,
    currentDay,
    nextAvailableAt,
    eventEndsAt: new Date(Date.UTC(year, 11, 31, 23, 59, 59, 999)).toISOString(),
    wallet: walletData,
    progress: {
      claimed: claimedRewards.length,
      total: 31,
      available: availableCount,
      pending: days.filter((day) => day.canClaim).length,
    },
    days,
    claimedRewards,
  })
})

adventCalendarRouter.post('/advent-calendar/:day/claim', async (request, response) => {
  const day = z.coerce.number().int().min(1).max(31).safeParse(request.params.day)
  if (!day.success) {
    response.status(400).json({ error: 'El día debe estar entre 1 y 31.' })
    return
  }

  const { data, error } = await supabaseAdmin.rpc('claim_advent_calendar_reward', {
    p_user_id: response.locals.userId,
    p_day: day.data,
  })
  if (error) {
    if (error.code === 'P0001') {
      response.status(409).json({
        error: claimErrorMessages[error.message] ?? 'No se pudo reclamar esta casilla.',
      })
      return
    }
    console.error('Advent calendar reward claim failed.', error)
    response.status(500).json({ error: 'No se pudo reclamar esta recompensa.' })
    return
  }

  const parsed = z.array(claimResultSchema).safeParse(data)
  const reward = parsed.success ? parsed.data[0] : null
  if (!reward) {
    console.error('Advent calendar claim response is invalid.', parsed.success ? data : parsed.error)
    response.status(500).json({ error: 'La respuesta de la recompensa no es válida.' })
    return
  }
  response.json({ reward })
})
