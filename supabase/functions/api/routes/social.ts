import { Hono } from 'hono'
import { z } from 'zod'
import { type AppEnv, requireUser } from '../lib/auth.ts'
import { supabaseAdmin } from '../lib/supabase.ts'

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

export const socialRouter = new Hono<AppEnv>()
socialRouter.use('*', requireUser)

socialRouter.get('/users/search', async (c) => {
  const query = handleSchema.safeParse(c.req.query('handle'))
  if (!query.success) {
    return c.json({ error: 'Search with 2–24 letters, numbers, or underscores.' }, 400)
  }
  const userId = c.get('auth').id
  const { data, error } = await supabaseAdmin
    .from('profiles')
    .select('id, handle, display_name, avatar_url')
    .neq('id', userId)
    .ilike('handle', `${query.data}%`)
    .order('handle')
    .limit(10)
  if (error) {
    console.error('Unable to search user profiles.', error)
    return c.json({ error: 'Unable to search users.' }, 500)
  }
  return c.json({ users: data })
})

socialRouter.get('/users/:id/trade-cards', async (c) => {
  const otherId = userIdSchema.safeParse(c.req.param('id'))
  if (!otherId.success) {
    return c.json({ error: 'Invalid user ID.' }, 400)
  }
  const userId = c.get('auth').id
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
    return c.json({ error: 'Unable to load trade cards.' }, 500)
  }
  if (!friendship.data) {
    return c.json({ error: 'Trading cards is available between accepted friends only.' }, 403)
  }

  const rows = cards.data ?? []
  const inventoryIds = rows.map((row) => row.id)
  const [listings, auctions, pendingTrades, pendingGifts] = inventoryIds.length
    ? await Promise.all([
        supabaseAdmin
          .from('market_listings')
          .select('user_card_id')
          .eq('status', 'active')
          .in('user_card_id', inventoryIds),
        supabaseAdmin
          .from('market_auctions')
          .select('user_card_id')
          .eq('status', 'active')
          .in('user_card_id', inventoryIds),
        supabaseAdmin
          .from('trade_items')
          .select('user_card_id, trade:trade_offers!inner(status)')
          .eq('trade.status', 'pending')
          .in('user_card_id', inventoryIds),
        supabaseAdmin
          .from('card_gifts')
          .select('user_card_id')
          .eq('status', 'pending')
          .in('user_card_id', inventoryIds),
      ])
    : [null, null, null, null]

  const errors = [listings?.error, auctions?.error, pendingTrades?.error, pendingGifts?.error].filter(
    Boolean,
  )
  if (errors.length) {
    console.error('Unable to filter reserved cards for trade.', errors)
    return c.json({ error: 'Unable to load trade cards.' }, 500)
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
  return c.json({ cards: tradeCards })
})

socialRouter.get('/social', async (c) => {
  const userId = c.get('auth').id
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
    return c.json({ error: 'Unable to load social data.' }, 500)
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
      ? supabaseAdmin
          .from('profiles')
          .select('id, handle, display_name, avatar_url')
          .in('id', [...peerIds])
      : Promise.resolve({ data: [], error: null }),
    offerRows.length
      ? supabaseAdmin
          .from('trade_items')
          .select(
            'trade_id, owner_id, user_card_id, inventory:user_cards!inner(card:cards(id, name, series_name, rarity, image_url, is_untradeable))',
          )
          .in(
            'trade_id',
            offerRows.map((offer) => offer.id),
          )
      : Promise.resolve({ data: [], error: null }),
    giftRows.length
      ? supabaseAdmin
          .from('user_cards')
          .select('id, card:cards(id, name, series_name, rarity, image_url, is_untradeable)')
          .in(
            'id',
            giftRows.map((gift) => gift.user_card_id),
          )
      : Promise.resolve({ data: [], error: null }),
  ])
  const detailErrors = [profiles.error, tradeItems.error, giftInventory.error].filter(Boolean)
  if (detailErrors.length) {
    console.error('Unable to load social record details.', detailErrors)
    return c.json({ error: 'Unable to load social details.' }, 500)
  }
  const profilesById = new Map((profiles.data ?? []).map((profile) => [profile.id, profile]))
  const itemsByOffer = new Map<
    string,
    Array<{ owner_id: string; userCardId: string; card: unknown }>
  >()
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

  return c.json({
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
      peer:
        profilesById.get(offer.proposer_id === userId ? offer.recipient_id : offer.proposer_id) ??
        null,
      items: itemsByOffer.get(offer.id) ?? [],
    })),
    gifts: giftRows.map((gift) => ({
      ...gift,
      peer:
        profilesById.get(gift.sender_id === userId ? gift.recipient_id : gift.sender_id) ?? null,
      card: giftCards.get(gift.user_card_id) ?? null,
    })),
  })
})

socialRouter.post('/friendships', async (c) => {
  const rawBody = (await c.req.json().catch(() => null)) as { handle?: unknown } | null
  const handle = handleSchema.safeParse(rawBody?.handle)
  if (!handle.success) {
    return c.json({ error: 'Invalid friend handle.' }, 400)
  }
  const userId = c.get('auth').id
  const { data, error } = await supabaseAdmin.rpc('request_friendship', {
    p_user_id: userId,
    p_target_handle: handle.data,
  })
  if (error) {
    if (error.code === 'P0001') {
      return c.json({ error: error.message }, 409)
    }
    console.error('Unable to create friend request.', error)
    return c.json({ error: 'Unable to create friend request.' }, 500)
  }
  return c.json({ status: data }, data === 'pending' ? 201 : 200)
})

socialRouter.patch('/friendships/:otherId', async (c) => {
  const otherId = userIdSchema.safeParse(c.req.param('otherId'))
  const rawBody = await c.req.json().catch(() => null)
  const parsed = z.object({ accept: z.boolean() }).safeParse(rawBody)
  if (!otherId.success || !parsed.success) {
    return c.json({ error: 'Invalid friend response.' }, 400)
  }
  const userId = c.get('auth').id
  const { data, error } = await supabaseAdmin.rpc('respond_friend_request', {
    p_user_id: userId,
    p_other_id: otherId.data,
    p_accept: parsed.data.accept,
  })
  if (error) {
    console.error('Unable to respond to friend request.', error)
    return c.json({ error: 'Unable to respond to friend request.' }, 500)
  }
  if (!data) {
    return c.json({ error: 'Incoming friend request not found.' }, 404)
  }
  return c.json({ accepted: parsed.data.accept })
})

socialRouter.delete('/friendships/:otherId', async (c) => {
  const otherId = userIdSchema.safeParse(c.req.param('otherId'))
  if (!otherId.success) {
    return c.json({ error: 'Invalid friend ID.' }, 400)
  }
  const { data, error } = await supabaseAdmin.rpc('remove_friendship', {
    p_user_id: c.get('auth').id,
    p_other_id: otherId.data,
  })
  if (error) {
    console.error('Unable to remove friend.', error)
    return c.json({ error: 'Unable to remove friend.' }, 500)
  }
  if (!data) {
    return c.json({ error: 'Friendship not found.' }, 404)
  }
  return c.json({ removed: true })
})

socialRouter.post('/trades', async (c) => {
  const rawBody = await c.req.json().catch(() => null)
  const parsed = tradeInputSchema.safeParse(rawBody)
  if (!parsed.success) {
    return c.json({ error: 'Invalid trade offer.' }, 400)
  }
  const { data, error } = await supabaseAdmin.rpc('create_trade_offer', {
    p_proposer_id: c.get('auth').id,
    p_recipient_id: parsed.data.recipient_id,
    p_offer_card_ids: parsed.data.offered_card_ids,
    p_request_card_ids: parsed.data.requested_card_ids,
  })
  if (error) {
    if (error.code === 'P0001') {
      return c.json({ error: error.message }, 409)
    }
    console.error('Unable to create trade offer.', error)
    return c.json({ error: 'Unable to create trade offer.' }, 500)
  }
  return c.json({ offerId: data }, 201)
})

socialRouter.patch('/trades/:id', async (c) => {
  const offerId = userIdSchema.safeParse(c.req.param('id'))
  const rawBody = await c.req.json().catch(() => null)
  const parsed = z
    .object({ action: z.enum(['accept', 'decline', 'cancel']) })
    .safeParse(rawBody)
  if (!offerId.success || !parsed.success) {
    return c.json({ error: 'Invalid trade response.' }, 400)
  }
  const { data, error } = await supabaseAdmin.rpc('respond_trade_offer', {
    p_user_id: c.get('auth').id,
    p_offer_id: offerId.data,
    p_action: parsed.data.action,
  })
  if (error) {
    if (error.code === 'P0001') {
      return c.json({ error: error.message }, 409)
    }
    console.error('Unable to respond to trade offer.', error)
    return c.json({ error: 'Unable to respond to trade offer.' }, 500)
  }
  return c.json({ status: data })
})

socialRouter.post('/gifts', async (c) => {
  const rawBody = await c.req.json().catch(() => null)
  const parsed = giftInputSchema.safeParse(rawBody)
  if (!parsed.success) {
    return c.json({ error: 'Invalid card gift.' }, 400)
  }
  const { data, error } = await supabaseAdmin.rpc('send_card_gift', {
    p_sender_id: c.get('auth').id,
    p_recipient_id: parsed.data.recipient_id,
    p_user_card_id: parsed.data.user_card_id,
  })
  if (error) {
    if (error.code === 'P0001') {
      return c.json({ error: error.message }, 409)
    }
    console.error('Unable to send card gift.', error)
    return c.json({ error: 'Unable to send card gift.' }, 500)
  }
  return c.json({ giftId: data }, 201)
})
