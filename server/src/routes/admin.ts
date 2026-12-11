import { Router } from 'express'
import { z } from 'zod'
import { requireAdmin } from '../middleware/requireAdmin.js'
import { supabaseAdmin } from '../lib/supabaseAdmin.js'
import { env } from '../config/env.js'

const raritySchema = z.enum(['common', 'rare', 'epic', 'legendary', 'mythic'])
const httpsUrlSchema = z
  .string()
  .url()
  .refine((value) => /^https:\/\//i.test(value), 'Image URLs must use HTTPS.')

const cardInputSchema = z.object({
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  name: z.string().trim().min(1).max(100),
  series_name: z.string().trim().min(1).max(120),
  description: z.string().max(2000).default(''),
  image_url: httpsUrlSchema.nullable().default(null),
  rarity: raritySchema,
  is_active: z.boolean().default(true),
  is_untradeable: z.boolean().default(false),
})

const cardBatchSchema = z.object({
  cards: z.array(cardInputSchema).min(1).max(200).superRefine((cards, context) => {
    const seen = new Set<string>()
    cards.forEach((card, index) => {
      if (seen.has(card.slug)) {
        context.addIssue({
          code: 'custom',
          message: `Duplicate slug: ${card.slug}`,
          path: [index, 'slug'],
        })
      }
      seen.add(card.slug)
    })
  }),
})

const cardPatchSchema = cardInputSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, 'At least one field is required.')

const bannerRateSchema = z.object({
  rarity: raritySchema,
  rate: z.number().min(0).max(1),
})

const bannerRatesSchema = z
  .array(bannerRateSchema)
  .max(5)
  .superRefine((rates, context) => {
    const rarities = rates.map((item) => item.rarity)
    if (new Set(rarities).size !== rarities.length) {
      context.addIssue({ code: 'custom', message: 'Each rarity can only have one rate.' })
    }
    if (!rates.some((item) => item.rate > 0)) {
      context.addIssue({ code: 'custom', message: 'At least one rarity rate must be positive.' })
    }
  })

function isAllowedMediaImageUrl(value: string) {
  try {
    const url = new URL(value)
    if (url.username || url.password) return false
    if (url.protocol === 'https:') return true
    const supabaseUrl = new URL(env.SUPABASE_URL)
    return url.protocol === 'http:' &&
      supabaseUrl.protocol === 'http:' &&
      url.origin === supabaseUrl.origin
  } catch {
    return false
  }
}

const bannerImageUrlSchema = z
  .string()
  .url()
  .refine(isAllowedMediaImageUrl, 'Banner image URLs must use HTTPS or the configured local Supabase URL.')

const calendarDaySchema = z.object({
  day_of_month: z.number().int().min(1).max(31),
  reward_tickets: z.number().int().min(0).max(100),
  reward_coins: z.number().int().min(0).max(1_000_000),
  background_url: z.string().url()
    .refine(isAllowedMediaImageUrl, 'Image URLs must use HTTPS or the configured local Supabase URL.')
    .nullable(),
}).strict().refine(
  (day) => day.reward_tickets > 0 || day.reward_coins > 0,
  'Each day must grant tickets, coins, or both.',
)

const adventCalendarConfigSchema = z.object({
  days: z.array(calendarDaySchema).length(31),
}).superRefine(({ days }, context) => {
  const dayNumbers = new Set(days.map((day) => day.day_of_month))
  if (dayNumbers.size !== 31) {
    context.addIssue({ code: 'custom', message: 'Each calendar day must appear exactly once.', path: ['days'] })
    return
  }
  for (let day = 1; day <= 31; day += 1) {
    if (!dayNumbers.has(day)) {
      context.addIssue({ code: 'custom', message: `Calendar day ${day} is missing.`, path: ['days'] })
    }
  }
})

const pityConfigSchema = z
  .object({
    pity_enabled: z.boolean().default(true),
    sr_pity_threshold: z.number().int().min(1).max(500).default(10),
    sr_soft_pity_enabled: z.boolean().default(true),
    sr_soft_start: z.number().int().min(1).max(500).default(9),
    sr_soft_step: z.number().min(0).max(1).default(0.15),
    ssr_pity_threshold: z.number().int().min(1).max(1000).default(90),
    ssr_soft_pity_enabled: z.boolean().default(true),
    ssr_soft_start: z.number().int().min(1).max(1000).default(74),
    ssr_soft_step: z.number().min(0).max(1).default(0.02),
    ur_pity_threshold: z.number().int().min(1).max(2000).default(180),
    ur_soft_pity_enabled: z.boolean().default(true),
    ur_soft_start: z.number().int().min(1).max(2000).default(150),
    ur_soft_step: z.number().min(0).max(1).default(0.01),
    soft_pity_enabled: z.boolean().optional(),
    reset_ssr_on_ur: z.boolean().default(true),
    reset_lower_pities_on_higher_drop: z.boolean().default(true),
    pity_scope: z.enum(['per_banner', 'shared']).default('per_banner'),
  })
  .superRefine((value, context) => {
    if (value.sr_soft_pity_enabled && value.sr_soft_start > value.sr_pity_threshold) {
      context.addIssue({
        code: 'custom',
        message: 'El inicio de soft pity SR no puede superar el umbral duro de SR.',
        path: ['sr_soft_start'],
      })
    }
    if (value.ssr_soft_pity_enabled && value.ssr_soft_start > value.ssr_pity_threshold) {
      context.addIssue({
        code: 'custom',
        message: 'El inicio de soft pity SSR no puede superar el umbral duro de SSR.',
        path: ['ssr_soft_start'],
      })
    }
    if (value.ur_soft_pity_enabled && value.ur_soft_start > value.ur_pity_threshold) {
      context.addIssue({
        code: 'custom',
        message: 'El inicio de soft pity UR no puede superar el umbral duro de UR.',
        path: ['ur_soft_start'],
      })
    }
  })

const bannerInputSchema = z
  .object({
    slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    name: z.string().trim().min(1).max(100),
    description: z.string().max(1000).default(''),
    background_url: bannerImageUrlSchema.nullable().default(null),
    pool_mode: z.enum(['dynamic', 'selected']),
    is_active: z.boolean(),
    starts_at: z.string().refine((value) => !Number.isNaN(Date.parse(value))).nullable(),
    ends_at: z.string().refine((value) => !Number.isNaN(Date.parse(value))).nullable(),
    cost_tickets: z.number().int().min(1).max(100),
    daily_pull_limit: z.number().int().min(1).max(10),
    rates: bannerRatesSchema,
    featured_card_ids: z.array(z.string().uuid()).max(200),
    pool_card_ids: z.array(z.string().uuid()).max(2000),
    pity: pityConfigSchema.optional(),
  })
  .superRefine((value, context) => {
    if (
      value.starts_at &&
      value.ends_at &&
      Date.parse(value.ends_at) <= Date.parse(value.starts_at)
    ) {
      context.addIssue({ code: 'custom', message: 'End date must be after start date.', path: ['ends_at'] })
    }
    if (new Set(value.featured_card_ids).size !== value.featured_card_ids.length) {
      context.addIssue({ code: 'custom', message: 'Featured cards cannot repeat.', path: ['featured_card_ids'] })
    }
    if (new Set(value.pool_card_ids).size !== value.pool_card_ids.length) {
      context.addIssue({ code: 'custom', message: 'Pool cards cannot repeat.', path: ['pool_card_ids'] })
    }
    if (value.pool_mode === 'selected' && value.pool_card_ids.length === 0) {
      context.addIssue({ code: 'custom', message: 'A selected pool must contain at least one card.', path: ['pool_card_ids'] })
    }
  })

const questEventSchema = z.enum(['daily_gift', 'ticket_drop', 'banner_pull', 'minigame'])

const questInputSchema = z.object({
  quest_code: z.string().trim().regex(/^[a-z0-9_]{2,60}$/, 'Usa minúsculas, números y guiones bajos.'),
  title: z.string().trim().min(1).max(80),
  description: z.string().trim().max(300).default(''),
  event_type: questEventSchema,
  target: z.number().int().min(1).max(100),
  reward_tickets: z.number().int().min(0).max(100),
  reward_coins: z.number().int().min(0).max(100_000),
  is_active: z.boolean().default(true),
}).refine(
  (quest) => quest.reward_tickets > 0 || quest.reward_coins > 0,
  'La misión debe otorgar al menos tickets o monedas.',
)

const questPatchSchema = z.object({
  title: z.string().trim().min(1).max(80).optional(),
  description: z.string().trim().max(300).optional(),
  event_type: questEventSchema.optional(),
  target: z.number().int().min(1).max(100).optional(),
  reward_tickets: z.number().int().min(0).max(100).optional(),
  reward_coins: z.number().int().min(0).max(100_000).optional(),
  is_active: z.boolean().optional(),
}).refine((value) => Object.keys(value).length > 0, 'At least one field is required.')

const permanentBannerInputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().max(1000).default(''),
  background_url: bannerImageUrlSchema.nullable().default(null),
  is_active: z.boolean(),
  cost_tickets: z.number().int().min(1).max(100),
  daily_pull_limit: z.number().int().min(1).max(10),
  rates: bannerRatesSchema,
  pity: pityConfigSchema.optional(),
})

const adminGrantCardsSchema = z.object({
  card_ids: z.array(z.string().uuid()).min(1).max(50),
  quantity: z.number().int().min(1).max(10).default(1),
})

const economySettingsSchema = z.object({
  drop_daily_limit: z.number().int().min(1).max(10000),
  drop_interval_minutes: z.number().int().min(1).max(1440),
  drop_max_pending: z.number().int().min(1).max(100),
  daily_gift_tickets: z.number().int().min(1).max(1000),
  pull_history_retention_days: z.number().int().min(1).max(365).default(30),
  notification_retention_days: z.number().int().min(1).max(365).default(30),
})

const minigameConfigPatchSchema = z
  .object({
    title: z.string().trim().min(1).max(80).optional(),
    description: z.string().trim().max(300).optional(),
    reward_type: z.enum(['tickets', 'coins', 'both']).optional(),
    reward_tickets: z.number().int().min(0).max(1000).optional(),
    reward_coins: z.number().int().min(0).max(100000).optional(),
    rounds_count: z.number().int().min(1).max(20).optional(),
    time_limit_seconds: z.number().int().min(0).max(3600).optional(),
    attempts_limit: z.number().int().min(1).max(15).optional(),
    pairs_count: z.number().int().min(2).max(12).optional(),
    is_active: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'At least one field is required.')

export const adminRouter = Router()

adminRouter.use(requireAdmin)

adminRouter.get('/me', (_request, response) => {
  response.json({ isAdmin: true })
})

adminRouter.get('/advent-calendar', async (_request, response) => {
  const eventYear = new Date().getUTCFullYear()
  const [rewards, claims] = await Promise.all([
    supabaseAdmin
      .from('advent_calendar_rewards')
      .select('day_of_month, reward_tickets, reward_coins, background_url')
      .order('day_of_month'),
    supabaseAdmin
      .from('advent_calendar_claims')
      .select('day_of_month')
      .eq('event_year', eventYear),
  ])

  if (rewards.error || claims.error) {
    console.error('Unable to load advent calendar configuration.', rewards.error ?? claims.error)
    response.status(500).json({ error: 'Unable to load the advent calendar configuration.' })
    return
  }
  if (rewards.data.length !== 31 || rewards.data.some((day, index) => day.day_of_month !== index + 1)) {
    console.error('Advent calendar configuration does not contain all 31 days.')
    response.status(500).json({ error: 'The advent calendar configuration is incomplete.' })
    return
  }
  const claimedDays = new Set(claims.data.map((claim) => claim.day_of_month))
  response.json({
    days: rewards.data.map((day) => ({
      ...day,
      reward_locked: false,
      has_claims: claimedDays.has(day.day_of_month),
    })),
  })
})

adminRouter.put('/advent-calendar', async (request, response) => {
  const parsed = adventCalendarConfigSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({
      error: 'Invalid advent calendar configuration.',
      details: parsed.error.flatten(),
    })
    return
  }

  const eventYear = new Date().getUTCFullYear()
  const { data: claims, error: claimsError } = await supabaseAdmin
    .from('advent_calendar_claims')
    .select('day_of_month')
    .eq('event_year', eventYear)
  if (claimsError) {
    console.error('Unable to validate advent calendar reward edits.', claimsError)
    response.status(500).json({ error: 'Unable to validate reward edit permissions.' })
    return
  }
  const claimedDays = new Set(claims.map((claim) => claim.day_of_month))

  const { data, error } = await supabaseAdmin
    .from('advent_calendar_rewards')
    .upsert(parsed.data.days, { onConflict: 'day_of_month' })
    .select('day_of_month, reward_tickets, reward_coins, background_url')

  if (error) {
    console.error('Unable to save advent calendar configuration.', error)
    response.status(500).json({ error: 'Unable to save the advent calendar configuration.' })
    return
  }
  if (data.length !== 31) {
    console.error('Advent calendar update did not return all 31 days.')
    response.status(500).json({ error: 'The saved advent calendar configuration is incomplete.' })
    return
  }
  response.json({
    days: data.map((day) => ({
      ...day,
      reward_locked: false,
      has_claims: claimedDays.has(day.day_of_month),
    })),
  })
})

adminRouter.get('/quests', async (_request, response) => {
  const { data, error } = await supabaseAdmin
    .from('daily_quests')
    .select('id, quest_code, title, description, event_type, target, reward_tickets, reward_coins, is_active, created_at')
    .order('created_at', { ascending: true })

  if (error) {
    console.error('Unable to load daily quests.', error)
    response.status(500).json({ error: 'No se pudieron cargar las misiones diarias.' })
    return
  }
  response.json({ quests: data ?? [] })
})

adminRouter.post('/quests', async (request, response) => {
  const parsed = questInputSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Datos de misión inválidos.' })
    return
  }
  const { data, error } = await supabaseAdmin
    .from('daily_quests')
    .insert(parsed.data)
    .select('id, quest_code, title, description, event_type, target, reward_tickets, reward_coins, is_active, created_at')
    .single()

  if (error) {
    if (error.code === '23505') {
      response.status(409).json({ error: 'Ya existe una misión con ese código.' })
      return
    }
    console.error('Unable to create daily quest.', error)
    response.status(400).json({ error: 'No se pudo crear la misión diaria.' })
    return
  }
  response.status(201).json({ quest: data })
})

adminRouter.patch('/quests/:id', async (request, response) => {
  const id = z.string().uuid().safeParse(request.params.id)
  const parsed = questPatchSchema.safeParse(request.body)
  if (!id.success || !parsed.success) {
    response.status(400).json({ error: 'Actualización de misión inválida.' })
    return
  }

  const { data: existing, error: fetchError } = await supabaseAdmin
    .from('daily_quests')
    .select('reward_tickets, reward_coins')
    .eq('id', id.data)
    .maybeSingle()
  if (fetchError) {
    console.error('Unable to verify daily quest.', fetchError)
    response.status(500).json({ error: 'No se pudo verificar la misión.' })
    return
  }
  if (!existing) {
    response.status(404).json({ error: 'Misión no encontrada.' })
    return
  }
  const nextTickets = parsed.data.reward_tickets ?? existing.reward_tickets
  const nextCoins = parsed.data.reward_coins ?? existing.reward_coins
  if (nextTickets <= 0 && nextCoins <= 0) {
    response.status(400).json({ error: 'La misión debe otorgar al menos tickets o monedas.' })
    return
  }

  const { data, error } = await supabaseAdmin
    .from('daily_quests')
    .update(parsed.data)
    .eq('id', id.data)
    .select('id, quest_code, title, description, event_type, target, reward_tickets, reward_coins, is_active, created_at')
    .single()

  if (error) {
    console.error('Unable to update daily quest.', error)
    response.status(400).json({ error: 'No se pudo actualizar la misión diaria.' })
    return
  }
  response.json({ quest: data })
})

adminRouter.delete('/quests/:id', async (request, response) => {
  const id = z.string().uuid().safeParse(request.params.id)
  if (!id.success) {
    response.status(400).json({ error: 'ID de misión inválido.' })
    return
  }
  const { data, error } = await supabaseAdmin
    .from('daily_quests')
    .delete()
    .eq('id', id.data)
    .select('id')
    .maybeSingle()

  if (error) {
    console.error('Unable to delete daily quest.', error)
    response.status(409).json({ error: 'No se pudo eliminar la misión diaria.' })
    return
  }
  if (!data) {
    response.status(404).json({ error: 'Misión no encontrada.' })
    return
  }
  response.json({ deleted: true })
})

adminRouter.get('/cards', async (_request, response) => {
  const cards = []
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabaseAdmin
      .from('cards')
      .select('id, slug, name, series_name, description, image_url, rarity, is_active, is_untradeable, created_at')
      .order('created_at', { ascending: false })
      .range(offset, offset + 999)

    if (error) {
      console.error('Unable to load admin card catalog.', error)
      response.status(500).json({ error: 'Unable to load cards.' })
      return
    }

    cards.push(...data)
    if (data.length < 1000) break
  }
  response.json({ cards })
})

adminRouter.get('/cards/slugs', async (_request, response) => {
  const slugs: string[] = []
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabaseAdmin
      .from('cards')
      .select('slug')
      .order('slug', { ascending: true })
      .range(offset, offset + 999)

    if (error) {
      console.error('Unable to load card slugs for catalog import.', error)
      response.status(500).json({ error: 'Unable to load existing card slugs.' })
      return
    }

    slugs.push(...data.map((card) => card.slug))
    if (data.length < 1000) break
  }
  response.json({ slugs })
})

adminRouter.post('/cards', async (request, response) => {
  const parsed = cardInputSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({ error: 'Invalid card data.', details: parsed.error.flatten() })
    return
  }

  const { data, error } = await supabaseAdmin
    .from('cards')
    .insert(parsed.data)
    .select()
    .single()

  if (error) {
    console.error('Unable to create card.', error)
    response.status(400).json({ error: 'Unable to create card. Check the slug and card fields.' })
    return
  }
  response.status(201).json({ card: data })
})

adminRouter.post('/cards/batch', async (request, response) => {
  const parsed = cardBatchSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({ error: 'Invalid card batch.', details: parsed.error.flatten() })
    return
  }

  const { data, error } = await supabaseAdmin
    .from('cards')
    .upsert(parsed.data.cards, { onConflict: 'slug', ignoreDuplicates: true })
    .select('id, slug, name, series_name, description, image_url, rarity, is_active, is_untradeable, created_at')

  if (error) {
    console.error('Unable to import card batch.', error)
    response.status(400).json({ error: 'Unable to import this card batch. Check the card fields.' })
    return
  }
  response.status(201).json({
    inserted: data.length,
    skipped: parsed.data.cards.length - data.length,
  })
})

adminRouter.patch('/cards/:id', async (request, response) => {
  const id = z.string().uuid().safeParse(request.params.id)
  const parsed = cardPatchSchema.safeParse(request.body)
  if (!id.success || !parsed.success) {
    response.status(400).json({ error: 'Invalid card update.' })
    return
  }

  const { data, error } = await supabaseAdmin
    .from('cards')
    .update(parsed.data)
    .eq('id', id.data)
    .select()
    .maybeSingle()

  if (error) {
    console.error('Unable to update card.', error)
    response.status(400).json({ error: 'Unable to update card.' })
    return
  }
  if (!data) {
    response.status(404).json({ error: 'Card not found.' })
    return
  }
  response.json({ card: data })
})

adminRouter.delete('/cards/:id', async (request, response) => {
  const id = z.string().uuid().safeParse(request.params.id)
  if (!id.success) {
    response.status(400).json({ error: 'Invalid card ID.' })
    return
  }

  const { data, error } = await supabaseAdmin
    .from('cards')
    .delete()
    .eq('id', id.data)
    .select('id')
    .maybeSingle()

  if (error) {
    console.error('Unable to delete card.', error)
    response.status(409).json({
      error: 'This card cannot be deleted while it is referenced by a collection or transaction.',
    })
    return
  }
  if (!data) {
    response.status(404).json({ error: 'Card not found.' })
    return
  }
  response.json({ deleted: true })
})

adminRouter.get('/banners', async (_request, response) => {
  const { data, error } = await supabaseAdmin
    .from('banners')
    .select(
      'id, slug, name, description, background_url, pool_mode, is_active, starts_at, ends_at, cost_tickets, daily_pull_limit, pity_enabled, sr_pity_threshold, sr_soft_pity_enabled, sr_soft_start, sr_soft_step, ssr_pity_threshold, ssr_soft_pity_enabled, soft_pity_enabled, ssr_soft_start, ssr_soft_step, ur_pity_threshold, ur_soft_pity_enabled, ur_soft_start, ur_soft_step, reset_ssr_on_ur, reset_lower_pities_on_higher_drop, pity_scope, banner_rates(rarity, rate), banner_pool_cards(card_id), banner_featured_cards(card_id, display_order)',
    )
    .eq('kind', 'limited')
    .order('created_at', { ascending: false })

  if (error) {
    console.error('Unable to load admin banners.', error)
    response.status(500).json({ error: 'Unable to load limited banners.' })
    return
  }
  response.json({ banners: data })
})

adminRouter.get('/banners/permanent', async (_request, response) => {
  const { data, error } = await supabaseAdmin
    .from('banners')
    .select(
      'id, slug, name, description, background_url, is_active, cost_tickets, daily_pull_limit, pity_enabled, sr_pity_threshold, sr_soft_pity_enabled, sr_soft_start, sr_soft_step, ssr_pity_threshold, ssr_soft_pity_enabled, soft_pity_enabled, ssr_soft_start, ssr_soft_step, ur_pity_threshold, ur_soft_pity_enabled, ur_soft_start, ur_soft_step, reset_ssr_on_ur, reset_lower_pities_on_higher_drop, pity_scope, banner_rates(rarity, rate)',
    )
    .eq('kind', 'permanent')
    .maybeSingle()

  if (error) {
    console.error('Unable to load the permanent banner.', error)
    response.status(500).json({ error: 'Unable to load the permanent banner.' })
    return
  }
  if (!data) {
    response.status(404).json({ error: 'Permanent banner not found.' })
    return
  }
  response.json({ banner: data })
})

adminRouter.put('/banners/permanent', async (request, response) => {
  const parsed = permanentBannerInputSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({ error: 'Invalid permanent banner data.', details: parsed.error.flatten() })
    return
  }

  const { error } = await supabaseAdmin.rpc('admin_save_permanent_banner', {
    p_name: parsed.data.name,
    p_description: parsed.data.description,
    p_background_url: parsed.data.background_url,
    p_is_active: parsed.data.is_active,
    p_cost_tickets: parsed.data.cost_tickets,
    p_daily_pull_limit: parsed.data.daily_pull_limit,
    p_rates: parsed.data.rates,
    p_pity: parsed.data.pity ?? {},
  })
  if (error) {
    if (error.code === 'P0001') {
      response.status(400).json({ error: error.message })
      return
    }
    console.error('Unable to save the permanent banner.', error)
    response.status(500).json({ error: 'Unable to save the permanent banner.' })
    return
  }
  response.json({ saved: true })
})

adminRouter.get('/banners/permanent/rates', async (_request, response) => {
  const { data: banner, error: bannerError } = await supabaseAdmin
    .from('banners')
    .select('id')
    .eq('kind', 'permanent')
    .maybeSingle()
  if (bannerError) {
    console.error('Unable to load permanent banner.', bannerError)
    response.status(500).json({ error: 'Unable to load the permanent banner.' })
    return
  }
  if (!banner) {
    response.status(404).json({ error: 'Permanent banner not found.' })
    return
  }
  const { data, error } = await supabaseAdmin
    .from('banner_rates')
    .select('rarity, rate')
    .eq('banner_id', banner.id)
  if (error) {
    console.error('Unable to load permanent banner rates.', error)
    response.status(500).json({ error: 'Unable to load permanent banner rates.' })
    return
  }
  response.json({ rates: data })
})

adminRouter.put('/banners/permanent/rates', async (request, response) => {
  const parsed = z.object({ rates: bannerRatesSchema }).safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({ error: 'Invalid banner rates.', details: parsed.error.flatten() })
    return
  }
  const { error } = await supabaseAdmin.rpc('admin_save_permanent_banner_rates', {
    p_rates: parsed.data.rates,
  })
  if (error) {
    if (error.code === 'P0001') {
      response.status(400).json({ error: error.message })
      return
    }
    console.error('Unable to save permanent banner rates.', error)
    response.status(500).json({ error: 'Unable to save permanent banner rates.' })
    return
  }
  response.json({ saved: true })
})

async function saveLimitedBanner(
  bannerId: string | null,
  request: Parameters<import('express').RequestHandler>[0],
  response: Parameters<import('express').RequestHandler>[1],
) {
  const parsed = bannerInputSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({ error: 'Invalid banner data.', details: parsed.error.flatten() })
    return
  }

  const banner = parsed.data
  const { data, error } = await supabaseAdmin.rpc('admin_save_limited_banner', {
    p_banner_id: bannerId,
    p_slug: banner.slug,
    p_name: banner.name,
    p_description: banner.description,
    p_background_url: banner.background_url,
    p_pool_mode: banner.pool_mode,
    p_is_active: banner.is_active,
    p_starts_at: banner.starts_at,
    p_ends_at: banner.ends_at,
    p_cost_tickets: banner.cost_tickets,
    p_daily_pull_limit: banner.daily_pull_limit,
    p_rates: banner.rates,
    p_featured_card_ids: banner.featured_card_ids,
    p_pool_card_ids: banner.pool_card_ids,
    p_pity: banner.pity ?? {},
  })

  if (error) {
    if (error.code === 'P0001') {
      response.status(400).json({ error: error.message })
      return
    }
    if (error.code === '23505') {
      response.status(409).json({ error: 'A banner with this slug already exists.' })
      return
    }
    if (error.code === '23503' || error.code === '23514') {
      response.status(400).json({ error: 'Banner configuration references invalid cards or values.' })
      return
    }
    console.error('Unable to save limited banner.', error)
    response.status(500).json({ error: 'Unable to save the limited banner.' })
    return
  }
  response.status(bannerId ? 200 : 201).json({ bannerId: data })
}

adminRouter.post('/banners', async (request, response) => {
  await saveLimitedBanner(null, request, response)
})

adminRouter.patch('/banners/:id', async (request, response) => {
  const bannerId = z.string().uuid().safeParse(request.params.id)
  if (!bannerId.success) {
    response.status(400).json({ error: 'Invalid banner ID.' })
    return
  }
  await saveLimitedBanner(bannerId.data, request, response)
})

adminRouter.get('/users', async (_request, response) => {
  const profiles: Array<{
    id: string
    handle: string
    display_name: string
    avatar_url: string | null
    created_at: string
  }> = []

  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabaseAdmin
      .from('profiles')
      .select('id, handle, display_name, avatar_url, created_at')
      .order('created_at', { ascending: false })
      .range(offset, offset + 999)

    if (error) {
      console.error('Unable to load registered users.', error)
      response.status(500).json({ error: 'No se pudieron cargar los usuarios.' })
      return
    }

    profiles.push(...(data ?? []))
    if ((data ?? []).length < 1000) break
  }

  const [rolesResult, walletsResult] = await Promise.all([
    supabaseAdmin.from('user_roles').select('user_id, role'),
    supabaseAdmin.from('wallets').select('user_id, tickets, coins'),
  ])

  if (rolesResult.error || walletsResult.error) {
    console.error('Unable to load user metadata.', rolesResult.error ?? walletsResult.error)
    response.status(500).json({ error: 'No se pudieron cargar los datos de usuarios.' })
    return
  }

  const cardCounts = new Map<string, number>()
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabaseAdmin
      .from('user_cards')
      .select('user_id')
      .range(offset, offset + 999)

    if (error) {
      console.error('Unable to load user card counts.', error)
      break
    }

    for (const row of data ?? []) {
      const uid = String(row.user_id)
      cardCounts.set(uid, (cardCounts.get(uid) ?? 0) + 1)
    }
    if ((data ?? []).length < 1000) break
  }

  const rolesByUser = new Map(
    (rolesResult.data ?? []).map((row) => [String(row.user_id), String(row.role)]),
  )
  const walletsByUser = new Map(
    (walletsResult.data ?? []).map((row) => [
      String(row.user_id),
      { tickets: Number(row.tickets ?? 0), coins: Number(row.coins ?? 0) },
    ]),
  )

  response.json({
    users: profiles.map((profile) => {
      const wallet = walletsByUser.get(profile.id) ?? { tickets: 0, coins: 0 }
      return {
        ...profile,
        role: rolesByUser.get(profile.id) ?? 'user',
        cards_count: cardCounts.get(profile.id) ?? 0,
        tickets: wallet.tickets,
        coins: wallet.coins,
      }
    }),
  })
})

adminRouter.post('/users/:userId/cards', async (request, response) => {
  const userId = z.string().uuid().safeParse(request.params.userId)
  const parsed = adminGrantCardsSchema.safeParse(request.body)
  if (!userId.success || !parsed.success) {
    response.status(400).json({ error: 'Datos inválidos para asignar cartas.' })
    return
  }

  const uniqueCardIds = [...new Set(parsed.data.card_ids)]
  const [profileCheck, cardsCheck] = await Promise.all([
    supabaseAdmin.from('profiles').select('id').eq('id', userId.data).maybeSingle(),
    supabaseAdmin.from('cards').select('id').in('id', uniqueCardIds),
  ])

  if (profileCheck.error || cardsCheck.error) {
    console.error('Unable to validate card grant.', profileCheck.error ?? cardsCheck.error)
    response.status(500).json({ error: 'No se pudo validar el usuario o las cartas.' })
    return
  }
  if (!profileCheck.data) {
    response.status(404).json({ error: 'Usuario no encontrado.' })
    return
  }
  if ((cardsCheck.data ?? []).length !== uniqueCardIds.length) {
    response.status(400).json({ error: 'Una o más cartas seleccionadas no existen.' })
    return
  }

  const rows: Array<{ user_id: string; card_id: string; acquired_via: 'admin_grant' }> = []
  for (const cardId of uniqueCardIds) {
    for (let copy = 0; copy < parsed.data.quantity; copy += 1) {
      rows.push({
        user_id: userId.data,
        card_id: cardId,
        acquired_via: 'admin_grant',
      })
    }
  }

  const { error: insertError } = await supabaseAdmin.from('user_cards').insert(rows)
  if (insertError) {
    console.error('Unable to grant cards to user.', insertError)
    response.status(500).json({ error: 'No se pudieron asignar las cartas.' })
    return
  }

  response.status(201).json({ grantedCount: rows.length, userId: userId.data })
})

adminRouter.get('/economy', async (_request, response) => {
  const { data, error } = await supabaseAdmin
    .from('economy_settings')
    .select('drop_daily_limit, drop_interval_minutes, drop_max_pending, daily_gift_tickets, pull_history_retention_days, notification_retention_days, updated_at')
    .eq('id', 1)
    .maybeSingle()

  if (error) {
    console.error('Unable to load economy settings.', error)
    response.status(500).json({ error: 'No se pudo cargar la configuración económica.' })
    return
  }

  response.json({
    settings: data ?? {
      drop_daily_limit: 100,
      drop_interval_minutes: 5,
      drop_max_pending: 3,
      daily_gift_tickets: 10,
      pull_history_retention_days: 30,
      notification_retention_days: 30,
      updated_at: new Date().toISOString(),
    },
  })
})

adminRouter.put('/economy', async (request, response) => {
  const parsed = economySettingsSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({ error: 'Parámetros de economía inválidos.', details: parsed.error.flatten() })
    return
  }

  const { data, error } = await supabaseAdmin
    .from('economy_settings')
    .upsert({ id: 1, ...parsed.data, updated_at: new Date().toISOString() }, { onConflict: 'id' })
    .select('drop_daily_limit, drop_interval_minutes, drop_max_pending, daily_gift_tickets, pull_history_retention_days, notification_retention_days, updated_at')
    .single()

  if (error) {
    console.error('Unable to save economy settings.', error)
    response.status(500).json({ error: 'No se pudo guardar la configuración económica.' })
    return
  }

  response.json({ settings: data })
})

adminRouter.get('/minigames', async (_request, response) => {
  const { data, error } = await supabaseAdmin
    .from('minigame_configs')
    .select('game_code, title, description, reward_type, reward_tickets, reward_coins, rounds_count, time_limit_seconds, attempts_limit, pairs_count, is_active, updated_at')
    .order('game_code')

  if (error) {
    console.error('Unable to load minigame configs.', error)
    response.status(500).json({ error: 'No se pudo cargar la configuración de minijuegos.' })
    return
  }

  response.json({ minigames: data ?? [] })
})

adminRouter.patch('/minigames/:gameCode', async (request, response) => {
  const gameCode = z.enum(['guess_character', 'silhouette_express', 'memory', 'series_trivia']).safeParse(request.params.gameCode)
  const parsed = minigameConfigPatchSchema.safeParse(request.body)
  if (!gameCode.success || !parsed.success) {
    response.status(400).json({ error: 'Configuración de minijuego inválida.' })
    return
  }

  const { data: existing, error: fetchError } = await supabaseAdmin
    .from('minigame_configs')
    .select('reward_type, reward_tickets, reward_coins')
    .eq('game_code', gameCode.data)
    .maybeSingle()

  if (fetchError) {
    console.error('Unable to load existing minigame config.', fetchError)
    response.status(500).json({ error: 'No se pudo verificar el minijuego.' })
    return
  }
  if (!existing) {
    response.status(404).json({ error: 'Minijuego no encontrado.' })
    return
  }

  const nextType = parsed.data.reward_type ?? existing.reward_type
  const nextTickets = parsed.data.reward_tickets ?? existing.reward_tickets
  const nextCoins = parsed.data.reward_coins ?? existing.reward_coins
  if (
    (nextType === 'tickets' && nextTickets <= 0) ||
    (nextType === 'coins' && nextCoins <= 0) ||
    (nextType === 'both' && (nextTickets <= 0 || nextCoins <= 0))
  ) {
    response.status(400).json({ error: 'La recompensa seleccionada debe ser mayor que 0 para el tipo elegido.' })
    return
  }

  const { data, error } = await supabaseAdmin
    .from('minigame_configs')
    .update({ ...parsed.data, updated_at: new Date().toISOString() })
    .eq('game_code', gameCode.data)
    .select('game_code, title, description, reward_type, reward_tickets, reward_coins, rounds_count, time_limit_seconds, attempts_limit, pairs_count, is_active, updated_at')
    .single()

  if (error) {
    console.error('Unable to update minigame config.', error)
    response.status(400).json({ error: 'No se pudo actualizar la configuración del minijuego.' })
    return
  }

  response.json({ minigame: data })
})

// ── Medal admin routes ──────────────────────────────────────────────

const medalFrameStyleSchema = z.enum(['classic', 'ornate', 'modern'])

const medalInputSchema = z.object({
  series_name: z.string().trim().min(1).max(120),
  center_image_url: z.string().url().nullable(),
  primary_color: z.string().trim().min(1).max(20).default('#7c3aed'),
  accent_color: z.string().trim().min(1).max(20).default('#fbbf24'),
  frame_style: medalFrameStyleSchema.default('classic'),
  unlockable_title_id: z.string().uuid().nullable(),
})

const medalPatchSchema = medalInputSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  'At least one field is required.',
)

const milestoneInputSchema = z.object({
  milestone_pct: z.union([z.literal(25), z.literal(50), z.literal(100)]),
  reward_tickets: z.number().int().min(0).max(100).default(0),
  reward_coins: z.number().int().min(0).max(1_000_000).default(0),
  title_item_id: z.string().uuid().nullable(),
})

const milestonesBatchSchema = z.array(milestoneInputSchema)

adminRouter.get('/medals', async (_request, response) => {
  const { data: medals, error: medalsError } = await supabaseAdmin
    .from('franchise_medals')
    .select('id, series_name, center_image_url, primary_color, accent_color, frame_style, unlockable_title_id, created_at, updated_at')
    .order('series_name')

  if (medalsError) {
    console.error('Unable to load franchise medals.', medalsError)
    response.status(500).json({ error: 'Unable to load franchise medals.' })
    return
  }

  const franchiseIds = (medals ?? []).map((m) => m.id)
  const milestonesResult = franchiseIds.length > 0
    ? await supabaseAdmin
        .from('franchise_milestones')
        .select('franchise_id, milestone_pct, reward_tickets, reward_coins, title_item_id')
        .in('franchise_id', franchiseIds)
    : { data: [], error: null }

  if (milestonesResult.error) {
    console.error('Unable to load franchise milestones.', milestonesResult.error)
    response.status(500).json({ error: 'Unable to load milestones.' })
    return
  }

  const milestonesByFranchise = new Map<string, any[]>()
  for (const ms of milestonesResult.data ?? []) {
    const list = milestonesByFranchise.get(ms.franchise_id) ?? []
    list.push(ms)
    milestonesByFranchise.set(ms.franchise_id, list)
  }

  response.json({
    medals: (medals ?? []).map((medal) => ({
      ...medal,
      milestones: milestonesByFranchise.get(medal.id) ?? [],
    })),
  })
})

adminRouter.post('/medals', async (request, response) => {
  const parsed = medalInputSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({ error: 'Datos de medalla inválidos.', details: parsed.error.flatten() })
    return
  }

  const { data, error } = await supabaseAdmin
    .from('franchise_medals')
    .insert(parsed.data)
    .select()
    .single()

  if (error) {
    if (error.code === '23505') {
      response.status(409).json({ error: 'Ya existe una medalla para esta franquicia.' })
      return
    }
    console.error('Unable to create franchise medal.', error)
    response.status(500).json({ error: 'Unable to create franchise medal.' })
    return
  }
  response.status(201).json({ medal: data })
})

adminRouter.patch('/medals/:id', async (request, response) => {
  const id = z.string().uuid().safeParse(request.params.id)
  const parsed = medalPatchSchema.safeParse(request.body)
  if (!id.success || !parsed.success) {
    response.status(400).json({ error: 'Datos de actualización de medalla inválidos.' })
    return
  }

  const { data, error } = await supabaseAdmin
    .from('franchise_medals')
    .update(parsed.data)
    .eq('id', id.data)
    .select()
    .maybeSingle()

  if (error) {
    console.error('Unable to update franchise medal.', error)
    response.status(500).json({ error: 'Unable to update franchise medal.' })
    return
  }
  if (!data) {
    response.status(404).json({ error: 'Medalla no encontrada.' })
    return
  }
  response.json({ medal: data })
})

adminRouter.delete('/medals/:id', async (request, response) => {
  const id = z.string().uuid().safeParse(request.params.id)
  if (!id.success) {
    response.status(400).json({ error: 'ID de medalla inválido.' })
    return
  }

  const { error } = await supabaseAdmin
    .from('franchise_medals')
    .delete()
    .eq('id', id.data)

  if (error) {
    console.error('Unable to delete franchise medal.', error)
    response.status(500).json({ error: 'Unable to delete franchise medal.' })
    return
  }
  response.json({ deleted: true })
})

adminRouter.get('/medals/:id/milestones', async (request, response) => {
  const id = z.string().uuid().safeParse(request.params.id)
  if (!id.success) {
    response.status(400).json({ error: 'ID de medalla inválido.' })
    return
  }

  const { data, error } = await supabaseAdmin
    .from('franchise_milestones')
    .select('id, franchise_id, milestone_pct, reward_tickets, reward_coins, title_item_id')
    .eq('franchise_id', id.data)
    .order('milestone_pct')

  if (error) {
    console.error('Unable to load milestones.', error)
    response.status(500).json({ error: 'Unable to load milestones.' })
    return
  }
  response.json({ milestones: data ?? [] })
})

adminRouter.patch('/medals/:id/milestones', async (request, response) => {
  const id = z.string().uuid().safeParse(request.params.id)
  const parsed = milestonesBatchSchema.safeParse(request.body)
  if (!id.success || !parsed.success) {
    response.status(400).json({ error: 'Datos de hitos inválidos.' })
    return
  }

  const { error: deleteError } = await supabaseAdmin
    .from('franchise_milestones')
    .delete()
    .eq('franchise_id', id.data)

  if (deleteError) {
    console.error('Unable to replace milestones.', deleteError)
    response.status(500).json({ error: 'Unable to replace milestones.' })
    return
  }

  if (parsed.data.length > 0) {
    const { error: insertError } = await supabaseAdmin
      .from('franchise_milestones')
      .insert(parsed.data.map((ms) => ({ ...ms, franchise_id: id.data })))

    if (insertError) {
      console.error('Unable to insert milestones.', insertError)
      response.status(500).json({ error: 'Unable to insert milestones.' })
      return
    }
  }

  response.json({ saved: true })
})

adminRouter.get('/items', async (_request, response) => {
  const { data, error } = await supabaseAdmin
    .from('profile_items')
    .select('id, item_type, slug, name, description, display_text, image_url, color, is_active')
    .order('item_type', { ascending: true })
    .order('name', { ascending: true })

  if (error) {
    console.error('Unable to load profile items.', error)
    response.status(500).json({ error: 'Unable to load profile items.' })
    return
  }
  response.json({ items: data ?? [] })
})

const assignMedalSchema = z.object({
  franchise_id: z.string().uuid(),
})

adminRouter.get('/users/:userId/medals', async (request, response) => {
  const userId = z.string().uuid().safeParse(request.params.userId)
  if (!userId.success) {
    response.status(400).json({ error: 'ID de usuario inválido.' })
    return
  }

  const { data, error } = await supabaseAdmin
    .from('user_franchise_medals')
    .select(`
      franchise_id,
      medal_earned,
      medal_earned_at,
      franchise:franchise_medals(id, series_name, center_image_url, primary_color, accent_color, frame_style, unlockable_title_id)
    `)
    .eq('user_id', userId.data)
    .order('series_name', { foreignTable: 'franchise_medals' })

  if (error) {
    console.error('Unable to load user medals.', error)
    response.status(500).json({ error: 'Unable to load user medals.' })
    return
  }
  response.json({ medals: data ?? [] })
})

adminRouter.post('/users/:userId/medals', async (request, response) => {
  const userId = z.string().uuid().safeParse(request.params.userId)
  const parsed = assignMedalSchema.safeParse(request.body)
  if (!userId.success || !parsed.success) {
    response.status(400).json({ error: 'Datos de asignación de medalla inválidos.' })
    return
  }

  const [profileCheck, medalCheck, existingCheck] = await Promise.all([
    supabaseAdmin.from('profiles').select('id').eq('id', userId.data).maybeSingle(),
    supabaseAdmin.from('franchise_medals').select('id').eq('id', parsed.data.franchise_id).maybeSingle(),
    supabaseAdmin.from('user_franchise_medals').select('id').eq('user_id', userId.data).eq('franchise_id', parsed.data.franchise_id).maybeSingle(),
  ])

  if (profileCheck.error || medalCheck.error) {
    console.error('Unable to validate medal assignment.', profileCheck.error ?? medalCheck.error)
    response.status(500).json({ error: 'Unable to validate medal assignment.' })
    return
  }
  if (!profileCheck.data) {
    response.status(404).json({ error: 'Usuario no encontrado.' })
    return
  }
  if (!medalCheck.data) {
    response.status(404).json({ error: 'Medalla no encontrada.' })
    return
  }
  if (existingCheck.data) {
    response.status(409).json({ error: 'El usuario ya posee esta medalla.' })
    return
  }

  const { error: insertError } = await supabaseAdmin
    .from('user_franchise_medals')
    .insert({ user_id: userId.data, franchise_id: parsed.data.franchise_id, medal_earned: true, medal_earned_at: new Date().toISOString() })

  if (insertError) {
    console.error('Unable to assign medal.', insertError)
    response.status(500).json({ error: 'Unable to assign medal.' })
    return
  }
  response.status(201).json({ assigned: true, user_id: userId.data, franchise_id: parsed.data.franchise_id })
})

adminRouter.delete('/users/:userId/medals/:medalId', async (request, response) => {
  const userId = z.string().uuid().safeParse(request.params.userId)
  const medalId = z.string().uuid().safeParse(request.params.medalId)
  if (!userId.success || !medalId.success) {
    response.status(400).json({ error: 'IDs inválidos.' })
    return
  }

  const { error } = await supabaseAdmin
    .from('user_franchise_medals')
    .delete()
    .eq('user_id', userId.data)
    .eq('franchise_id', medalId.data)

  if (error) {
    console.error('Unable to remove medal.', error)
    response.status(500).json({ error: 'Unable to remove medal.' })
    return
  }
  response.json({ removed: true })
})

adminRouter.get('/franchises', async (_request, response) => {
  const { data, error } = await supabaseAdmin
    .from('cards')
    .select('series_name')
    .eq('is_active', true)

  if (error) {
    console.error('Unable to load franchises.', error)
    response.status(500).json({ error: 'Unable to load franchises.' })
    return
  }

  const franchises = Array.from(
    new Set((data ?? []).map((row) => row.series_name).filter(Boolean)),
  ).sort((a, b) => a.localeCompare(b, 'es'))

  response.json({ franchises })
})

