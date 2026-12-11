import { Router } from 'express'
import { z } from 'zod'
import { requireUser } from '../middleware/requireUser.js'
import { supabaseAdmin } from '../lib/supabaseAdmin.js'

const itemTypeSchema = z.enum(['title', 'avatar_frame', 'card_frame'])

const equipItemSchema = z.object({
  item_type: itemTypeSchema,
  item_id: z.string().uuid(),
})

const grantItemSchema = z.object({
  user_id: z.string().uuid(),
  item_id: z.string().uuid(),
  acquired_via: z.enum(['earned', 'admin_grant', 'event', 'gift']).default('admin_grant'),
})

export const inventoryRouter = Router()
inventoryRouter.use(requireUser)

inventoryRouter.get('/inventory/items', async (_request, response) => {
  const userId: string = response.locals.userId

  const { data: ownedItems, error: ownedError } = await supabaseAdmin
    .from('user_profile_items')
    .select(`
      id,
      acquired_at,
      acquired_via,
      item:profile_items(id, slug, item_type, name, description, display_text, image_url, color, is_active)
    `)
    .eq('user_id', userId)
    .order('acquired_at', { ascending: false })

  if (ownedError) {
    console.error('Unable to load owned inventory items.', ownedError)
    response.status(500).json({ error: 'Unable to load inventory items.' })
    return
  }

  const { data: equippedItems, error: equippedError } = await supabaseAdmin
    .from('user_equipped_profile_items')
    .select('item_type, item_id')
    .eq('user_id', userId)

  if (equippedError) {
    console.error('Unable to load equipped items.', equippedError)
    response.status(500).json({ error: 'Unable to load equipped items.' })
    return
  }

  const equippedByType = new Map(
    (equippedItems ?? []).map((row) => [row.item_type, row.item_id]),
  )

  const items = (ownedItems ?? []).map((row) => {
    const item = Array.isArray(row.item) ? row.item[0] : row.item
    return {
      id: row.id,
      itemId: item?.id,
      itemType: item?.item_type,
      name: item?.name ?? '',
      description: item?.description ?? '',
      displayText: item?.display_text ?? null,
      imageUrl: item?.image_url ?? null,
      color: item?.color ?? '#7c3aed',
      isActive: item?.is_active ?? false,
      acquiredAt: row.acquired_at,
      acquiredVia: row.acquired_via,
      isEquipped: equippedByType.get(item?.item_type ?? '') === item?.id,
    }
  })

  response.json({ items })
})

inventoryRouter.get('/inventory/equipped', async (_request, response) => {
  const userId: string = response.locals.userId

  const { data, error } = await supabaseAdmin
    .from('user_equipped_profile_items')
    .select(`
      item_type,
      item_id,
      item:profile_items(id, slug, item_type, name, display_text, image_url, color)
    `)
    .eq('user_id', userId)

  if (error) {
    console.error('Unable to load equipped items.', error)
    response.status(500).json({ error: 'Unable to load equipped items.' })
    return
  }

  const equipped = (data ?? []).map((row) => {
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

  response.json({ equipped })
})

inventoryRouter.patch('/inventory/equip', async (request, response) => {
  const parsed = equipItemSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({ error: 'Datos de equipamiento inválidos.', details: parsed.error.flatten() })
    return
  }

  const userId: string = response.locals.userId
  const { item_type, item_id } = parsed.data

  // Verify the user owns this item and it is active
  const { data: ownership, error: ownershipError } = await supabaseAdmin
    .from('user_profile_items')
    .select('id')
    .eq('user_id', userId)
    .eq('item_id', item_id)
    .maybeSingle()

  if (ownershipError) {
    console.error('Unable to verify item ownership.', ownershipError)
    response.status(500).json({ error: 'Unable to verify item ownership.' })
    return
  }
  if (!ownership) {
    response.status(403).json({ error: 'No posees este ítem.' })
    return
  }

  const { data: item, error: itemError } = await supabaseAdmin
    .from('profile_items')
    .select('is_active, item_type')
    .eq('id', item_id)
    .maybeSingle()

  if (itemError) {
    console.error('Unable to load item.', itemError)
    response.status(500).json({ error: 'Unable to load item.' })
    return
  }
  if (!item || !item.is_active) {
    response.status(400).json({ error: 'El ítem no está activo.' })
    return
  }
  if (item.item_type !== item_type) {
    response.status(400).json({ error: 'El tipo de ítem no coincide.' })
    return
  }

  // Upsert the equipped item (one per item_type per user)
  const { error: upsertError } = await supabaseAdmin
    .from('user_equipped_profile_items')
    .upsert(
      { user_id: userId, item_type, item_id, equipped_at: new Date().toISOString() },
      { onConflict: 'user_id, item_type' },
    )

  if (upsertError) {
    console.error('Unable to equip item.', upsertError)
    response.status(500).json({ error: 'Unable to equip item.' })
    return
  }

  response.json({ equipped: true, item_type, item_id })
})

inventoryRouter.patch('/inventory/unequip', async (request, response) => {
  const parsed = z.object({ item_type: itemTypeSchema }).safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({ error: 'Datos de desequipamiento inválidos.' })
    return
  }

  const userId: string = response.locals.userId
  const { item_type } = parsed.data

  const { error } = await supabaseAdmin
    .from('user_equipped_profile_items')
    .delete()
    .eq('user_id', userId)
    .eq('item_type', item_type)

  if (error) {
    console.error('Unable to unequip item.', error)
    response.status(500).json({ error: 'Unable to unequip item.' })
    return
  }

  response.json({ unequipped: true, item_type })
})

// Admin-only: grant an item to a user
inventoryRouter.post('/admin/inventory/grant', async (request, response) => {
  const parsed = grantItemSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({ error: 'Datos de asignación inválidos.', details: parsed.error.flatten() })
    return
  }

  const { user_id, item_id, acquired_via } = parsed.data

  const [profileCheck, itemCheck] = await Promise.all([
    supabaseAdmin.from('profiles').select('id').eq('id', user_id).maybeSingle(),
    supabaseAdmin.from('profile_items').select('id, is_active').eq('id', item_id).maybeSingle(),
  ])

  if (profileCheck.error || itemCheck.error) {
    console.error('Unable to validate item grant.', profileCheck.error ?? itemCheck.error)
    response.status(500).json({ error: 'Unable to validate item grant.' })
    return
  }
  if (!profileCheck.data) {
    response.status(404).json({ error: 'Usuario no encontrado.' })
    return
  }
  if (!itemCheck.data || !itemCheck.data.is_active) {
    response.status(400).json({ error: 'Ítem no encontrado o inactivo.' })
    return
  }

  const { error: insertError } = await supabaseAdmin
    .from('user_profile_items')
    .insert({ user_id, item_id, acquired_via })

  if (insertError) {
    if (insertError.code === '23505') {
      response.status(409).json({ error: 'El usuario ya posee este ítem.' })
      return
    }
    console.error('Unable to grant item.', insertError)
    response.status(500).json({ error: 'Unable to grant item.' })
    return
  }

  response.status(201).json({ granted: true, user_id, item_id })
})
