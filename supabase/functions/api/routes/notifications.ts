import { type Context, Hono } from 'hono'
import { z } from 'zod'
import { type AppEnv, requireUser } from '../lib/auth.ts'
import { supabaseAdmin } from '../lib/supabase.ts'

const notificationIdSchema = z.string().uuid()

export const notificationsRouter = new Hono<AppEnv>()
notificationsRouter.use('*', requireUser)

notificationsRouter.get('/notifications', async (c) => {
  const userId = c.get('auth').id
  const nowIso = new Date().toISOString()

  const { error: purgeError } = await supabaseAdmin
    .from('notifications')
    .delete()
    .eq('user_id', userId)
    .lte('expires_at', nowIso)
  if (purgeError) {
    console.error('Unable to purge expired notifications.', purgeError)
  }

  const [listResult, unreadResult] = await Promise.all([
    supabaseAdmin
      .from('notifications')
      .select(
        'id, event_type, title, body, href, actor_id, metadata, read_at, created_at, expires_at',
      )
      .eq('user_id', userId)
      .gt('expires_at', nowIso)
      .order('created_at', { ascending: false })
      .limit(50),
    supabaseAdmin
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .is('read_at', null)
      .gt('expires_at', nowIso),
  ])

  if (listResult.error || unreadResult.error) {
    console.error(
      'Unable to load notifications.',
      listResult.error ?? unreadResult.error,
    )
    return c.json({ error: 'No se pudieron cargar las notificaciones.' }, 500)
  }

  return c.json({
    notifications: listResult.data ?? [],
    unreadCount: unreadResult.count ?? 0,
  })
})

notificationsRouter.patch('/notifications/:id/read', async (c) => {
  const id = notificationIdSchema.safeParse(c.req.param('id'))
  if (!id.success) {
    return c.json({ error: 'ID de notificación inválido.' }, 400)
  }

  const readAt = new Date().toISOString()
  const { data, error } = await supabaseAdmin
    .from('notifications')
    .update({ read_at: readAt })
    .eq('id', id.data)
    .eq('user_id', c.get('auth').id)
    .is('read_at', null)
    .select('id, read_at')
    .maybeSingle()

  if (error) {
    console.error('Unable to mark notification as read.', error)
    return c.json({ error: 'No se pudo marcar la notificación como leída.' }, 500)
  }

  return c.json({ read: Boolean(data), readAt: data?.read_at ?? readAt })
})

notificationsRouter.post('/notifications/read-all', async (c) => {
  const readAt = new Date().toISOString()
  const { data, error } = await supabaseAdmin
    .from('notifications')
    .update({ read_at: readAt })
    .eq('user_id', c.get('auth').id)
    .is('read_at', null)
    .select('id')

  if (error) {
    console.error('Unable to mark all notifications as read.', error)
    return c.json(
      { error: 'No se pudieron marcar las notificaciones como leídas.' },
      500,
    )
  }

  return c.json({ updated: data?.length ?? 0, readAt })
})
