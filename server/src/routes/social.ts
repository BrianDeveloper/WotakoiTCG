import { Router } from 'express'
import { z } from 'zod'
import { requireUser } from '../middleware/requireUser.js'
import { supabaseAdmin } from '../lib/supabaseAdmin.js'

const userIdSchema = z.string().uuid()
const handleSchema = z.string().regex(/^[A-Za-z0-9_]{2,24}$/)
const tradeInputSchema = z.object({
  recipient_id: userIdSchema,
  offered_card_ids: z.array(userIdSchema).min(1).max(10),
  requested_card_ids: z.array(userIdSchema).min(1).max(10),
})
const giftInputSchema = z.object({
  recipient_id: userIdSchema,
  user_card_id: userIdSchema,
})

export const socialRouter = Router()
socialRouter.use(requireUser)

socialRouter.get('/users/search', async (request, response) => {
  const query = handleSchema.safeParse(request.query.handle)
  if (!query.success) {
    response.status(400).json({ error: 'Search with 2–24 letters, numbers, or underscores.' })
    return
  }
  const userId: string = response.locals.userId
  const { data, error } = await supabaseAdmin
    .from('profiles')
    .select('id, handle, display_name, avatar_url')
    .neq('id', userId)
    .ilike('handle', `${query.data}%`)
    .order('handle')
    .limit(10)
  if (error) {
    console.error('Unable to search user profiles.', error)
    response.status(500).json({ error: 'Unable to search users.' })
    return
  }
  response.json({ users: data })
})

socialRouter.get('/users/:id/trade-cards', async (request, response) => {
  const otherId = userIdSchema.safeParse(request.params.id)
  if (!otherId.success) {
    response.status(400).json({ error: 'Invalid user ID.' })
    return
  }
  const userId: string = response.locals.userId
  const [friendship, cards] = await Promise.all([
    supabaseAdmin
      .from('friendships')
      .select('status')
      .eq('status', 'accepted')
      .or(
        `and(user_low.eq.${userId},user_high.eq.${otherId.data}),and(user_low.eq.${otherId.data},user_high.eq.${userId})`,
      )
      .maybeSingle(),
    supabaseAdmin
      .from('user_cards')
      .select('id, card:cards(id, name, series_name, rarity, image_url, is_untradeable)')
      .eq('user_id', otherId.data)
      .order('acquired_at', { ascending: false })
      .limit(500),
  ])
  if (friendship.error || cards.error) {
    console.error('Unable to load cards for trade.', friendship.error ?? cards.error)
    response.status(500).json({ error: 'Unable to load trade cards.' })
    return
  }
  if (!friendship.data) {
    response.status(403).json({ error: 'Trading cards is available between accepted friends only.' })
    return
  }
  const rows = cards.data ?? []
  const inventoryIds = rows.map((row) => row.id)
  const [listings, auctions, pendingTrades, pendingGifts] = inventoryIds.length
    ? await Promise.all([
        supabaseAdmin.from('market_listings').select('user_card_id').eq('status', 'active').in('user_card_id', inventoryIds),
        supabaseAdmin.from('market_auctions').select('user_card_id').eq('status', 'active').in('user_card_id', inventoryIds),
        supabaseAdmin
          .from('trade_items')
          .select('user_card_id, trade:trade_offers!inner(status)')
          .eq('trade.status', 'pending')
          .in('user_card_id', inventoryIds),
        supabaseAdmin.from('card_gifts').select('user_card_id').eq('status', 'pending').in('user_card_id', inventoryIds),
      ])
    : [null, null, null, null]

  const errors = [listings?.error, auctions?.error, pendingTrades?.error, pendingGifts?.error].filter(Boolean)
  if (errors.length) {
    console.error('Unable to filter reserved cards for trade.', errors)
    response.status(500).json({ error: 'Unable to load trade cards.' })
    return
  }
  const reserved = new Set([
    ...(listings?.data ?? []).map((item) => item.user_card_id),
    ...(auctions?.data ?? []).map((item) => item.user_card_id),
    ...(pendingTrades?.data ?? []).map((item) => item.user_card_id),
    ...(pendingGifts?.data ?? []).map((item) => item.user_card_id),
  ])
  const tradeCards = rows.flatMap((row) => {
    const card = Array.isArray(row.card) ? row.card[0] : row.card
    if (!card || card.is_untradeable || reserved.has(row.id)) return []
    return [{ userCardId: row.id, ...card }]
  })
  response.json({ cards: tradeCards })
})

socialRouter.get('/social', async (_request, response) => {
  const userId: string = response.locals.userId
  const [friendships, offers, gifts] = await Promise.all([
    supabaseAdmin
      .from('friendships')
      .select('user_low, user_high, requested_by, status, created_at')
      .or(`user_low.eq.${userId},user_high.eq.${userId}`)
      .order('created_at', { ascending: false }),
    supabaseAdmin
      .from('trade_offers')
      .select('id, proposer_id, recipient_id, status, expires_at, created_at')
      .or(`proposer_id.eq.${userId},recipient_id.eq.${userId}`)
      .in('status', ['pending', 'accepted'])
      .order('created_at', { ascending: false })
      .limit(50),
    supabaseAdmin
      .from('card_gifts')
      .select('id, sender_id, recipient_id, user_card_id, status, created_at')
      .or(`sender_id.eq.${userId},recipient_id.eq.${userId}`)
      .order('created_at', { ascending: false })
      .limit(50),
  ])
  const errors = [friendships.error, offers.error, gifts.error].filter(Boolean)
  if (errors.length) {
    console.error('Unable to load social data.', errors)
    response.status(500).json({ error: 'Unable to load social data.' })
    return
  }

  const offerRows = offers.data ?? []
  const giftRows = gifts.data ?? []
  const peerIds = new Set<string>()
  for (const friendship of friendships.data ?? []) {
    peerIds.add(friendship.user_low === userId ? friendship.user_high : friendship.user_low)
  }
  for (const offer of offerRows) {
    peerIds.add(offer.proposer_id === userId ? offer.recipient_id : offer.proposer_id)
  }
  for (const gift of giftRows) {
    peerIds.add(gift.sender_id === userId ? gift.recipient_id : gift.sender_id)
  }
  const [profiles, tradeItems, giftInventory] = await Promise.all([
    peerIds.size
      ? supabaseAdmin.from('profiles').select('id, handle, display_name, avatar_url').in('id', [...peerIds])
      : Promise.resolve({ data: [], error: null }),
    offerRows.length
      ? supabaseAdmin
          .from('trade_items')
          .select('trade_id, owner_id, user_card_id, inventory:user_cards!inner(card:cards(id, name, series_name, rarity, image_url, is_untradeable))')
          .in('trade_id', offerRows.map((offer) => offer.id))
      : Promise.resolve({ data: [], error: null }),
    giftRows.length
      ? supabaseAdmin
          .from('user_cards')
          .select('id, card:cards(id, name, series_name, rarity, image_url, is_untradeable)')
          .in('id', giftRows.map((gift) => gift.user_card_id))
      : Promise.resolve({ data: [], error: null }),
  ])
  const detailErrors = [profiles.error, tradeItems.error, giftInventory.error].filter(Boolean)
  if (detailErrors.length) {
    console.error('Unable to load social record details.', detailErrors)
    response.status(500).json({ error: 'Unable to load social details.' })
    return
  }
  const profilesById = new Map((profiles.data ?? []).map((profile) => [profile.id, profile]))
  const itemsByOffer = new Map<string, Array<{ owner_id: string; userCardId: string; card: unknown }>>()
  for (const item of tradeItems.data ?? []) {
    const inventory = Array.isArray(item.inventory) ? item.inventory[0] : item.inventory
    const card = inventory && (Array.isArray(inventory.card) ? inventory.card[0] : inventory.card)
    const grouped = itemsByOffer.get(item.trade_id) ?? []
    grouped.push({ owner_id: item.owner_id, userCardId: item.user_card_id, card })
    itemsByOffer.set(item.trade_id, grouped)
  }
  const giftCards = new Map(
    (giftInventory.data ?? []).map((item) => [
      item.id,
      Array.isArray(item.card) ? item.card[0] : item.card,
    ]),
  )

  response.json({
    friendships: (friendships.data ?? []).map((item) => {
      const peerId = item.user_low === userId ? item.user_high : item.user_low
      return {
        ...item,
        peer: profilesById.get(peerId) ?? null,
        incoming: item.status === 'pending' && item.requested_by !== userId,
      }
    }),
    offers: offerRows.map((offer) => ({
      ...offer,
      peer: profilesById.get(offer.proposer_id === userId ? offer.recipient_id : offer.proposer_id) ?? null,
      items: itemsByOffer.get(offer.id) ?? [],
    })),
    gifts: giftRows.map((gift) => ({
      ...gift,
      peer: profilesById.get(gift.sender_id === userId ? gift.recipient_id : gift.sender_id) ?? null,
      card: giftCards.get(gift.user_card_id) ?? null,
    })),
  })
})

socialRouter.post('/friendships', async (request, response) => {
  const handle = handleSchema.safeParse(request.body?.handle)
  if (!handle.success) {
    response.status(400).json({ error: 'Invalid friend handle.' })
    return
  }
  const userId: string = response.locals.userId
  const { data, error } = await supabaseAdmin.rpc('request_friendship', {
    p_user_id: userId,
    p_target_handle: handle.data,
  })
  if (error) {
    if (error.code === 'P0001') {
      response.status(409).json({ error: error.message })
      return
    }
    console.error('Unable to create friend request.', error)
    response.status(500).json({ error: 'Unable to create friend request.' })
    return
  }
  response.status(data === 'pending' ? 201 : 200).json({ status: data })
})

socialRouter.patch('/friendships/:otherId', async (request, response) => {
  const otherId = userIdSchema.safeParse(request.params.otherId)
  const parsed = z.object({ accept: z.boolean() }).safeParse(request.body)
  if (!otherId.success || !parsed.success) {
    response.status(400).json({ error: 'Invalid friend response.' })
    return
  }
  const userId: string = response.locals.userId
  const { data, error } = await supabaseAdmin.rpc('respond_friend_request', {
    p_user_id: userId,
    p_other_id: otherId.data,
    p_accept: parsed.data.accept,
  })
  if (error) {
    console.error('Unable to respond to friend request.', error)
    response.status(500).json({ error: 'Unable to respond to friend request.' })
    return
  }
  if (!data) {
    response.status(404).json({ error: 'Incoming friend request not found.' })
    return
  }
  response.json({ accepted: parsed.data.accept })
})

socialRouter.delete('/friendships/:otherId', async (request, response) => {
  const otherId = userIdSchema.safeParse(request.params.otherId)
  if (!otherId.success) {
    response.status(400).json({ error: 'Invalid friend ID.' })
    return
  }
  const { data, error } = await supabaseAdmin.rpc('remove_friendship', {
    p_user_id: response.locals.userId,
    p_other_id: otherId.data,
  })
  if (error) {
    console.error('Unable to remove friend.', error)
    response.status(500).json({ error: 'Unable to remove friend.' })
    return
  }
  if (!data) {
    response.status(404).json({ error: 'Friendship not found.' })
    return
  }
  response.json({ removed: true })
})

socialRouter.post('/trades', async (request, response) => {
  const parsed = tradeInputSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({ error: 'Invalid trade offer.' })
    return
  }
  const { data, error } = await supabaseAdmin.rpc('create_trade_offer', {
    p_proposer_id: response.locals.userId,
    p_recipient_id: parsed.data.recipient_id,
    p_offer_card_ids: parsed.data.offered_card_ids,
    p_request_card_ids: parsed.data.requested_card_ids,
  })
  if (error) {
    if (error.code === 'P0001') {
      response.status(409).json({ error: error.message })
      return
    }
    console.error('Unable to create trade offer.', error)
    response.status(500).json({ error: 'Unable to create trade offer.' })
    return
  }
  response.status(201).json({ offerId: data })
})

socialRouter.patch('/trades/:id', async (request, response) => {
  const offerId = userIdSchema.safeParse(request.params.id)
  const parsed = z.object({ action: z.enum(['accept', 'decline', 'cancel']) }).safeParse(request.body)
  if (!offerId.success || !parsed.success) {
    response.status(400).json({ error: 'Invalid trade response.' })
    return
  }
  const { data, error } = await supabaseAdmin.rpc('respond_trade_offer', {
    p_user_id: response.locals.userId,
    p_offer_id: offerId.data,
    p_action: parsed.data.action,
  })
  if (error) {
    if (error.code === 'P0001') {
      response.status(409).json({ error: error.message })
      return
    }
    console.error('Unable to respond to trade offer.', error)
    response.status(500).json({ error: 'Unable to respond to trade offer.' })
    return
  }
  response.json({ status: data })
})

socialRouter.post('/gifts', async (request, response) => {
  const parsed = giftInputSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({ error: 'Invalid card gift.' })
    return
  }
  const { data, error } = await supabaseAdmin.rpc('send_card_gift', {
    p_sender_id: response.locals.userId,
    p_recipient_id: parsed.data.recipient_id,
    p_user_card_id: parsed.data.user_card_id,
  })
  if (error) {
    if (error.code === 'P0001') {
      response.status(409).json({ error: error.message })
      return
    }
    console.error('Unable to send card gift.', error)
    response.status(500).json({ error: 'Unable to send card gift.' })
    return
  }
  response.status(201).json({ giftId: data })
})
