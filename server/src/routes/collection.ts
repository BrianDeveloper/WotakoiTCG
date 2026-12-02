import { Router } from 'express'
import { z } from 'zod'
import { requireUser } from '../middleware/requireUser.js'
import { supabaseAdmin } from '../lib/supabaseAdmin.js'

export const collectionRouter = Router()
collectionRouter.use(requireUser)

collectionRouter.get('/collection', async (_request, response) => {
  const userId: string = response.locals.userId
  const { data, error } = await supabaseAdmin
    .from('user_cards')
    .select(
      'id, is_favorite, acquired_via, acquired_at, card:cards(id, name, series_name, rarity, image_url, is_untradeable)',
    )
    .eq('user_id', userId)
    .order('acquired_at', { ascending: false })
    .limit(500)

  if (error) {
    console.error('Unable to load user collection.', error)
    response.status(500).json({ error: 'Unable to load the collection.' })
    return
  }

  const cards = []
  for (const row of data ?? []) {
    const card = Array.isArray(row.card) ? row.card[0] : row.card
    if (!card) {
      console.error('Collection row references a missing catalog card.', row.id)
      response.status(500).json({ error: 'Collection data is inconsistent.' })
      return
    }
    cards.push({
      userCardId: row.id,
      is_favorite: row.is_favorite,
      acquired_via: row.acquired_via,
      acquired_at: row.acquired_at,
      ...card,
    })
  }
  const byRarity = cards.reduce<Record<string, number>>((counts, card) => {
    counts[card.rarity] = (counts[card.rarity] ?? 0) + 1
    return counts
  }, {})
  response.json({ cards, total: cards.length, byRarity })
})

collectionRouter.patch('/collection/:userCardId/favorite', async (request, response) => {
  const userCardId = z.string().uuid().safeParse(request.params.userCardId)
  const favorite = z.object({ is_favorite: z.boolean() }).safeParse(request.body)
  if (!userCardId.success || !favorite.success) {
    response.status(400).json({ error: 'Invalid favorite update.' })
    return
  }

  const userId: string = response.locals.userId
  const { data, error } = await supabaseAdmin
    .from('user_cards')
    .update({ is_favorite: favorite.data.is_favorite })
    .eq('id', userCardId.data)
    .eq('user_id', userId)
    .select('id, is_favorite')
    .maybeSingle()

  if (error) {
    console.error('Unable to update collection favorite.', error)
    response.status(500).json({ error: 'Unable to update the favorite.' })
    return
  }
  if (!data) {
    response.status(404).json({ error: 'Collection card not found.' })
    return
  }
  response.json(data)
})
