import { Router } from 'express'
import { z } from 'zod'
import { supabaseAdmin } from '../lib/supabaseAdmin.js'
import { optionalUser } from '../middleware/optionalUser.js'
import { requireAdmin } from '../middleware/requireAdmin.js'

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

export const reportsRouter = Router()
reportsRouter.use(optionalUser)

reportsRouter.post('/reports', async (request, response) => {
  const parsed = createReportSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({ error: 'Invalid report data.', details: parsed.error.flatten() })
    return
  }

  const userId: string | undefined = response.locals.userId
  const userEmail: string | null = response.locals.userEmail ?? null
  const anonId = parsed.data.anonId ?? null
  if (!userId && !anonId) {
    response.status(400).json({ error: 'An anonymous identifier is required.' })
    return
  }

  const { data, error } = await supabaseAdmin
    .from('bug_reports')
    .insert({
      report_type: parsed.data.type,
      title: parsed.data.title,
      description: parsed.data.description,
      user_id: userId ?? null,
      anon_id: userId ? null : anonId,
      author_label: authorLabel(userEmail, userId ?? null, anonId),
    })
    .select('id, report_type, title, description, author_label, created_at')
    .single()

  if (error) {
    console.error('Unable to create report.', error)
    response.status(500).json({ error: 'Unable to create the report.' })
    return
  }

  response.status(201).json({ report: data })
})

reportsRouter.patch('/reports/:id/attachments', async (request, response) => {
  const parsed = attachmentsSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({ error: 'Invalid attachment data.', details: parsed.error.flatten() })
    return
  }

  const reportId = request.params.id
  const userId: string | undefined = response.locals.userId
  const anonId = parsed.data.anonId ?? null
  const { data: report, error: reportError } = await loadReportOwner(reportId)
  if (reportError) {
    console.error('Unable to load report for attachments.', reportError)
    response.status(500).json({ error: 'Unable to update the report.' })
    return
  }
  if (!report) {
    response.status(404).json({ error: 'Report not found.' })
    return
  }

  const ownerKey = report.user_id
    ? userId === report.user_id
      ? report.user_id
      : null
    : anonId === report.anon_id
      ? report.anon_id
      : null
  if (!ownerKey) {
    response.status(403).json({ error: 'You cannot update this report.' })
    return
  }

  if (parsed.data.paths.some((path) => !isValidAttachmentPath(path, reportId, ownerKey))) {
    response.status(400).json({ error: 'One or more attachment paths are invalid.' })
    return
  }

  const { data, error } = await supabaseAdmin
    .from('bug_reports')
    .update({ attachment_paths: parsed.data.paths })
    .eq('id', reportId)
    .select('id, attachment_paths')
    .maybeSingle()

  if (error) {
    console.error('Unable to save report attachments.', error)
    response.status(500).json({ error: 'Unable to save report attachments.' })
    return
  }

  response.json({ report: data })
})

reportsRouter.delete('/reports/:id', async (request, response) => {
  const reportId = request.params.id
  const userId: string | undefined = response.locals.userId
  const anonIdQuery = request.query.anonId
  const anonId = typeof anonIdQuery === 'string' && anonIdSchema.safeParse(anonIdQuery).success
    ? anonIdQuery
    : null
  const { data: report, error: reportError } = await loadReportOwner(reportId)
  if (reportError) {
    console.error('Unable to load report for cleanup.', reportError)
    response.status(500).json({ error: 'Unable to delete the report.' })
    return
  }
  if (!report) {
    response.status(404).json({ error: 'Report not found.' })
    return
  }

  const ownsReport = report.user_id
    ? userId === report.user_id
    : anonId === report.anon_id
  if (!ownsReport) {
    response.status(403).json({ error: 'You cannot delete this report.' })
    return
  }

  const paths = report.attachment_paths ?? []
  const removeError = await removeReportFiles(paths)
  if (removeError) {
    console.error('Unable to delete report attachments.', removeError)
    response.status(500).json({ error: 'Unable to delete report attachments.' })
    return
  }

  const { error } = await supabaseAdmin.from('bug_reports').delete().eq('id', reportId)
  if (error) {
    console.error('Unable to delete report.', error)
    response.status(500).json({ error: 'Unable to delete the report.' })
    return
  }

  response.json({ deleted: true })
})

export const adminReportsRouter = Router()
adminReportsRouter.use(requireAdmin)

adminReportsRouter.get('/reports', async (_request, response) => {
  const { data, error } = await supabaseAdmin
    .from('bug_reports')
    .select('id, report_type, title, description, author_label, attachment_paths, created_at')
    .order('created_at', { ascending: false })

  if (error) {
    console.error('Unable to load reports.', error)
    response.status(500).json({ error: 'Unable to load reports.' })
    return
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

  response.json({ reports })
})

adminReportsRouter.delete('/reports/:id', async (request, response) => {
  const reportId = request.params.id
  const { data, error } = await supabaseAdmin
    .from('bug_reports')
    .select('id, attachment_paths')
    .eq('id', reportId)
    .maybeSingle()

  if (error) {
    console.error('Unable to load report for deletion.', error)
    response.status(500).json({ error: 'Unable to delete the report.' })
    return
  }
  if (!data) {
    response.status(404).json({ error: 'Report not found.' })
    return
  }

  const removeError = await removeReportFiles(data.attachment_paths ?? [])
  if (removeError) {
    console.error('Unable to delete report attachments.', removeError)
    response.status(500).json({ error: 'Unable to delete report attachments.' })
    return
  }

  const { error: deleteError } = await supabaseAdmin
    .from('bug_reports')
    .delete()
    .eq('id', reportId)
  if (deleteError) {
    console.error('Unable to delete report.', deleteError)
    response.status(500).json({ error: 'Unable to delete the report.' })
    return
  }

  response.json({ deleted: true })
})
