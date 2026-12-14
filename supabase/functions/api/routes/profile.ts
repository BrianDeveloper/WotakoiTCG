import { Hono } from 'hono'
import { z } from 'zod'
import { type AppEnv, requireUser } from '../lib/auth.ts'
import { supabaseAdmin } from '../lib/supabase.ts'

const httpsUrlSchema = z
  .string()
  .url()
  .refine((value) => /^https:\/\//i.test(value), 'Image URLs must use HTTPS.')

const handleSchema = z.string().trim().toLowerCase().regex(/^[a-z0-9_.]{3,24}$/, 'El @handle debe tener 3-24 caracteres: minúsculas, números, puntos y guiones bajos.')

const profilePatchSchema = z
  .object({
    handle: handleSchema.optional(),
    display_name: z.string().trim().min(1).max(48).optional(),
    about_me: z.string().max(500).optional(),
    avatar_url: httpsUrlSchema.nullable().optional(),
    banner_url: httpsUrlSchema.nullable().optional(),
    top_card_id: z.string().uuid().nullable().optional(),
    profile_privacy: z.enum(['public', 'friends_only', 'private']).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'At least one profile field is required.')

export const profileRouter = new Hono<AppEnv>()
profileRouter.use('*', requireUser)

profileRouter.get('/profile/me', async (c) => {
  const userId = c.get('auth').id
  const [profile, collection, friendships] = await Promise.all([
    supabaseAdmin
      .from('profiles')
      .select('id, handle, display_name, about_me, avatar_url, banner_url, top_card_id, profile_privacy, created_at')
      .eq('id', userId)
      .maybeSingle(),
    supabaseAdmin
      .from('user_cards')
      .select('id, card:cards(id, name, series_name, rarity, image_url, is_untradeable)')
      .eq('user_id', userId)
      .order('acquired_at', { ascending: false })
      .limit(1000),
    supabaseAdmin
      .from('friendships')
      .select('user_low', { count: 'exact', head: true })
      .eq('status', 'accepted')
      .or(`user_low.eq.${userId},user_high.eq.${userId}`),
  ])

  const errors = [profile.error, collection.error, friendships.error].filter(Boolean)
  if (errors.length > 0) {
    console.error('Unable to load user profile.', errors)
    return c.json({ error: 'Unable to load the profile.' }, 500)
  }
  if (!profile.data) {
    return c.json({ error: 'Profile not found.' }, 404)
  }

  const profileData = profile.data
  const collectionRows = collection.data ?? []
  if (
    collectionRows.some((row) =>
      Array.isArray(row.card) ? row.card.length === 0 : row.card === null,
    )
  ) {
    console.error('Profile collection contains a card missing from the catalog.')
    return c.json({ error: 'Profile collection data is inconsistent.' }, 500)
  }

  const cards = collectionRows.flatMap((row) => {
    const card = Array.isArray(row.card) ? row.card[0] : row.card
    return card ? [{ ...card, inventoryId: row.id }] : []
  })
  const selectableCards = [...new Map(cards.map((card) => [card.id, card])).values()]
  const collectionByRarity = cards.reduce<Record<string, number>>((counts, card) => {
    counts[card.rarity] = (counts[card.rarity] ?? 0) + 1
    return counts
  }, {})
  const topCard = selectableCards.find((card) => card.id === profileData.top_card_id) ?? null

  return c.json({
    profile: profileData,
    stats: {
      collectionCount: cards.length,
      friendsCount: friendships.count ?? 0,
      collectionByRarity,
    },
    topCard,
    selectableCards,
  })
})

profileRouter.patch('/profile/me', async (c) => {
  const rawBody = await c.req.json().catch(() => null)
  const parsed = profilePatchSchema.safeParse(rawBody)
  if (!parsed.success) {
    return c.json({ error: 'Invalid profile data.', details: parsed.error.flatten() }, 400)
  }

  const userId = c.get('auth').id
  if (parsed.data.top_card_id) {
    const { data: ownedCard, error: ownershipError } = await supabaseAdmin
      .from('user_cards')
      .select('id')
      .eq('user_id', userId)
      .eq('card_id', parsed.data.top_card_id)
      .limit(1)
      .maybeSingle()
    if (ownershipError) {
      console.error('Unable to verify selected profile card ownership.', ownershipError)
      return c.json({ error: 'Unable to update the top card.' }, 500)
    }
    if (!ownedCard) {
      return c.json({ error: 'The featured card must belong to your collection.' }, 403)
    }
  }

  if (parsed.data.handle) {
    const { data: existingHandle, error: handleError } = await supabaseAdmin
      .from('profiles')
      .select('id')
      .eq('handle', parsed.data.handle)
      .neq('id', userId)
      .maybeSingle()
    if (handleError) {
      console.error('Unable to verify handle uniqueness.', handleError)
      return c.json({ error: 'Unable to verify handle availability.' }, 500)
    }
    if (existingHandle) {
      return c.json({ error: 'Ese @handle ya está en uso. Elige otro.' }, 409)
    }
  }

  const { data, error } = await supabaseAdmin
    .from('profiles')
    .update(parsed.data)
    .eq('id', userId)
    .select('id, handle, display_name, about_me, avatar_url, banner_url, top_card_id, profile_privacy, created_at')
    .maybeSingle()
  if (error) {
    console.error('Unable to update user profile.', error)
    return c.json({ error: 'Unable to update the profile.' }, 500)
  }
  if (!data) {
    return c.json({ error: 'Profile not found.' }, 404)
  }
  return c.json({ profile: data })
})

profileRouter.get('/users/:id/summary', requireUser, async (c) => {
  try {
    const userIdSchema = z.string().uuid()
    const parsed = userIdSchema.safeParse(c.req.param('id'))
    if (!parsed.success) {
      return c.json({ error: 'Invalid user ID.' }, 400)
    }

    const viewerId = c.get('auth').id
    const targetId = parsed.data

    const [profile, isFriend, friendsCountResult] = await Promise.all([
      supabaseAdmin
        .from('profiles')
        .select('id, handle, display_name, about_me, avatar_url, banner_url, top_card_id, profile_privacy, created_at')
        .eq('id', targetId)
        .maybeSingle(),
      supabaseAdmin
        .from('friendships')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'accepted')
        .or(`and(user_low.eq.${viewerId},user_high.eq.${targetId}),and(user_low.eq.${targetId},user_high.eq.${viewerId})`),
      supabaseAdmin
        .from('friendships')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'accepted')
        .or(`user_low.eq.${targetId},user_high.eq.${targetId}`),
    ])

    if (profile.error) {
      console.error('[USER SUMMARY ERROR]', profile.error)
      return c.json({ error: 'Unable to load user profile.' }, 500)
    }
    if (!profile.data) {
      return c.json({ error: 'Profile not found.' }, 404)
    }

    const p = profile.data
    const privacy = p.profile_privacy ?? 'public'
    const isOwner = viewerId === targetId
    const canView = isOwner || privacy === 'public' || (privacy === 'friends_only' && Boolean(isFriend.count))

    const summary: Record<string, unknown> = {
      id: p.id,
      handle: p.handle,
      display_name: p.display_name,
      avatar_url: p.avatar_url,
      banner_url: p.banner_url,
      profile_privacy: p.profile_privacy,
      friends_count: friendsCountResult.count ?? 0,
      about_me: null,
      top_card_id: null,
      created_at: null,
      collection_count: null,
      collection_by_rarity: null,
      top_card: null,
    }

    if (canView) {
      summary['about_me'] = p.about_me
      summary['top_card_id'] = p.top_card_id
      summary['created_at'] = p.created_at

      const [collection, topCard] = await Promise.all([
        supabaseAdmin
          .from('user_cards')
          .select('card:cards(id, name, series_name, rarity, image_url)')
          .eq('user_id', targetId)
          .order('acquired_at', { ascending: false })
          .limit(1000),
        p.top_card_id
          ? supabaseAdmin
              .from('user_cards')
              .select('card:cards(id, name, series_name, rarity, image_url)')
              .eq('user_id', targetId)
              .eq('card_id', p.top_card_id)
              .limit(1)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
      ])

      if (!collection.error) {
        const cards = (collection.data ?? [])
          .map((row) => (Array.isArray(row.card) ? row.card[0] : row.card))
          .filter(Boolean)
        const collectionByRarity = cards.reduce<Record<string, number>>((counts, card) => {
          counts[card.rarity] = (counts[card.rarity] ?? 0) + 1
          return counts
        }, {})
        summary['collection_count'] = cards.length
        summary['collection_by_rarity'] = collectionByRarity
      }

      if (!topCard.error && topCard.data) {
        const card = Array.isArray(topCard.data.card) ? topCard.data.card[0] : topCard.data.card
        summary['top_card'] = card ?? null
      }
    }

    return c.json({ profile: summary })
  } catch (err) {
    console.error('[USER SUMMARY ERROR]', err)
    return c.json({ error: 'Unable to load user profile.' }, 500)
  }
})
