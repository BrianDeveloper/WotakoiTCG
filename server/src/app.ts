import cors from 'cors'
import express from 'express'
import { env } from './config/env.js'
import { adminRouter } from './routes/admin.js'
import { adventCalendarRouter } from './routes/adventCalendar.js'
import { catalogSearchRouter } from './routes/catalogSearch.js'
import { collectionRouter } from './routes/collection.js'
import { homeRouter } from './routes/home.js'
import { inventoryRouter } from './routes/inventory.js'
import { marketRouter } from './routes/market.js'
import { medalsRouter } from './routes/medals.js'
import { minigamesRouter } from './routes/minigames.js'
import { notificationsRouter } from './routes/notifications.js'
import { profileRouter } from './routes/profile.js'
import { adminReportsRouter, reportsRouter } from './routes/reports.js'
import { socialRouter } from './routes/social.js'

export const app = express()

app.disable('x-powered-by')
app.use(cors({ origin: env.CLIENT_ORIGIN }))
app.use(express.json({ limit: '1mb' }))
app.get('/api/health', (_request, response) => {
  response.json({ status: 'ok' })
})
app.use('/api/admin', adminRouter)
app.use('/api/admin', adminReportsRouter)
app.use('/api', reportsRouter)
app.use('/api', adventCalendarRouter)
app.use('/api', catalogSearchRouter)
app.use('/api', homeRouter)
app.use('/api', collectionRouter)
app.use('/api', inventoryRouter)
app.use('/api', medalsRouter)
app.use('/api', marketRouter)
app.use('/api', minigamesRouter)
app.use('/api', notificationsRouter)
app.use('/api', profileRouter)
app.use('/api', socialRouter)
