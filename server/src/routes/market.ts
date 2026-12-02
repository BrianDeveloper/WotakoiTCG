import { Router } from 'express'
import { z } from 'zod'
import { requireUser } from '../middleware/requireUser.js'
import { supabaseAdmin } from '../lib/supabaseAdmin.js'

const listingInputSchema = z.object({
  user_card_id: z.string().uuid(),
  price_coins: z.string().regex(/^[1-9]\d{0,14}$/),
})

const auctionInputSchema = z.object({
  user_card_id: z.string().uuid(),
  starting_price: z.string().regex(/^[1-9]\d{0,14}$/),
  buyout_price: z.string().regex(/^[1-9]\d{0,14}$/).nullable(),
  duration_seconds: z.number().int().min(3600).max(604800),
})

const bidInputSchema = z.object({
  amount: z.string().regex(/^[1-9]\d{0,14}$/),
})

export const marketRouter = Router()
marketRouter.use(requireUser)

marketRouter.get('/market/listings', async (_request, response) => {
  const { data: listings, error: listingError } = await supabaseAdmin
    .from('market_listings')
    .select('id, seller_id, user_card_id, price_coins, created_at')
    .eq('status', 'active')
    .order('created_at', { ascending: false })
    .limit(100)

  if (listingError) {
    console.error('Unable to load marketplace listings.', listingError)
    response.status(500).json({ error: 'Unable to load marketplace listings.' })
    return
  }
  if (!listings || listings.length === 0) {
    response.json({ listings: [] })
    return
  }

  const cardIds = [...new Set(listings.map((listing) => listing.user_card_id))]
  const sellerIds = [...new Set(listings.map((listing) => listing.seller_id))]
  const [inventory, profiles] = await Promise.all([
    supabaseAdmin
      .from('user_cards')
      .select('id, card:cards(id, name, series_name, rarity, image_url, is_untradeable)')
      .in('id', cardIds),
    supabaseAdmin
      .from('profiles')
      .select('id, handle, display_name')
      .in('id', sellerIds),
  ])
  if (inventory.error || profiles.error) {
    console.error('Unable to load marketplace listing details.', inventory.error ?? profiles.error)
    response.status(500).json({ error: 'Unable to load marketplace listing details.' })
    return
  }

  const cardsByInventoryId = new Map(
    (inventory.data ?? []).map((row) => {
      const card = Array.isArray(row.card) ? row.card[0] : row.card
      return [row.id, card]
    }),
  )
  const profilesById = new Map((profiles.data ?? []).map((profile) => [profile.id, profile]))
  const result = listings.flatMap((listing) => {
    const card = cardsByInventoryId.get(listing.user_card_id)
    const seller = profilesById.get(listing.seller_id)
    if (!card || !seller) return []
    return [{
      ...listing,
      price_coins: String(listing.price_coins),
      card,
      seller,
    }]
  })

  if (result.length !== listings.length) {
    console.error('One or more marketplace listings reference missing profiles or cards.')
    response.status(500).json({ error: 'Marketplace data is inconsistent.' })
    return
  }
  response.json({ listings: result })
})

marketRouter.post('/market/listings', async (request, response) => {
  const parsed = listingInputSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({ error: 'Invalid listing data.' })
    return
  }
  const userId: string = response.locals.userId
  const { data, error } = await supabaseAdmin.rpc('create_market_listing', {
    p_seller_id: userId,
    p_user_card_id: parsed.data.user_card_id,
    p_price_coins: parsed.data.price_coins,
  })
  if (error) {
    if (error.code === 'P0001') {
      response.status(409).json({ error: error.message })
      return
    }
    if (error.code === '23505') {
      response.status(409).json({ error: 'This card already has an active market listing.' })
      return
    }
    console.error('Unable to create marketplace listing.', error)
    response.status(500).json({ error: 'Unable to create marketplace listing.' })
    return
  }
  response.status(201).json({ listingId: data })
})

marketRouter.delete('/market/listings/:id', async (request, response) => {
  const listingId = z.string().uuid().safeParse(request.params.id)
  if (!listingId.success) {
    response.status(400).json({ error: 'Invalid listing ID.' })
    return
  }
  const userId: string = response.locals.userId
  const { data, error } = await supabaseAdmin.rpc('cancel_market_listing', {
    p_seller_id: userId,
    p_listing_id: listingId.data,
  })
  if (error) {
    console.error('Unable to cancel marketplace listing.', error)
    response.status(500).json({ error: 'Unable to cancel marketplace listing.' })
    return
  }
  if (!data) {
    response.status(404).json({ error: 'Active listing not found for this account.' })
    return
  }
  response.json({ cancelled: true })
})

marketRouter.post('/market/listings/:id/buy', async (request, response) => {
  const listingId = z.string().uuid().safeParse(request.params.id)
  if (!listingId.success) {
    response.status(400).json({ error: 'Invalid listing ID.' })
    return
  }
  const userId: string = response.locals.userId
  const { data, error } = await supabaseAdmin.rpc('buy_market_listing', {
    p_buyer_id: userId,
    p_listing_id: listingId.data,
  })
  if (error) {
    if (error.code === 'P0001') {
      response.status(409).json({ error: error.message })
      return
    }
    console.error('Unable to purchase marketplace listing.', error)
    response.status(500).json({ error: 'Unable to purchase marketplace listing.' })
    return
  }
  const purchase = Array.isArray(data) ? data[0] : data
  response.json({ purchase })
})

marketRouter.get('/market/auctions', async (_request, response) => {
  const { error: finalizeError } = await supabaseAdmin.rpc('finalize_expired_market_auctions')
  if (finalizeError) {
    console.error('Unable to finalize expired auctions.', finalizeError)
    response.status(500).json({ error: 'Unable to refresh auction status.' })
    return
  }

  const { data: auctions, error: auctionError } = await supabaseAdmin
    .from('market_auctions')
    .select('id, seller_id, user_card_id, starting_price, current_bid, buyout_price, highest_bidder_id, ends_at, created_at')
    .eq('status', 'active')
    .gt('ends_at', new Date().toISOString())
    .order('ends_at', { ascending: true })
    .limit(100)
  if (auctionError) {
    console.error('Unable to load marketplace auctions.', auctionError)
    response.status(500).json({ error: 'Unable to load auctions.' })
    return
  }
  if (!auctions || auctions.length === 0) {
    response.json({ auctions: [] })
    return
  }

  const userCardIds = [...new Set(auctions.map((auction) => auction.user_card_id))]
  const sellerIds = [...new Set(auctions.map((auction) => auction.seller_id))]
  const [inventory, profiles] = await Promise.all([
    supabaseAdmin
      .from('user_cards')
      .select('id, card:cards(id, name, series_name, rarity, image_url, is_untradeable)')
      .in('id', userCardIds),
    supabaseAdmin
      .from('profiles')
      .select('id, handle, display_name')
      .in('id', sellerIds),
  ])
  if (inventory.error || profiles.error) {
    console.error('Unable to load auction details.', inventory.error ?? profiles.error)
    response.status(500).json({ error: 'Unable to load auction details.' })
    return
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
    return [{
      ...auction,
      starting_price: String(auction.starting_price),
      current_bid: String(auction.current_bid),
      buyout_price: auction.buyout_price === null ? null : String(auction.buyout_price),
      card,
      seller,
    }]
  })
  if (results.length !== auctions.length) {
    console.error('One or more auctions reference missing profiles or cards.')
    response.status(500).json({ error: 'Auction data is inconsistent.' })
    return
  }
  response.json({ auctions: results })
})

marketRouter.post('/market/auctions', async (request, response) => {
  const parsed = auctionInputSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({ error: 'Invalid auction data.' })
    return
  }
  const userId: string = response.locals.userId
  const { data, error } = await supabaseAdmin.rpc('create_market_auction', {
    p_seller_id: userId,
    p_user_card_id: parsed.data.user_card_id,
    p_starting_price: parsed.data.starting_price,
    p_buyout_price: parsed.data.buyout_price,
    p_duration_seconds: parsed.data.duration_seconds,
  })
  if (error) {
    if (error.code === 'P0001') {
      response.status(409).json({ error: error.message })
      return
    }
    if (error.code === '23505') {
      response.status(409).json({ error: 'This card already has an active auction.' })
      return
    }
    console.error('Unable to create auction.', error)
    response.status(500).json({ error: 'Unable to create auction.' })
    return
  }
  response.status(201).json({ auctionId: data })
})

marketRouter.post('/market/auctions/:id/bids', async (request, response) => {
  const auctionId = z.string().uuid().safeParse(request.params.id)
  const parsed = bidInputSchema.safeParse(request.body)
  if (!auctionId.success || !parsed.success) {
    response.status(400).json({ error: 'Invalid bid.' })
    return
  }
  const userId: string = response.locals.userId
  const { data, error } = await supabaseAdmin.rpc('place_market_auction_bid', {
    p_bidder_id: userId,
    p_auction_id: auctionId.data,
    p_amount: parsed.data.amount,
  })
  if (error) {
    if (error.code === 'P0001') {
      response.status(409).json({ error: error.message })
      return
    }
    console.error('Unable to place auction bid.', error)
    response.status(500).json({ error: 'Unable to place the bid.' })
    return
  }
  response.json({ status: data })
})

marketRouter.delete('/market/auctions/:id', async (request, response) => {
  const auctionId = z.string().uuid().safeParse(request.params.id)
  if (!auctionId.success) {
    response.status(400).json({ error: 'Invalid auction ID.' })
    return
  }
  const userId: string = response.locals.userId
  const { data, error } = await supabaseAdmin.rpc('cancel_market_auction', {
    p_seller_id: userId,
    p_auction_id: auctionId.data,
  })
  if (error) {
    if (error.code === 'P0001') {
      response.status(409).json({ error: error.message })
      return
    }
    console.error('Unable to cancel auction.', error)
    response.status(500).json({ error: 'Unable to cancel auction.' })
    return
  }
  if (!data) {
    response.status(404).json({ error: 'Active auction not found for this account.' })
    return
  }
  response.json({ cancelled: true })
})
