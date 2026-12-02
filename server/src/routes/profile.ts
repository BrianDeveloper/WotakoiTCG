import { Router } from 'express'
import { z } from 'zod'
import { requireUser } from '../middleware/requireUser.js'
import { supabaseAdmin } from '../lib/supabaseAdmin.js'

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

export const profileRouter = Router()
profileRouter.use(requireUser)

profileRouter.get('/profile/me', async (_request, response) => {
  const userId: string = response.locals.userId
  const [
    profile,
    collection,
    friendships,
  ] = await Promise.all([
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
    response.status(500).json({ error: 'Unable to load the profile.' })
    return
  }
  if (!profile.data) {
    response.status(404).json({ error: 'Profile not found.' })
    return
  }

  const profileData = profile.data
  const collectionRows = collection.data ?? []
  if (
    collectionRows.some((row) =>
      Array.isArray(row.card) ? row.card.length === 0 : row.card === null,
    )
  ) {
    console.error('Profile collection contains a card missing from the catalog.')
    response.status(500).json({ error: 'Profile collection data is inconsistent.' })
    return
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

  response.json({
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

profileRouter.patch('/profile/me', async (request, response) => {
  const parsed = profilePatchSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({ error: 'Invalid profile data.', details: parsed.error.flatten() })
    return
  }

  const userId: string = response.locals.userId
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
      response.status(500).json({ error: 'Unable to update the top card.' })
      return
    }
    if (!ownedCard) {
      response.status(403).json({ error: 'The featured card must belong to your collection.' })
      return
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
    response.status(500).json({ error: 'Unable to update the profile.' })
    return
  }
  if (!data) {
    response.status(404).json({ error: 'Profile not found.' })
    return
  }
  response.json({ profile: data })
})
