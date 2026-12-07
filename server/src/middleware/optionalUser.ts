import type { RequestHandler } from 'express'
import { supabaseAdmin } from '../lib/supabaseAdmin.js'

export const optionalUser: RequestHandler = async (request, response, next) => {
  const authorization = request.header('authorization')
  if (!authorization) {
    next()
    return
  }

  const token = authorization.match(/^Bearer\s+(.*)$/i)?.[1]?.trim()
  if (!token) {
    next()
    return
  }

  try {
    const { data, error } = await supabaseAdmin.auth.getUser(token)
    if (error || !data.user) {
      response.status(401).json({ error: 'Invalid or expired session.' })
      return
    }

    response.locals.userId = data.user.id
    response.locals.userEmail = data.user.email ?? null
    next()
  } catch (error) {
    console.error('Optional user authentication failed unexpectedly.', error)
    response.status(500).json({ error: 'Unable to verify access.' })
  }
}
