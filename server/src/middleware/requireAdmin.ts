import type { RequestHandler } from 'express'
import { supabaseAdmin } from '../lib/supabaseAdmin.js'

export const requireAdmin: RequestHandler = async (request, response, next) => {
  const authorization = request.header('authorization')
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1]

  if (!token) {
    response.status(401).json({ error: 'Authentication required.' })
    return
  }

  try {
    const { data: authData, error: authError } = await supabaseAdmin.auth.getUser(token)
    if (authError || !authData.user) {
      response.status(401).json({ error: 'Authentication required.' })
      return
    }

    const { data: role, error: roleError } = await supabaseAdmin
      .from('user_roles')
      .select('role')
      .eq('user_id', authData.user.id)
      .eq('role', 'admin')
      .maybeSingle()

    if (roleError) {
      console.error('Unable to verify admin role.', roleError)
      response.status(500).json({ error: 'Unable to verify access.' })
      return
    }
    if (!role) {
      response.status(403).json({ error: 'Administrator access required.' })
      return
    }

    response.locals.adminUserId = authData.user.id
    next()
  } catch (error) {
    console.error('Admin authentication failed unexpectedly.', error)
    response.status(500).json({ error: 'Unable to verify access.' })
  }
}
