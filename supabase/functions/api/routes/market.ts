import { Hono } from 'hono'
import { z } from 'zod'
import { type AppEnv, requireUser } from '../lib/auth.ts'
import { supabaseAdmin } from '../lib/supabase.ts'

const auctionInputSchema = z.object({
  user_card_id: z.string().uuid(),
  starting_price: z.string().regex(/^[1-9]\d{0,14}$/),
  buyout_price: z.string().regex(/^[1-9]\d{0,14}$/).nullable(),
  duration_seconds: z.number().int().min(3600).max(604800),
})

const bidInputSchema = z.object({
  amount: z.string().regex(/^[1-9]\d{0,14}$/),
})

export const marketRouter = new Hono<AppEnv>()
marketRouter.use('*', requireUser)

marketRouter.get('/market/auctions', async (c) => {
  const { error: finalizeError } = await supabaseAdmin.rpc('finalize_expired_market_auctions')
  if (finalizeError) {
    console.error('Unable to finalize expired auctions.', finalizeError)
    return c.json({ error: 'Unable to refresh auction status.' }, 500)
  }

  const { data: auctions, error: auctionError } = await supabaseAdmin
    .from('market_auctions')
    .select(
      'id, seller_id, user_card_id, starting_price, current_bid, buyout_price, highest_bidder_id, ends_at, created_at',
    )
    .eq('status', 'active')
    .gt('ends_at', new Date().toISOString())
    .order('ends_at', { ascending: true })
    .limit(100)
  if (auctionError) {
    console.error('Unable to load marketplace auctions.', auctionError)
    return c.json({ error: 'Unable to load auctions.' }, 500)
  }
  if (!auctions || auctions.length === 0) {
    return c.json({ auctions: [] })
  }

  const userCardIds = [...new Set(auctions.map((auction) => auction.user_card_id))]
  const sellerIds = [...new Set(auctions.map((auction) => auction.seller_id))]
  const [inventory, profiles] = await Promise.all([
    supabaseAdmin
      .from('user_cards')
      .select('id, card:cards(id, name, series_name, rarity, image_url, is_untradeable)')
      .in('id', userCardIds),
    supabaseAdmin.from('profiles').select('id, handle, display_name').in('id', sellerIds),
  ])
  if (inventory.error || profiles.error) {
    console.error('Unable to load auction details.', inventory.error ?? profiles.error)
    return c.json({ error: 'Unable to load auction details.' }, 500)
  }

  const cardsByInventoryId = new Map(
    (inventory.data ?? []).map((row) => {
      const card = Array.isArray(row.card) ? row.card[0] : row.card
      return [row.id, card]
    }),
  )
  const profilesById = new Map((profiles.data ?? []).map((profile) => [profile.id, profile]))
  const results = auctions.flatMap((auction) => {
    const card = cardsByInventoryId.get(auction.user_card_id)
    const seller = profilesById.get(auction.seller_id)
    if (!card || !seller) return []
    return [
      {
        ...auction,
        starting_price: String(auction.starting_price),
        current_bid: String(auction.current_bid),
        buyout_price: auction.buyout_price === null ? null : String(auction.buyout_price),
        card,
        seller,
      },
    ]
  })
  if (results.length !== auctions.length) {
    console.error('One or more auctions reference missing profiles or cards.')
    return c.json({ error: 'Auction data is inconsistent.' }, 500)
  }
  return c.json({ auctions: results })
})

marketRouter.post('/market/auctions', async (c) => {
  const rawBody = await c.req.json().catch(() => null)
  const parsed = auctionInputSchema.safeParse(rawBody)
  if (!parsed.success) {
    return c.json({ error: 'Invalid auction data.' }, 400)
  }
  const userId = c.get('auth').id
  const { data, error } = await supabaseAdmin.rpc('create_market_auction', {
    p_seller_id: userId,
    p_user_card_id: parsed.data.user_card_id,
    p_starting_price: parsed.data.starting_price,
    p_buyout_price: parsed.data.buyout_price,
    p_duration_seconds: parsed.data.duration_seconds,
  })
  if (error) {
    if (error.code === 'P0001') {
      return c.json({ error: error.message }, 409)
    }
    if (error.code === '23505') {
      return c.json({ error: 'This card already has an active auction.' }, 409)
    }
    console.error('Unable to create auction.', error)
    return c.json({ error: 'Unable to create auction.' }, 500)
  }
  return c.json({ auctionId: data }, 201)
})

marketRouter.post('/market/auctions/:id/bids', async (c) => {
  const auctionId = z.string().uuid().safeParse(c.req.param('id'))
  const rawBody = await c.req.json().catch(() => null)
  const parsed = bidInputSchema.safeParse(rawBody)
  if (!auctionId.success || !parsed.success) {
    return c.json({ error: 'Invalid bid.' }, 400)
  }
  const userId = c.get('auth').id
  const { data, error } = await supabaseAdmin.rpc('place_market_auction_bid', {
    p_bidder_id: userId,
    p_auction_id: auctionId.data,
    p_amount: parsed.data.amount,
  })
  if (error) {
    if (error.code === 'P0001') {
      return c.json({ error: error.message }, 409)
    }
    console.error('Unable to place auction bid.', error)
    return c.json({ error: 'Unable to place the bid.' }, 500)
  }
  return c.json({ status: data })
})

marketRouter.delete('/market/auctions/:id', async (c) => {
  const auctionId = z.string().uuid().safeParse(c.req.param('id'))
  if (!auctionId.success) {
    return c.json({ error: 'Invalid auction ID.' }, 400)
  }
  const userId = c.get('auth').id
  const { data, error } = await supabaseAdmin.rpc('cancel_market_auction', {
    p_seller_id: userId,
    p_auction_id: auctionId.data,
  })
  if (error) {
    if (error.code === 'P0001') {
      return c.json({ error: error.message }, 409)
    }
    console.error('Unable to cancel auction.', error)
    return c.json({ error: 'Unable to cancel auction.' }, 500)
  }
  if (!data) {
    return c.json({ error: 'Active auction not found for this account.' }, 404)
  }
  return c.json({ cancelled: true })
})
