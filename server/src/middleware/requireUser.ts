import type { RequestHandler } from 'express'
import { supabaseAdmin } from '../lib/supabaseAdmin.js'

export const requireUser: RequestHandler = async (request, response, next) => {
  const token = request.header('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]
  if (!token) {
    response.status(401).json({ error: 'Authentication required.' })
    return
  }

  try {
    const { data, error } = await supabaseAdmin.auth.getUser(token)
    if (error || !data.user) {
      response.status(401).json({ error: 'Authentication required.' })
      return
    }

    response.locals.userId = data.user.id
    next()
  } catch (error) {
    console.error('User authentication failed unexpectedly.', error)
    response.status(500).json({ error: 'Unable to verify access.' })
  }
}
