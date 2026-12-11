import { Router } from 'express'
import { z } from 'zod'
import { requireUser } from '../middleware/requireUser.js'
import { supabaseAdmin } from '../lib/supabaseAdmin.js'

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

export const profileRouter = Router()
profileRouter.use(requireUser)

profileRouter.get('/profile/me', async (_request, response) => {
  const userId: string = response.locals.userId
  const [
    profile,
    collection,
    friendships,
    equippedItems,
    userMedals,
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
    supabaseAdmin
      .from('user_equipped_profile_items')
      .select(`
        item_type,
        item_id,
        item:profile_items(id, name, display_text, image_url, color, item_type)
      `)
      .eq('user_id', userId),
    supabaseAdmin
      .from('user_franchise_medals')
      .select(`
        franchise_id,
        medal_earned,
        medal_earned_at,
        franchise:franchise_medals(id, series_name, center_image_url, primary_color, accent_color, frame_style, unlockable_title_id)
      `)
      .eq('user_id', userId),
  ])
  const errors = [profile.error, collection.error, friendships.error, equippedItems.error, userMedals.error].filter(Boolean)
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

  const equipped = (equippedItems.data ?? []).map((row) => {
    const item = Array.isArray(row.item) ? row.item[0] : row.item
    return {
      itemType: row.item_type,
      itemId: row.item_id,
      name: item?.name ?? '',
      displayText: item?.display_text ?? null,
      imageUrl: item?.image_url ?? null,
      color: item?.color ?? '#7c3aed',
    }
  })

  const medals = (userMedals.data ?? []).map((row) => {
    const franchise = Array.isArray(row.franchise) ? row.franchise[0] : row.franchise
    return {
      franchiseId: row.franchise_id,
      seriesName: franchise?.series_name ?? '',
      centerImageUrl: franchise?.center_image_url ?? null,
      primaryColor: franchise?.primary_color ?? '#7c3aed',
      accentColor: franchise?.accent_color ?? '#fbbf24',
      frameStyle: franchise?.frame_style ?? 'classic',
      unlockableTitleId: franchise?.unlockable_title_id ?? null,
      earned: row.medal_earned ?? false,
      earnedAt: row.medal_earned_at ?? null,
    }
  })

  response.json({
    profile: profileData,
    stats: {
      collectionCount: cards.length,
      friendsCount: friendships.count ?? 0,
      collectionByRarity,
    },
    topCard,
    selectableCards,
    equipped,
    medals,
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

  if (parsed.data.handle) {
    const { data: existingHandle, error: handleError } = await supabaseAdmin
      .from('profiles')
      .select('id')
      .eq('handle', parsed.data.handle)
      .neq('id', userId)
      .maybeSingle()
    if (handleError) {
      console.error('Unable to verify handle uniqueness.', handleError)
      response.status(500).json({ error: 'Unable to verify handle availability.' })
      return
    }
    if (existingHandle) {
      response.status(409).json({ error: 'Ese @handle ya está en uso. Elige otro.' })
      return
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
    response.status(500).json({ error: 'Unable to update the profile.' })
    return
  }
  if (!data) {
    response.status(404).json({ error: 'Profile not found.' })
    return
  }
  response.json({ profile: data })
})

profileRouter.get('/users/:id/summary', requireUser, async (request, response) => {
  const userIdSchema = z.string().uuid()
  const parsed = userIdSchema.safeParse(request.params.id)
  if (!parsed.success) {
    response.status(400).json({ error: 'Invalid user ID.' })
    return
  }

  const viewerId: string = response.locals.userId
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
    console.error('Unable to load user summary.', profile.error)
    response.status(500).json({ error: 'Unable to load user profile.' })
    return
  }
  if (!profile.data) {
    response.status(404).json({ error: 'Profile not found.' })
    return
  }

  const p = profile.data as { profile_privacy?: string | null; [key: string]: unknown }
  const privacy = (p.profile_privacy ?? 'public') as string
  const isOwner = viewerId === targetId
  const canView = isOwner || privacy === 'public' || (privacy === 'friends_only' && Boolean(isFriend.count))

  const [equippedItems, userMedals] = await Promise.all([
    canView
      ? supabaseAdmin
          .from('user_equipped_profile_items')
          .select(`
            item_type,
            item_id,
            item:profile_items(id, name, display_text, image_url, color, item_type)
          `)
          .eq('user_id', targetId)
      : Promise.resolve({ data: null, error: null }),
    canView
      ? supabaseAdmin
          .from('user_franchise_medals')
          .select(`
            franchise_id,
            medal_earned,
            medal_earned_at,
            franchise:franchise_medals(id, series_name, center_image_url, primary_color, accent_color, frame_style, unlockable_title_id)
          `)
          .eq('user_id', targetId)
      : Promise.resolve({ data: null, error: null }),
  ])

  const summary: Record<string, unknown> = {
    id: p.id,
    handle: p.handle,
    display_name: p.display_name,
    avatar_url: p.avatar_url,
    banner_url: p.banner_url,
    profile_privacy: p.profile_privacy,
    friends_count: friendsCountResult.count ?? 0,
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

    const equipped = (equippedItems.data ?? []).map((row) => {
      const item = Array.isArray(row.item) ? row.item[0] : row.item
      return {
        itemType: row.item_type,
        itemId: row.item_id,
        name: item?.name ?? '',
        displayText: item?.display_text ?? null,
        imageUrl: item?.image_url ?? null,
        color: item?.color ?? '#7c3aed',
      }
    })
    summary['equipped'] = equipped

    const medals = (userMedals.data ?? []).map((row) => {
      const franchise = Array.isArray(row.franchise) ? row.franchise[0] : row.franchise
      return {
        franchiseId: row.franchise_id,
        seriesName: franchise?.series_name ?? '',
        centerImageUrl: franchise?.center_image_url ?? null,
        primaryColor: franchise?.primary_color ?? '#7c3aed',
        accentColor: franchise?.accent_color ?? '#fbbf24',
        frameStyle: franchise?.frame_style ?? 'classic',
        unlockableTitleId: franchise?.unlockable_title_id ?? null,
        earned: row.medal_earned ?? false,
        earnedAt: row.medal_earned_at ?? null,
      }
    })
    summary['medals'] = medals
  } else {
    summary['about_me'] = null
    summary['top_card_id'] = null
    summary['created_at'] = null
    summary['collection_count'] = null
    summary['collection_by_rarity'] = null
    summary['top_card'] = null
  }

  response.json({ profile: summary })
})
