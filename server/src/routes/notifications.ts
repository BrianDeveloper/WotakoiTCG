import { Router } from 'express'
import { z } from 'zod'
import { requireUser } from '../middleware/requireUser.js'
import { supabaseAdmin } from '../lib/supabaseAdmin.js'

const notificationIdSchema = z.string().uuid()

export const notificationsRouter = Router()
notificationsRouter.use(requireUser)

notificationsRouter.get('/notifications', async (_request, response) => {
  const userId: string = response.locals.userId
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
      .select('id, event_type, title, body, href, actor_id, metadata, read_at, created_at, expires_at')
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
    response.status(500).json({ error: 'No se pudieron cargar las notificaciones.' })
    return
  }

  response.json({
    notifications: listResult.data ?? [],
    unreadCount: unreadResult.count ?? 0,
  })
})

notificationsRouter.patch('/notifications/:id/read', async (request, response) => {
  const id = notificationIdSchema.safeParse(request.params.id)
  if (!id.success) {
    response.status(400).json({ error: 'ID de notificación inválido.' })
    return
  }

  const readAt = new Date().toISOString()
  const { data, error } = await supabaseAdmin
    .from('notifications')
    .update({ read_at: readAt })
    .eq('id', id.data)
    .eq('user_id', response.locals.userId)
    .is('read_at', null)
    .select('id, read_at')
    .maybeSingle()

  if (error) {
    console.error('Unable to mark notification as read.', error)
    response.status(500).json({ error: 'No se pudo marcar la notificación como leída.' })
    return
  }

  response.json({ read: Boolean(data), readAt: data?.read_at ?? readAt })
})

notificationsRouter.post('/notifications/read-all', async (_request, response) => {
  const readAt = new Date().toISOString()
  const { data, error } = await supabaseAdmin
    .from('notifications')
    .update({ read_at: readAt })
    .eq('user_id', response.locals.userId)
    .is('read_at', null)
    .select('id')

  if (error) {
    console.error('Unable to mark all notifications as read.', error)
    response.status(500).json({ error: 'No se pudieron marcar las notificaciones como leídas.' })
    return
  }

  response.json({ updated: data?.length ?? 0, readAt })
})
