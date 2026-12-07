import { Hono } from 'hono'
import { z } from 'zod'
import { type AppEnv, optionalAuth, requireAdmin } from '../lib/auth.ts'
import { supabaseAdmin } from '../lib/supabase.ts'

const reportBucket = 'report-attachments'
const maxAttachments = 3

const reportTypeSchema = z.enum(['bug', 'suggestion'])
const anonIdSchema = z.string().uuid()

const createReportSchema = z.object({
  type: reportTypeSchema,
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().min(1).max(4000),
  anonId: anonIdSchema.optional(),
})

const attachmentsSchema = z.object({
  paths: z.array(z.string().min(1).max(500)).max(maxAttachments),
  anonId: anonIdSchema.optional(),
})

function authorLabel(email: string | null, userId: string | null, anonId: string | null) {
  if (userId) return (email ?? `Usuario-${userId.slice(0, 8)}`).slice(0, 160)
  return `Anónimo-${(anonId ?? '').slice(0, 8)}`
}

function isValidAttachmentPath(path: string, reportId: string, ownerKey: string) {
  const segments = path.split('/')
  if (segments.length !== 3) return false
  const [pathReportId, pathOwnerKey, filename] = segments
  if (pathReportId !== reportId || pathOwnerKey !== ownerKey) return false
  return /^[a-zA-Z0-9._-]+$/.test(filename) && !filename.includes('..')
}

async function loadReportOwner(reportId: string) {
  return supabaseAdmin
    .from('bug_reports')
    .select('id, user_id, anon_id, attachment_paths')
    .eq('id', reportId)
    .maybeSingle()
}

async function removeReportFiles(paths: string[]) {
  if (paths.length === 0) return null
  const { error } = await supabaseAdmin.storage.from(reportBucket).remove(paths)
  return error
}

export const reportsRouter = new Hono<AppEnv>()
reportsRouter.use('*', optionalAuth)

reportsRouter.post('/reports', async (c) => {
  const rawBody = await c.req.json().catch(() => null)
  const parsed = createReportSchema.safeParse(rawBody)
  if (!parsed.success) {
    return c.json({ error: 'Invalid report data.', details: parsed.error.flatten() }, 400)
  }

  const auth = c.get('optionalAuth')
  const anonId = parsed.data.anonId ?? null
  if (!auth && !anonId) {
    return c.json({ error: 'An anonymous identifier is required.' }, 400)
  }

  const { data, error } = await supabaseAdmin
    .from('bug_reports')
    .insert({
      report_type: parsed.data.type,
      title: parsed.data.title,
      description: parsed.data.description,
      user_id: auth?.id ?? null,
      anon_id: auth ? null : anonId,
      author_label: authorLabel(auth?.email ?? null, auth?.id ?? null, anonId),
    })
    .select('id, report_type, title, description, author_label, created_at')
    .single()

  if (error) {
    console.error('Unable to create report.', error)
    return c.json({ error: 'Unable to create the report.' }, 500)
  }

  return c.json({ report: data }, 201)
})

reportsRouter.patch('/reports/:id/attachments', async (c) => {
  const rawBody = await c.req.json().catch(() => null)
  const parsed = attachmentsSchema.safeParse(rawBody)
  if (!parsed.success) {
    return c.json({ error: 'Invalid attachment data.', details: parsed.error.flatten() }, 400)
  }

  const reportId = c.req.param('id')
  const auth = c.get('optionalAuth')
  const anonId = parsed.data.anonId ?? null
  const { data: report, error: reportError } = await loadReportOwner(reportId)
  if (reportError) {
    console.error('Unable to load report for attachments.', reportError)
    return c.json({ error: 'Unable to update the report.' }, 500)
  }
  if (!report) {
    return c.json({ error: 'Report not found.' }, 404)
  }

  const ownerKey = report.user_id
    ? auth?.id === report.user_id
      ? report.user_id
      : null
    : anonId === report.anon_id
      ? report.anon_id
      : null
  if (!ownerKey) {
    return c.json({ error: 'You cannot update this report.' }, 403)
  }

  if (parsed.data.paths.some((path) => !isValidAttachmentPath(path, reportId, ownerKey))) {
    return c.json({ error: 'One or more attachment paths are invalid.' }, 400)
  }

  const { data, error } = await supabaseAdmin
    .from('bug_reports')
    .update({ attachment_paths: parsed.data.paths })
    .eq('id', reportId)
    .select('id, attachment_paths')
    .maybeSingle()

  if (error) {
    console.error('Unable to save report attachments.', error)
    return c.json({ error: 'Unable to save report attachments.' }, 500)
  }

  return c.json({ report: data })
})

reportsRouter.delete('/reports/:id', async (c) => {
  const reportId = c.req.param('id')
  const auth = c.get('optionalAuth')
  const anonIdQuery = c.req.query('anonId')
  const anonId = anonIdQuery && anonIdSchema.safeParse(anonIdQuery).success
    ? anonIdQuery
    : null
  const { data: report, error: reportError } = await loadReportOwner(reportId)
  if (reportError) {
    console.error('Unable to load report for cleanup.', reportError)
    return c.json({ error: 'Unable to delete the report.' }, 500)
  }
  if (!report) {
    return c.json({ error: 'Report not found.' }, 404)
  }

  const ownsReport = report.user_id
    ? auth?.id === report.user_id
    : anonId === report.anon_id
  if (!ownsReport) {
    return c.json({ error: 'You cannot delete this report.' }, 403)
  }

  const removeError = await removeReportFiles(report.attachment_paths ?? [])
  if (removeError) {
    console.error('Unable to delete report attachments.', removeError)
    return c.json({ error: 'Unable to delete report attachments.' }, 500)
  }

  const { error } = await supabaseAdmin.from('bug_reports').delete().eq('id', reportId)
  if (error) {
    console.error('Unable to delete report.', error)
    return c.json({ error: 'Unable to delete the report.' }, 500)
  }

  return c.json({ deleted: true })
})

export const adminReportsRouter = new Hono<AppEnv>()
adminReportsRouter.use('*', requireAdmin)

adminReportsRouter.get('/reports', async (c) => {
  const { data, error } = await supabaseAdmin
    .from('bug_reports')
    .select('id, report_type, title, description, author_label, attachment_paths, created_at')
    .order('created_at', { ascending: false })

  if (error) {
    console.error('Unable to load reports.', error)
    return c.json({ error: 'Unable to load reports.' }, 500)
  }

  const reports = await Promise.all(
    (data ?? []).map(async (report) => {
      const paths = report.attachment_paths ?? []
      const attachments = await Promise.all(
        paths.map(async (path: string) => {
          const { data: signed, error: signedError } = await supabaseAdmin.storage
            .from(reportBucket)
            .createSignedUrl(path, 3600)
          if (signedError) {
            console.error('Unable to sign report attachment.', signedError)
            return { path, url: null }
          }
          return { path, url: signed.signedUrl }
        }),
      )
      return { ...report, attachments }
    }),
  )

  return c.json({ reports })
})

adminReportsRouter.delete('/reports/:id', async (c) => {
  const reportId = c.req.param('id')
  const { data, error } = await supabaseAdmin
    .from('bug_reports')
    .select('id, attachment_paths')
    .eq('id', reportId)
    .maybeSingle()

  if (error) {
    console.error('Unable to load report for deletion.', error)
    return c.json({ error: 'Unable to delete the report.' }, 500)
  }
  if (!data) {
    return c.json({ error: 'Report not found.' }, 404)
  }

  const removeError = await removeReportFiles(data.attachment_paths ?? [])
  if (removeError) {
    console.error('Unable to delete report attachments.', removeError)
    return c.json({ error: 'Unable to delete report attachments.' }, 500)
  }

  const { error: deleteError } = await supabaseAdmin
    .from('bug_reports')
    .delete()
    .eq('id', reportId)
  if (deleteError) {
    console.error('Unable to delete report.', deleteError)
    return c.json({ error: 'Unable to delete the report.' }, 500)
  }

  return c.json({ deleted: true })
})
