import { Hono } from 'hono'
import { z } from 'zod'
import { type AppEnv, requireUser } from '../lib/auth.ts'
import { supabaseAdmin } from '../lib/supabase.ts'

const httpsUrlSchema = z
  .string()
  .url()
  .refine((value) => /^https:\/\//i.test(value), 'Image URLs must use HTTPS.')

const profilePatchSchema = z
  .object({
    display_name: z.string().trim().min(1).max(48).optional(),
    about_me: z.string().max(500).optional(),
    avatar_url: httpsUrlSchema.nullable().optional(),
    banner_url: httpsUrlSchema.nullable().optional(),
    top_card_id: z.string().uuid().nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'At least one profile field is required.')

export const profileRouter = new Hono<AppEnv>()
profileRouter.use('*', requireUser)

profileRouter.get('/profile/me', async (c) => {
  const userId = c.get('auth').id
  const [profile, collection, friendships] = await Promise.all([
    supabaseAdmin
      .from('profiles')
      .select('id, handle, display_name, about_me, avatar_url, banner_url, top_card_id, created_at')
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

  const { data, error } = await supabaseAdmin
    .from('profiles')
    .update(parsed.data)
    .eq('id', userId)
    .select('id, handle, display_name, about_me, avatar_url, banner_url, top_card_id, created_at')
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
