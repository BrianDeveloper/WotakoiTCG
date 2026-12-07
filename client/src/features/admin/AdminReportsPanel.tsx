import { useCallback, useEffect, useState } from 'react'
import {
  Bug,
  ChevronLeft,
  ChevronRight,
  ImageOff,
  Lightbulb,
  LoaderCircle,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react'
import { useToast } from '../../components/toast/useToast'
import { apiRequest } from '../../lib/api'
import { CollapsibleAdminSection } from './CollapsibleAdminSection'

type ReportType = 'bug' | 'suggestion'

type ReportAttachment = {
  path: string
  url: string | null
}

type AdminReport = {
  id: string
  report_type: ReportType
  title: string
  description: string
  author_label: string
  created_at: string
  attachments: ReportAttachment[]
}

type PreviewState = {
  reportId: string
  index: number
}

function formatReportDate(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat('es', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}

export function AdminReportsPanel({
  onToggle,
  open,
  token,
}: {
  onToggle: () => void
  open: boolean
  token: string
}) {
  const showToast = useToast()
  const [reports, setReports] = useState<AdminReport[]>([])
  const [loading, setLoading] = useState(false)
  const [loadedOnce, setLoadedOnce] = useState(false)
  const [error, setError] = useState('')
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [preview, setPreview] = useState<PreviewState | null>(null)

  const loadReports = useCallback(async () => {
    if (!token) return
    setLoading(true)
    setError('')
    try {
      const response = await apiRequest<{ reports: AdminReport[] }>('/api/admin/reports', token)
      setReports(response.reports)
      setLoadedOnce(true)
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'No se pudieron cargar los reportes.')
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    if (open && !loadedOnce && !loading) {
      void Promise.resolve().then(loadReports)
    }
  }, [loadReports, loadedOnce, loading, open])

  useEffect(() => {
    if (!preview) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPreview(null)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [preview])

  const deleteReport = async (report: AdminReport) => {
    if (!window.confirm(`¿Eliminar definitivamente el reporte "${report.title}" y sus capturas?`)) {
      return
    }
    setDeletingId(report.id)
    setError('')
    try {
      await apiRequest<{ deleted: boolean }>(`/api/admin/reports/${report.id}`, token, {
        method: 'DELETE',
      })
      setReports((current) => current.filter((item) => item.id !== report.id))
      setPreview((current) => (current?.reportId === report.id ? null : current))
      showToast('Reporte y capturas eliminados.')
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'No se pudo eliminar el reporte.')
    } finally {
      setDeletingId(null)
    }
  }

  const previewReport = preview ? reports.find((report) => report.id === preview.reportId) ?? null : null
  const previewAttachment = previewReport?.attachments[preview?.index ?? 0] ?? null
  const movePreview = (direction: -1 | 1) => {
    if (!preview || !previewReport || previewReport.attachments.length === 0) return
    const nextIndex =
      (preview.index + direction + previewReport.attachments.length) % previewReport.attachments.length
    setPreview({ reportId: preview.reportId, index: nextIndex })
  }

  return (
    <>
      <CollapsibleAdminSection
        badge={`${reports.length} ${reports.length === 1 ? 'reporte' : 'reportes'}`}
        icon={<Bug aria-hidden="true" className="h-5 w-5 text-rose-200" />}
        id="admin-reports"
        onToggle={onToggle}
        open={open}
        subtitle="Revisa bugs y sugerencias enviadas por la comunidad, abre sus capturas o elimina el reporte definitivamente."
        title="Reportes y sugerencias"
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted">
            Solo los administradores pueden ver y eliminar estos reportes.
          </p>
          <button
            className="inline-flex min-h-9 items-center gap-2 border-2 border-black bg-[#0b0d13] px-3 text-[10px] font-black uppercase text-white transition hover:bg-panel-raised disabled:cursor-not-allowed disabled:opacity-50"
            disabled={loading}
            onClick={() => void loadReports()}
            type="button"
          >
            <RefreshCw aria-hidden="true" className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Actualizar
          </button>
        </div>

        {error && (
          <p className="mb-4 border-2 border-rose-950 bg-rose-950/40 px-4 py-3 text-sm text-rose-100">
            {error}
          </p>
        )}

        {loading && !loadedOnce ? (
          <div className="flex items-center gap-2 text-sm text-muted">
            <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
            Cargando reportes...
          </div>
        ) : reports.length === 0 ? (
          <div className="border-2 border-dashed border-[#2b3247] px-4 py-8 text-center">
            <Bug aria-hidden="true" className="mx-auto h-8 w-8 text-muted" />
            <p className="mt-3 text-sm font-bold text-white">Todavía no hay reportes.</p>
            <p className="mt-1 text-xs text-muted">Los envíos del widget aparecerán aquí.</p>
          </div>
        ) : (
          <div className="grid gap-3">
            {reports.map((report) => (
              <article className="border-2 border-black bg-[#0b0d13] p-4" key={report.id}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 border-2 border-black px-2 py-0.5 text-[9px] font-black uppercase ${
                          report.report_type === 'bug'
                            ? 'bg-rose-300 text-ink'
                            : 'bg-amber-300 text-ink'
                        }`}
                      >
                        {report.report_type === 'bug' ? (
                          <Bug aria-hidden="true" className="h-3 w-3" />
                        ) : (
                          <Lightbulb aria-hidden="true" className="h-3 w-3" />
                        )}
                        {report.report_type === 'bug' ? 'Bug' : 'Sugerencia'}
                      </span>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-muted">
                        {formatReportDate(report.created_at)}
                      </span>
                    </div>
                    <h3 className="mt-2 break-words font-display text-lg font-black uppercase text-white">
                      {report.title}
                    </h3>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-violet-200">
                      Autor: {report.author_label}
                    </p>
                  </div>
                  <button
                    aria-label={`Eliminar reporte ${report.title}`}
                    className="inline-flex min-h-9 items-center gap-1.5 border-2 border-black bg-rose-300 px-3 text-[10px] font-black uppercase text-ink transition hover:bg-rose-200 disabled:cursor-not-allowed disabled:opacity-60"
                    disabled={deletingId === report.id}
                    onClick={() => void deleteReport(report)}
                    type="button"
                  >
                    {deletingId === report.id ? (
                      <LoaderCircle aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                    )}
                    Eliminar
                  </button>
                </div>

                <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-muted">
                  {report.description}
                </p>

                {report.attachments.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {report.attachments.map((attachment, index) => (
                      <button
                        aria-label={`Ampliar captura ${index + 1} de ${report.title}`}
                        className="relative h-20 w-20 overflow-hidden border-2 border-black bg-panel transition hover:border-violet-300"
                        key={attachment.path}
                        onClick={() => setPreview({ reportId: report.id, index })}
                        type="button"
                      >
                        {attachment.url ? (
                          <img
                            alt={`Captura ${index + 1} del reporte ${report.title}`}
                            className="h-full w-full object-cover"
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            src={attachment.url}
                          />
                        ) : (
                          <span className="grid h-full w-full place-items-center text-muted">
                            <ImageOff aria-hidden="true" className="h-5 w-5" />
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </CollapsibleAdminSection>

      {preview && previewReport && previewAttachment && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/90 p-3 backdrop-blur-sm sm:p-6"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setPreview(null)
          }}
        >
          <section
            aria-label={`Captura del reporte ${previewReport.title}`}
            aria-modal="true"
            className="relative flex max-h-[calc(100dvh-1.5rem)] w-full max-w-6xl flex-col items-center gap-3"
            role="dialog"
          >
            <div className="flex w-full items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-xs font-black uppercase tracking-wider text-violet-200">
                  {previewReport.title}
                </p>
                <p className="text-[10px] text-muted">
                  Captura {(preview?.index ?? 0) + 1} de {previewReport.attachments.length}
                </p>
              </div>
              <button
                aria-label="Cerrar vista ampliada"
                className="grid h-10 w-10 shrink-0 place-items-center border-2 border-black bg-panel text-white transition hover:bg-rose-300 hover:text-ink"
                onClick={() => setPreview(null)}
                type="button"
              >
                <X aria-hidden="true" className="h-5 w-5" />
              </button>
            </div>

            <div className="relative flex min-h-0 w-full flex-1 items-center justify-center">
              {previewAttachment.url ? (
                <img
                  alt={`Captura ${(preview?.index ?? 0) + 1} del reporte ${previewReport.title}`}
                  className="max-h-[calc(100dvh-9rem)] max-w-full border-2 border-black object-contain"
                  referrerPolicy="no-referrer"
                  src={previewAttachment.url}
                />
              ) : (
                <div className="grid min-h-64 w-full place-items-center border-2 border-black bg-panel text-muted">
                  <ImageOff aria-hidden="true" className="h-10 w-10" />
                </div>
              )}
            </div>

            {previewReport.attachments.length > 1 && (
              <div className="flex items-center gap-3">
                <button
                  aria-label="Captura anterior"
                  className="grid h-10 w-10 place-items-center border-2 border-black bg-panel text-white transition hover:bg-violet-300 hover:text-ink"
                  onClick={() => movePreview(-1)}
                  type="button"
                >
                  <ChevronLeft aria-hidden="true" className="h-5 w-5" />
                </button>
                <button
                  aria-label="Captura siguiente"
                  className="grid h-10 w-10 place-items-center border-2 border-black bg-panel text-white transition hover:bg-violet-300 hover:text-ink"
                  onClick={() => movePreview(1)}
                  type="button"
                >
                  <ChevronRight aria-hidden="true" className="h-5 w-5" />
                </button>
              </div>
            )}
          </section>
        </div>
      )}
    </>
  )
}
