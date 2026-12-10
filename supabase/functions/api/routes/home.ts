import { type Context, Hono } from 'hono'
import { z } from 'zod'
import { type AppEnv, requireUser } from '../lib/auth.ts'
import { supabaseAdmin } from '../lib/supabase.ts'

const slugSchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
const pullRequestSchema = z
  .object({
    count: z.number().int().min(1).max(10).default(1),
  })
  .default({ count: 1 })
const rarityOrder = ['mythic', 'legendary', 'epic', 'rare', 'common']

function getDropStatus(data: unknown, resetAt: string) {
  const row = Array.isArray(data) ? data[0] : data
  if (!row || typeof row !== 'object') {
    throw new Error('Ticket regeneration status is unavailable.')
  }
  const status = row as {
    pending_tickets?: unknown
    seconds_to_next?: unknown
    max_pending?: unknown
    interval_minutes?: unknown
    daily_claimed?: unknown
    daily_limit?: unknown
  }
  if (
    typeof status.pending_tickets !== 'number' ||
    typeof status.seconds_to_next !== 'number'
  ) {
    throw new Error('Ticket regeneration status is invalid.')
  }
  return {
    pendingTickets: status.pending_tickets,
    secondsToNext: status.seconds_to_next,
    maxPending: typeof status.max_pending === 'number' ? status.max_pending : 3,
    intervalMinutes: typeof status.interval_minutes === 'number' ? status.interval_minutes : 5,
    dailyClaimed: typeof status.daily_claimed === 'number' ? status.daily_claimed : 0,
    dailyLimit: typeof status.daily_limit === 'number' ? status.daily_limit : 100,
    dailyResetAt: resetAt,
  }
}

function respondWithRpcError(
  c: Context<AppEnv>,
  operation: string,
  error: { code?: string; message: string },
) {
  if (error.code === 'P0001') {
    return c.json({ error: error.message }, 409)
  }
  console.error(`${operation} failed.`, error)
  return c.json({ error: 'The operation could not be completed.' }, 500)
}

export const homeRouter = new Hono<AppEnv>()

homeRouter.get('/home', requireUser, async (c) => {
  const userId = c.get('auth').id
  const now = new Date()
  const today = now.toISOString().slice(0, 10)
  const resetAt = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1),
  ).toISOString()

  let [dropStatus, ensuredQuests] = await Promise.all([
    supabaseAdmin.rpc('refresh_ticket_regeneration', { p_user_id: userId }),
    supabaseAdmin.rpc('ensure_user_daily_quests', { p_user_id: userId }),
  ])

  if (ensuredQuests.error) {
    console.warn(
      'Unable to initialize daily quest progress; continuing with saved progress.',
      ensuredQuests.error,
    )
  }

  if (dropStatus.error?.message === 'Ticket regeneration state does not exist.') {
    const { error: seedError } = await supabaseAdmin
      .from('ticket_regeneration_state')
      .upsert({ user_id: userId }, { onConflict: 'user_id', ignoreDuplicates: true })

    if (seedError) {
      console.error('Unable to initialize ticket regeneration state.', seedError)
      return c.json({ error: 'Unable to load home dashboard state.' }, 500)
    }

    dropStatus = await supabaseAdmin.rpc('refresh_ticket_regeneration', { p_user_id: userId })
  }

  if (dropStatus.error) {
    console.error('Unable to refresh ticket regeneration state.', dropStatus.error)
    return c.json({ error: 'Unable to load home dashboard state.' }, 500)
  }

  const [
    wallet,
    dailyGift,
    economySettings,
    banners,
    rates,
    featured,
    poolMemberships,
    pityRows,
    cards,
    activeCardCount,
    quests,
    progress,
  ] = await Promise.all([
    supabaseAdmin
      .from('wallets')
      .select('tickets, coins, event_tokens')
      .eq('user_id', userId)
      .maybeSingle(),
    supabaseAdmin
      .from('ticket_claims')
      .select('claimed_at, tickets_granted')
      .eq('user_id', userId)
      .eq('claim_type', 'daily_gift')
      .order('claimed_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabaseAdmin
      .from('economy_settings')
      .select('daily_gift_tickets')
      .eq('id', 1)
      .maybeSingle(),
    supabaseAdmin
      .from('banners')
      .select('id, slug, name, kind, description, background_url, pool_mode, cost_tickets, starts_at, ends_at, pity_enabled, sr_pity_threshold, sr_soft_pity_enabled, sr_soft_start, sr_soft_step, ssr_pity_threshold, ssr_soft_pity_enabled, soft_pity_enabled, ssr_soft_start, ssr_soft_step, ur_pity_threshold, ur_soft_pity_enabled, ur_soft_start, ur_soft_step, reset_ssr_on_ur, reset_lower_pities_on_higher_drop, pity_scope')
      .eq('is_active', true)
      .or(`starts_at.is.null,starts_at.lte.${now.toISOString()}`)
      .or(`ends_at.is.null,ends_at.gt.${now.toISOString()}`)
      .order('kind'),
    supabaseAdmin.from('banner_rates').select('banner_id, rarity, rate'),
    supabaseAdmin
      .from('banner_featured_cards')
      .select('banner_id, display_order, card:cards(id, name, series_name, rarity, image_url, is_untradeable, is_active)')
      .order('display_order'),
    supabaseAdmin.from('banner_pool_cards').select('banner_id, card_id'),
    supabaseAdmin
      .from('user_banner_pity')
      .select('scope_key, sr_counter, ssr_counter, ur_counter')
      .eq('user_id', userId),
    supabaseAdmin
      .from('cards')
      .select('id, name, series_name, rarity, image_url, is_untradeable, is_active')
      .eq('is_active', true)
      .order('created_at', { ascending: false })
      .limit(500),
    supabaseAdmin.from('cards').select('id', { count: 'exact', head: true }).eq('is_active', true),
    supabaseAdmin
      .from('daily_quests')
      .select('id, quest_code, title, description, event_type, target, reward_tickets, reward_coins')
      .eq('is_active', true),
    supabaseAdmin
      .from('user_daily_quests')
      .select('quest_id, progress, is_claimed, completed_at, claimed_at')
      .eq('user_id', userId)
      .eq('quest_day', today),
  ])

  const queryErrors = Object.fromEntries(
    Object.entries({
      wallet: wallet.error,
      dailyGift: dailyGift.error,
      economySettings: economySettings.error,
      banners: banners.error,
      bannerRates: rates.error,
      featuredCards: featured.error,
      poolMemberships: poolMemberships.error,
      pityRows: pityRows.error,
      cards: cards.error,
      activeCardCount: activeCardCount.error,
      quests: quests.error,
      questProgress: progress.error,
    }).filter(([, error]) => error),
  )

  if (Object.keys(queryErrors).length > 0) {
    console.error('Unable to build home dashboard data.', queryErrors)
    return c.json({ error: 'Unable to load the home dashboard.' }, 500)
  }
  if (!wallet.data) {
    return c.json({ error: 'Wallet not found for this account.' }, 404)
  }

  let drop: ReturnType<typeof getDropStatus>
  try {
    drop = getDropStatus(dropStatus.data, resetAt)
  } catch (error) {
    console.error('Invalid ticket regeneration status.', error)
    return c.json({ error: 'Unable to load ticket regeneration status.' }, 500)
  }

  const lastDailyClaim = dailyGift.data?.claimed_at
    ? new Date(dailyGift.data.claimed_at).getTime()
    : null
  const dailyGiftSecondsRemaining =
    lastDailyClaim === null
      ? 0
      : Math.max(0, Math.ceil((lastDailyClaim + 24 * 60 * 60 * 1000 - now.getTime()) / 1000))
  const cardRows = cards.data ?? []
  const activeCardsTotal = activeCardCount.count ?? cardRows.length
  const featureRows = featured.data ?? []
  const rateRows = rates.data ?? []
  const poolRows = poolMemberships.data ?? []
  const pityByScope = new Map(
    (pityRows.data ?? []).map((row) => [String(row.scope_key), row]),
  )

  const bannerResults = (banners.data ?? []).map((banner) => {
    const featuredCards = featureRows.flatMap((entry) => {
      if (entry.banner_id !== banner.id) return []
      const card = Array.isArray(entry.card) ? entry.card[0] : entry.card
      return card?.is_active ? [card] : []
    })

    const displayedCards =
      featuredCards.length > 0
        ? featuredCards
        : banner.kind === 'permanent'
          ? [...cardRows]
              .sort(
                (left, right) =>
                  rarityOrder.indexOf(left.rarity) - rarityOrder.indexOf(right.rarity),
              )
              .slice(0, 4)
          : []

    const scopeKey = banner.pity_scope === 'shared' ? 'shared' : banner.id
    const pityProgress = pityByScope.get(scopeKey)

    return {
      ...banner,
      rates: rateRows
        .filter((rate) => rate.banner_id === banner.id)
        .map(({ rarity, rate }) => ({ rarity, rate })),
      featuredCards: displayedCards,
      poolCardCount:
        banner.kind === 'permanent' || banner.pool_mode === 'dynamic'
          ? activeCardsTotal
          : poolRows.filter((pool) => pool.banner_id === banner.id).length,
      pity: {
        pityEnabled: Boolean(banner.pity_enabled),
        srCounter: Number(pityProgress?.sr_counter ?? 0),
        srThreshold: Number(banner.sr_pity_threshold ?? 10),
        srSoftPityEnabled: Boolean(banner.sr_soft_pity_enabled ?? true),
        srSoftStart: Number(banner.sr_soft_start ?? 9),
        srSoftStep: Number(banner.sr_soft_step ?? 0.15),
        ssrCounter: Number(pityProgress?.ssr_counter ?? 0),
        ssrThreshold: Number(banner.ssr_pity_threshold ?? 90),
        ssrSoftPityEnabled: Boolean(banner.ssr_soft_pity_enabled ?? banner.soft_pity_enabled ?? true),
        ssrSoftStart: Number(banner.ssr_soft_start ?? 74),
        ssrSoftStep: Number(banner.ssr_soft_step ?? 0.02),
        urCounter: Number(pityProgress?.ur_counter ?? 0),
        urThreshold: Number(banner.ur_pity_threshold ?? 180),
        urSoftPityEnabled: Boolean(banner.ur_soft_pity_enabled ?? banner.soft_pity_enabled ?? true),
        urSoftStart: Number(banner.ur_soft_start ?? 150),
        urSoftStep: Number(banner.ur_soft_step ?? 0.01),
        softPityEnabled: Boolean(banner.soft_pity_enabled),
        resetSsrOnUr: Boolean(banner.reset_ssr_on_ur),
        resetLowerPitiesOnHigherDrop: Boolean(banner.reset_lower_pities_on_higher_drop ?? true),
        pityScope: banner.pity_scope === 'shared' ? 'shared' : 'per_banner',
      },
    }
  })

  const progressByQuest = new Map(
    (progress.data ?? []).map((entry) => [entry.quest_id, entry]),
  )

  return c.json({
    wallet: wallet.data,
    drop,
    dailyGift: {
      tickets: economySettings.data?.daily_gift_tickets ?? 10,
      secondsRemaining: dailyGiftSecondsRemaining,
      claimedAt: dailyGift.data?.claimed_at ?? null,
    },
    banners: bannerResults,
    quests: (quests.data ?? []).map((quest) => {
      const state = progressByQuest.get(quest.id)
      return {
        ...quest,
        progress: state?.progress ?? 0,
        isClaimed: state?.is_claimed ?? false,
        completedAt: state?.completed_at ?? null,
        claimedAt: state?.claimed_at ?? null,
      }
    }),
    questResetAt: resetAt,
  })
})

homeRouter.get('/banners/:slug/pool', requireUser, async (c) => {
  const slug = slugSchema.safeParse(c.req.param('slug'))
  if (!slug.success) {
    return c.json({ error: 'Invalid banner slug.' }, 400)
  }

  const { data: banner, error: bannerError } = await supabaseAdmin
    .from('banners')
    .select('id, slug, name, kind, pool_mode')
    .eq('slug', slug.data)
    .eq('is_active', true)
    .maybeSingle()
  if (bannerError) {
    console.error('Unable to load banner pool.', bannerError)
    return c.json({ error: 'Unable to load the banner pool.' }, 500)
  }
  if (!banner) {
    return c.json({ error: 'Banner not found.' }, 404)
  }

  const [rates, selectedCards] = await Promise.all([
    supabaseAdmin.from('banner_rates').select('rarity, rate').eq('banner_id', banner.id),
    supabaseAdmin.from('banner_pool_cards').select('card_id').eq('banner_id', banner.id),
  ])
  if (rates.error || selectedCards.error) {
    console.error('Unable to load banner pool details.', rates.error ?? selectedCards.error)
    return c.json({ error: 'Unable to load the banner pool.' }, 500)
  }

  const isDynamic = banner.kind === 'permanent' || banner.pool_mode === 'dynamic'
  const poolIds = (selectedCards.data ?? []).map((entry) => entry.card_id)
  const cardQuery = supabaseAdmin
    .from('cards')
    .select('id, name, series_name, rarity, image_url, is_untradeable', { count: 'exact' })
    .eq('is_active', true)
  const result = isDynamic
    ? await cardQuery.order('rarity').order('name').limit(500)
    : poolIds.length > 0
      ? await cardQuery.in('id', poolIds).order('rarity').order('name')
      : { data: [], error: null, count: 0 }

  if (result.error) {
    console.error('Unable to load cards for banner pool.', result.error)
    return c.json({ error: 'Unable to load banner cards.' }, 500)
  }
  return c.json({
    banner,
    rates: rates.data ?? [],
    cards: result.data ?? [],
    poolCardCount: result.count ?? result.data?.length ?? 0,
  })
})

homeRouter.post('/tickets/drop/claim', requireUser, async (c) => {
  const userId = c.get('auth').id
  const { data, error } = await supabaseAdmin.rpc('claim_drop_tickets', {
    p_user_id: userId,
  })
  if (error) {
    return respondWithRpcError(c, 'Ticket drop claim', error)
  }
  return c.json({ ticketsGranted: data })
})

homeRouter.post('/tickets/daily/claim', requireUser, async (c) => {
  const userId = c.get('auth').id
  const { data, error } = await supabaseAdmin.rpc('claim_daily_gift', {
    p_user_id: userId,
  })
  if (error) {
    return respondWithRpcError(c, 'Daily gift claim', error)
  }
  return c.json({ ticketsGranted: data })
})

homeRouter.post('/quests/:id/claim', requireUser, async (c) => {
  const questId = z.string().uuid().safeParse(c.req.param('id'))
  if (!questId.success) {
    return c.json({ error: 'Invalid quest ID.' }, 400)
  }

  const userId = c.get('auth').id
  const { data, error } = await supabaseAdmin.rpc('claim_daily_quest', {
    p_user_id: userId,
    p_quest_id: questId.data,
  })
  if (error) {
    return respondWithRpcError(c, 'Daily quest claim', error)
  }
  const reward = Array.isArray(data) ? data[0] : data
  return c.json({ reward })
})

homeRouter.post('/banners/:slug/pull', requireUser, async (c) => {
  try {
    const slug = slugSchema.safeParse(c.req.param('slug'))
    const rawBody = await c.req.json().catch(() => ({}))
    const body = pullRequestSchema.safeParse(rawBody)
    if (!slug.success || !body.success) {
      return c.json({ error: 'Invalid banner pull request.' }, 400)
    }

    const userId = c.get('auth').id
    const { data, error } = await supabaseAdmin.rpc('pull_banner_batch', {
      p_user_id: userId,
      p_banner_slug: slug.data,
      p_count: body.data.count,
    })
    if (error) {
      console.error('Banner pull RPC failed:', {
        operation: 'Banner pull',
        userId,
        bannerSlug: slug.data,
        count: body.data.count,
        errorCode: error.code,
        errorMessage: error.message,
        errorDetails: error.details,
        errorHint: error.hint,
      })
      return respondWithRpcError(c, 'Banner pull', error)
    }
    const pulls = (data ?? []) as Array<{
      pull_id: string
      inventory_id: string
      card_id: string
      card_name: string
      card_rarity: string
      card_image_url: string | null
      pity_triggered?: string | null
      sr_counter?: number
      ssr_counter?: number
      ur_counter?: number
      is_duplicate?: boolean
      ticket_bonus?: number
    }>
    const lastPull = pulls.at(-1)
    const bonusTickets = pulls.reduce((sum, p) => sum + Number(p.ticket_bonus ?? 0), 0)
    const walletResult = await supabaseAdmin
      .from('wallets')
      .select('tickets')
      .eq('user_id', userId)
      .maybeSingle()
    const ticketsAfter = walletResult?.data?.tickets ?? 0
    return c.json(
      {
        pulls,
        pull: pulls[0] ?? null,
        bonusTickets,
        ticketsAfter,
        pityState: lastPull
          ? {
              srCounter: Number(lastPull.sr_counter ?? 0),
              ssrCounter: Number(lastPull.ssr_counter ?? 0),
              urCounter: Number(lastPull.ur_counter ?? 0),
            }
          : null,
      },
      201,
    )
  } catch (err) {
    console.error('Banner pull handler threw:', {
      operation: 'Banner pull',
      error: err instanceof Error ? err.message : String(err),
      stack: err instanceof Error ? err.stack : undefined,
    })
    return c.json({ error: 'The operation could not be completed.' }, 500)
  }
})

homeRouter.get('/pulls/history', requireUser, async (c) => {
  const userId = c.get('auth').id
  const nowIso = new Date().toISOString()

  const { error: purgeError } = await supabaseAdmin
    .from('pull_history')
    .delete()
    .eq('user_id', userId)
    .lte('expires_at', nowIso)

  if (purgeError) {
    console.warn('Unable to purge expired pull history.', purgeError)
  }

  const [economyResult, historyResult] = await Promise.all([
    supabaseAdmin
      .from('economy_settings')
      .select('pull_history_retention_days')
      .eq('id', 1)
      .maybeSingle(),
    supabaseAdmin
      .from('pull_history')
      .select(
        'id, banner_id, banner_name, pull_count, tickets_spent, rarity_counts, cards_snapshot, source, created_at, expires_at',
      )
      .eq('user_id', userId)
      .gt('expires_at', nowIso)
      .order('created_at', { ascending: false })
      .limit(50),
  ])

  if (economyResult.error || historyResult.error) {
    console.error('Unable to load pull history.', economyResult.error ?? historyResult.error)
    return c.json({ error: 'No se pudo cargar el historial de tiradas.' }, 500)
  }

  const retentionDays = Number(economyResult.data?.pull_history_retention_days ?? 30)
  const entries = (historyResult.data ?? []).map((row) => ({
    id: row.id,
    bannerId: row.banner_id,
    bannerName: row.banner_name,
    pullCount: Number(row.pull_count),
    ticketsSpent: Number(row.tickets_spent),
    rarityCounts: (row.rarity_counts ?? {}) as Record<string, number>,
    cards: Array.isArray(row.cards_snapshot) ? row.cards_snapshot : [],
    source: row.source ?? 'site',
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  }))

  return c.json({ retentionDays, entries })
})
