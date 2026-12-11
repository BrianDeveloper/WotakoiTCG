import { Hono } from 'hono'
import { z } from 'zod'
import { type AppEnv, requireUser } from '../lib/auth.ts'
import { supabaseAdmin } from '../lib/supabase.ts'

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

export const inventoryRouter = new Hono<AppEnv>()

inventoryRouter.use('*', requireUser)

inventoryRouter.get('/inventory/items', async (c) => {
  const userId = c.get('auth').id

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
    return c.json({ error: 'Unable to load inventory items.' }, 500)
  }

  const { data: equippedItems, error: equippedError } = await supabaseAdmin
    .from('user_equipped_profile_items')
    .select('item_type, item_id')
    .eq('user_id', userId)

  if (equippedError) {
    console.error('Unable to load equipped items.', equippedError)
    return c.json({ error: 'Unable to load equipped items.' }, 500)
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

  return c.json({ items })
})

inventoryRouter.get('/inventory/equipped', async (c) => {
  const userId = c.get('auth').id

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
    return c.json({ error: 'Unable to load equipped items.' }, 500)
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

  return c.json({ equipped })
})

inventoryRouter.patch('/inventory/equip', async (c) => {
  const parsed = equipItemSchema.safeParse(await c.req.json().catch(() => null))
  if (!parsed.success) {
    return c.json({ error: 'Datos de equipamiento inválidos.' }, 400)
  }

  const userId = c.get('auth').id
  const { item_type, item_id } = parsed.data

  const { data: ownership, error: ownershipError } = await supabaseAdmin
    .from('user_profile_items')
    .select('id')
    .eq('user_id', userId)
    .eq('item_id', item_id)
    .maybeSingle()

  if (ownershipError) {
    console.error('Unable to verify item ownership.', ownershipError)
    return c.json({ error: 'Unable to verify item ownership.' }, 500)
  }
  if (!ownership) {
    return c.json({ error: 'No posees este ítem.' }, 403)
  }

  const { data: item, error: itemError } = await supabaseAdmin
    .from('profile_items')
    .select('is_active, item_type')
    .eq('id', item_id)
    .maybeSingle()

  if (itemError) {
    console.error('Unable to load item.', itemError)
    return c.json({ error: 'Unable to load item.' }, 500)
  }
  if (!item || !item.is_active) {
    return c.json({ error: 'El ítem no está activo.' }, 400)
  }
  if (item.item_type !== item_type) {
    return c.json({ error: 'El tipo de ítem no coincide.' }, 400)
  }

  const { error: upsertError } = await supabaseAdmin
    .from('user_equipped_profile_items')
    .upsert(
      { user_id: userId, item_type, item_id, equipped_at: new Date().toISOString() },
      { onConflict: 'user_id, item_type' },
    )

  if (upsertError) {
    console.error('Unable to equip item.', upsertError)
    return c.json({ error: 'Unable to equip item.' }, 500)
  }

  return c.json({ equipped: true, item_type, item_id })
})

inventoryRouter.patch('/inventory/unequip', async (c) => {
  const parsed = z.object({ item_type: itemTypeSchema }).safeParse(await c.req.json().catch(() => null))
  if (!parsed.success) {
    return c.json({ error: 'Datos de desequipamiento inválidos.' }, 400)
  }

  const userId = c.get('auth').id
  const { item_type } = parsed.data

  const { error } = await supabaseAdmin
    .from('user_equipped_profile_items')
    .delete()
    .eq('user_id', userId)
    .eq('item_type', item_type)

  if (error) {
    console.error('Unable to unequip item.', error)
    return c.json({ error: 'Unable to unequip item.' }, 500)
  }

  return c.json({ unequipped: true, item_type })
})

// Admin-only: grant an item to a user
inventoryRouter.post('/admin/inventory/grant', async (c) => {
  const parsed = grantItemSchema.safeParse(await c.req.json().catch(() => null))
  if (!parsed.success) {
    return c.json({ error: 'Datos de asignación inválidos.' }, 400)
  }

  const { user_id, item_id, acquired_via } = parsed.data

  const [profileCheck, itemCheck] = await Promise.all([
    supabaseAdmin.from('profiles').select('id').eq('id', user_id).maybeSingle(),
    supabaseAdmin.from('profile_items').select('id, is_active').eq('id', item_id).maybeSingle(),
  ])

  if (profileCheck.error || itemCheck.error) {
    console.error('Unable to validate item grant.', profileCheck.error ?? itemCheck.error)
    return c.json({ error: 'Unable to validate item grant.' }, 500)
  }
  if (!profileCheck.data) {
    return c.json({ error: 'Usuario no encontrado.' }, 404)
  }
  if (!itemCheck.data || !itemCheck.data.is_active) {
    return c.json({ error: 'Ítem no encontrado o inactivo.' }, 400)
  }

  const { error: insertError } = await supabaseAdmin
    .from('user_profile_items')
    .insert({ user_id, item_id, acquired_via })

  if (insertError) {
    if (insertError.code === '23505') {
      return c.json({ error: 'El usuario ya posee este ítem.' }, 409)
    }
    console.error('Unable to grant item.', insertError)
    return c.json({ error: 'Unable to grant item.' }, 500)
  }

  return c.json({ granted: true, user_id, item_id }, 201)
})
