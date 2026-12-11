import { Hono } from 'hono'
import { cors } from 'hono/cors'
import type { AppEnv } from './lib/auth.ts'
import { adventCalendarRouter } from './routes/adventCalendar.ts'
import { adminRouter } from './routes/admin.ts'
import { catalogSearchRouter } from './routes/catalogSearch.ts'
import { collectionRouter } from './routes/collection.ts'
import { homeRouter } from './routes/home.ts'
import { inventoryRouter } from './routes/inventory.ts'
import { marketRouter } from './routes/market.ts'
import { medalsRouter } from './routes/medals.ts'
import { minigamesRouter } from './routes/minigames.ts'
import { profileRouter } from './routes/profile.ts'
import { adminReportsRouter, reportsRouter } from './routes/reports.ts'
import { socialRouter } from './routes/social.ts'
import { notificationsRouter } from './routes/notifications.ts'

const configuredOrigins = (
  Deno.env.get('ALLOWED_ORIGINS') ??
  'https://briandeveloper.github.io,http://localhost:5173,http://127.0.0.1:5173'
)
  .split(',')
  .map((entry) => entry.trim().replace(/\/+$/, ''))
  .filter(Boolean)

const mobileAppOrigins = new Set([
  'capacitor://localhost',
  'http://localhost',
  'https://localhost',
])

const allowedOrigins = new Set([...configuredOrigins, ...mobileAppOrigins])

const app = new Hono<AppEnv>().basePath('/api')

app.use(
  '*',
  cors({
    origin: (origin) => {
      if (!origin) return configuredOrigins[0] ?? '*'
      const normalized = origin.replace(/\/+$/, '')
      return allowedOrigins.has(normalized) ? origin : ''
    },
    allowMethods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowHeaders: ['authorization', 'apikey', 'content-type', 'x-client-info'],
    credentials: true,
    maxAge: 86400,
  }),
)

app.get('/health', (c) => {
  return c.json({ ok: true, runtime: 'supabase-edge' })
})

app.route('/', reportsRouter)
app.route('/', homeRouter)
app.route('/', collectionRouter)
app.route('/', inventoryRouter)
app.route('/', medalsRouter)
app.route('/', marketRouter)
app.route('/', profileRouter)
app.route('/', socialRouter)
app.route('/', notificationsRouter)
app.route('/', adventCalendarRouter)
app.route('/', minigamesRouter)
app.route('/admin', adminRouter)
app.route('/admin', adminReportsRouter)
app.route('/', catalogSearchRouter)

app.onError((err, c) => {
  console.error('Unhandled Edge Function error:', err)
  return c.json({ error: 'Internal server error.' }, 500)
})

Deno.serve(app.fetch)
