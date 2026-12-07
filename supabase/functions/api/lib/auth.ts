import type { Context, Next } from 'hono'
import { supabaseAdmin } from './supabase.ts'

export interface AuthenticatedUser {
  id: string
  email: string | null
  token: string
}

export type AppEnv = {
  Variables: {
    auth: AuthenticatedUser
    optionalAuth: AuthenticatedUser | null
  }
}

export async function requireUser(c: Context<AppEnv>, next: Next) {
  const header = c.req.header('authorization')
  if (!header?.startsWith('Bearer ')) {
    return c.json({ error: 'Missing bearer token.' }, 401)
  }

  const token = header.slice('Bearer '.length).trim()
  const { data, error } = await supabaseAdmin.auth.getUser(token)

  if (error || !data.user) {
    return c.json({ error: 'Invalid or expired session.' }, 401)
  }

  c.set('auth', {
    id: data.user.id,
    email: data.user.email ?? null,
    token,
  })

  await next()
}

export async function optionalAuth(c: Context<AppEnv>, next: Next) {
  c.set('optionalAuth', null)
  const header = c.req.header('authorization')
  if (!header?.startsWith('Bearer ')) {
    await next()
    return
  }

  const token = header.slice('Bearer '.length).trim()
  if (!token) {
    await next()
    return
  }

  const { data, error } = await supabaseAdmin.auth.getUser(token)
  if (error || !data.user) {
    return c.json({ error: 'Invalid or expired session.' }, 401)
  }

  c.set('optionalAuth', {
    id: data.user.id,
    email: data.user.email ?? null,
    token,
  })

  await next()
}

export async function requireAdmin(c: Context<AppEnv>, next: Next) {
  const header = c.req.header('authorization')
  if (!header?.startsWith('Bearer ')) {
    return c.json({ error: 'Missing bearer token.' }, 401)
  }

  const token = header.slice('Bearer '.length).trim()
  const { data, error } = await supabaseAdmin.auth.getUser(token)

  if (error || !data.user) {
    return c.json({ error: 'Invalid or expired session.' }, 401)
  }

  const { data: roleRow, error: roleError } = await supabaseAdmin
    .from('user_roles')
    .select('role')
    .eq('user_id', data.user.id)
    .maybeSingle()

  if (roleError) {
    return c.json({ error: 'Unable to verify admin privileges.' }, 500)
  }

  if (roleRow?.role !== 'admin') {
    return c.json({ error: 'Admin access required.' }, 403)
  }

  c.set('auth', {
    id: data.user.id,
    email: data.user.email ?? null,
    token,
  })

  await next()
}
