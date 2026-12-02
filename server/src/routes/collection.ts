import { Router } from 'express'
import { z } from 'zod'
import { requireUser } from '../middleware/requireUser.js'
import { supabaseAdmin } from '../lib/supabaseAdmin.js'

const albumInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(300).default(''),
  cardIds: z.array(z.string().uuid()).max(500).default([]),
})

const albumPatchSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  description: z.string().trim().max(300).optional(),
  cardIds: z.array(z.string().uuid()).max(500).optional(),
}).refine(
  (value) => value.name !== undefined || value.description !== undefined || value.cardIds !== undefined,
  'At least one field is required.',
)

async function filterOwnedCardIds(userId: string, candidateIds: string[]): Promise<string[]> {
  const uniqueIds = [...new Set(candidateIds)]
  if (uniqueIds.length === 0) return []
  const { data, error } = await supabaseAdmin
    .from('user_cards')
    .select('card_id')
    .eq('user_id', userId)
    .in('card_id', uniqueIds)
  if (error) throw error
  const owned = new Set((data ?? []).map((row) => row.card_id as string))
  return uniqueIds.filter((id) => owned.has(id))
}

export const collectionRouter = Router()
collectionRouter.use(requireUser)

collectionRouter.get('/collection', async (_request, response) => {
  const userId: string = response.locals.userId
  const userRows = []
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabaseAdmin
      .from('user_cards')
      .select(
        'id, is_favorite, acquired_via, acquired_at, card:cards(id, name, series_name, rarity, image_url, is_untradeable)',
      )
      .eq('user_id', userId)
      .order('acquired_at', { ascending: false })
      .range(offset, offset + 999)

    if (error) {
      console.error('Unable to load user collection.', error)
      response.status(500).json({ error: 'Unable to load the collection.' })
      return
    }
    userRows.push(...(data ?? []))
    if ((data ?? []).length < 1000) break
  }

  const cards = []
  for (const row of userRows) {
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

  const catalogSeriesCounts: Record<string, number> = {}
  for (let offset = 0; ; offset += 1000) {
    const { data: catalogRows, error: catalogError } = await supabaseAdmin
      .from('cards')
      .select('series_name')
      .eq('is_active', true)
      .range(offset, offset + 999)

    if (catalogError) {
      console.error('Unable to load catalog series counts.', catalogError)
      break
    }
    for (const item of catalogRows ?? []) {
      const series = typeof item.series_name === 'string' ? item.series_name.trim() : ''
      if (series) {
        catalogSeriesCounts[series] = (catalogSeriesCounts[series] ?? 0) + 1
      }
    }
    if ((catalogRows ?? []).length < 1000) break
  }

  const byRarity = cards.reduce<Record<string, number>>((counts, card) => {
    counts[card.rarity] = (counts[card.rarity] ?? 0) + 1
    return counts
  }, {})
  response.json({ cards, total: cards.length, byRarity, catalogSeriesCounts })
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

collectionRouter.get('/collection/albums', async (_request, response) => {
  const userId: string = response.locals.userId
  const { data, error } = await supabaseAdmin
    .from('collection_albums')
    .select('id, name, description, created_at, updated_at, collection_album_cards(card_id, added_at)')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })

  if (error) {
    console.error('Unable to load collection albums.', error)
    response.status(500).json({ error: 'Unable to load albums.' })
    return
  }

  const albums = (data ?? []).map((album) => {
    const rawCards = Array.isArray(album.collection_album_cards) ? album.collection_album_cards : []
    const cardIds = [...rawCards]
      .sort((a, b) => Date.parse(String(a.added_at ?? '')) - Date.parse(String(b.added_at ?? '')))
      .map((entry) => String(entry.card_id))
    return {
      id: album.id,
      name: album.name,
      description: album.description,
      cardIds,
      createdAt: album.created_at,
      updatedAt: album.updated_at,
    }
  })

  response.json({ albums })
})

collectionRouter.post('/collection/albums', async (request, response) => {
  const parsed = albumInputSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({ error: 'Datos del álbum inválidos.' })
    return
  }

  const userId: string = response.locals.userId
  try {
    const ownedCardIds = await filterOwnedCardIds(userId, parsed.data.cardIds)
    const { data: album, error: createError } = await supabaseAdmin
      .from('collection_albums')
      .insert({
        user_id: userId,
        name: parsed.data.name,
        description: parsed.data.description,
      })
      .select('id, name, description, created_at, updated_at')
      .single()

    if (createError) throw createError

    if (ownedCardIds.length > 0) {
      const { error: cardsError } = await supabaseAdmin
        .from('collection_album_cards')
        .insert(ownedCardIds.map((cardId) => ({ album_id: album.id, card_id: cardId })))
      if (cardsError) throw cardsError
    }

    response.status(201).json({
      album: {
        id: album.id,
        name: album.name,
        description: album.description,
        cardIds: ownedCardIds,
        createdAt: album.created_at,
        updatedAt: album.updated_at,
      },
    })
  } catch (err) {
    console.error('Unable to create collection album.', err)
    response.status(500).json({ error: 'No se pudo crear el álbum.' })
  }
})

collectionRouter.patch('/collection/albums/:albumId', async (request, response) => {
  const albumId = z.string().uuid().safeParse(request.params.albumId)
  const parsed = albumPatchSchema.safeParse(request.body)
  if (!albumId.success || !parsed.success) {
    response.status(400).json({ error: 'Actualización de álbum inválida.' })
    return
  }

  const userId: string = response.locals.userId
  try {
    const { data: existing, error: fetchError } = await supabaseAdmin
      .from('collection_albums')
      .select('id, name, description')
      .eq('id', albumId.data)
      .eq('user_id', userId)
      .maybeSingle()

    if (fetchError) throw fetchError
    if (!existing) {
      response.status(404).json({ error: 'Álbum no encontrado.' })
      return
    }

    if (parsed.data.name !== undefined || parsed.data.description !== undefined) {
      const { error: updateError } = await supabaseAdmin
        .from('collection_albums')
        .update({
          ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
          ...(parsed.data.description !== undefined ? { description: parsed.data.description } : {}),
        })
        .eq('id', albumId.data)
        .eq('user_id', userId)
      if (updateError) throw updateError
    }

    if (parsed.data.cardIds !== undefined) {
      const ownedCardIds = await filterOwnedCardIds(userId, parsed.data.cardIds)
      const { error: deleteError } = await supabaseAdmin
        .from('collection_album_cards')
        .delete()
        .eq('album_id', albumId.data)
      if (deleteError) throw deleteError

      if (ownedCardIds.length > 0) {
        const { error: insertError } = await supabaseAdmin
          .from('collection_album_cards')
          .insert(ownedCardIds.map((cardId) => ({ album_id: albumId.data, card_id: cardId })))
        if (insertError) throw insertError
      }
    }

    const { data: refreshed, error: refreshError } = await supabaseAdmin
      .from('collection_albums')
      .select('id, name, description, created_at, updated_at, collection_album_cards(card_id, added_at)')
      .eq('id', albumId.data)
      .eq('user_id', userId)
      .single()

    if (refreshError) throw refreshError
    const rawCards = Array.isArray(refreshed.collection_album_cards) ? refreshed.collection_album_cards : []
    response.json({
      album: {
        id: refreshed.id,
        name: refreshed.name,
        description: refreshed.description,
        cardIds: rawCards.map((entry) => String(entry.card_id)),
        createdAt: refreshed.created_at,
        updatedAt: refreshed.updated_at,
      },
    })
  } catch (err) {
    console.error('Unable to update collection album.', err)
    response.status(500).json({ error: 'No se pudo actualizar el álbum.' })
  }
})

collectionRouter.delete('/collection/albums/:albumId', async (request, response) => {
  const albumId = z.string().uuid().safeParse(request.params.albumId)
  if (!albumId.success) {
    response.status(400).json({ error: 'ID de álbum inválido.' })
    return
  }

  const userId: string = response.locals.userId
  const { data, error } = await supabaseAdmin
    .from('collection_albums')
    .delete()
    .eq('id', albumId.data)
    .eq('user_id', userId)
    .select('id')
    .maybeSingle()

  if (error) {
    console.error('Unable to delete collection album.', error)
    response.status(500).json({ error: 'No se pudo eliminar el álbum.' })
    return
  }
  if (!data) {
    response.status(404).json({ error: 'Álbum no encontrado.' })
    return
  }
  response.json({ deleted: true })
})
