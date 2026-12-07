import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { Bug, ImagePlus, Lightbulb, LoaderCircle, Send, X } from 'lucide-react'
import { useAuth } from '../../auth/useAuth'
import { useToast } from '../../components/toast/useToast'
import { apiRequest } from '../../lib/api'

type ReportType = 'bug' | 'suggestion'

type AttachmentDraft = {
  id: string
  file: File
  previewUrl: string
}

const reportBucket = 'report-attachments'
const anonStorageKey = 'wotakoi_report_anon_id'
const maxAttachments = 3
const maxAttachmentBytes = 5 * 1024 * 1024
const attachmentExtensions: Record<string, string> = {
  'image/gif': 'gif',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

function getAnonymousId() {
  try {
    const existing = window.localStorage.getItem(anonStorageKey)
    if (existing && /^[0-9a-f-]{36}$/i.test(existing)) return existing
    const next = crypto.randomUUID()
    window.localStorage.setItem(anonStorageKey, next)
    return next
  } catch {
    return crypto.randomUUID()
  }
}

export function ReportWidget() {
  const { session } = useAuth()
  const showToast = useToast()
  const token = session?.access_token ?? ''
  const [open, setOpen] = useState(false)
  const [type, setType] = useState<ReportType>('bug')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [attachments, setAttachments] = useState<AttachmentDraft[]>([])
  const [submitting, setSubmitting] = useState(false)
  const [anonId] = useState(getAnonymousId)
  const titleRef = useRef<HTMLInputElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const attachmentsRef = useRef<AttachmentDraft[]>([])

  useEffect(() => {
    attachmentsRef.current = attachments
  }, [attachments])

  useEffect(() => {
    if (!open) return
    const focusTimeout = window.setTimeout(() => titleRef.current?.focus(), 220)
    return () => window.clearTimeout(focusTimeout)
  }, [open])

  useEffect(() => {
    if (!open) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open])

  useEffect(() => {
    return () => {
      for (const attachment of attachmentsRef.current) {
        URL.revokeObjectURL(attachment.previewUrl)
      }
    }
  }, [])

  const clearAttachments = () => {
    setAttachments((current) => {
      for (const attachment of current) URL.revokeObjectURL(attachment.previewUrl)
      return []
    })
  }

  const resetForm = () => {
    setType('bug')
    setTitle('')
    setDescription('')
    clearAttachments()
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const addAttachments = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(event.target.files ?? [])
    event.currentTarget.value = ''
    if (selected.length === 0) return

    const available = maxAttachments - attachments.length
    if (available <= 0) {
      showToast('Puedes adjuntar un máximo de 3 capturas.')
      return
    }

    const next: AttachmentDraft[] = []
    for (const file of selected.slice(0, available)) {
      const extension = attachmentExtensions[file.type]
      if (!extension) {
        showToast('Las capturas deben ser PNG, JPG, WEBP o GIF.')
        continue
      }
      if (file.size > maxAttachmentBytes) {
        showToast('Cada captura debe pesar 5 MB o menos.')
        continue
      }
      next.push({
        id: crypto.randomUUID(),
        file,
        previewUrl: URL.createObjectURL(file),
      })
    }

    if (selected.length > available) {
      showToast('Solo puedes adjuntar hasta 3 capturas.')
    }
    if (next.length > 0) {
      setAttachments((current) => [...current, ...next])
    }
  }

  const removeAttachment = (id: string) => {
    setAttachments((current) => {
      const target = current.find((attachment) => attachment.id === id)
      if (target) URL.revokeObjectURL(target.previewUrl)
      return current.filter((attachment) => attachment.id !== id)
    })
  }

  const submitReport = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (submitting) return
    const cleanTitle = title.trim()
    const cleanDescription = description.trim()
    if (!cleanTitle) {
      showToast('Escribe un título para el reporte.')
      titleRef.current?.focus()
      return
    }
    if (!cleanDescription) {
      showToast('Describe el bug o la sugerencia.')
      return
    }

    setSubmitting(true)
    let reportId: string | null = null
    const uploadedPaths: string[] = []
    let storageClient: typeof import('../../lib/supabase').supabase = null
    try {
      const { supabase } = await import('../../lib/supabase')
      storageClient = supabase
      if (!storageClient) throw new Error('Supabase Storage no está configurado.')

      const created = await apiRequest<{ report: { id: string } }>('/api/reports', token, {
        method: 'POST',
        body: JSON.stringify({
          type,
          title: cleanTitle,
          description: cleanDescription,
          ...(session?.user.id ? {} : { anonId }),
        }),
      })
      reportId = created.report.id
      const ownerKey = session?.user.id ?? anonId

      for (const attachment of attachments) {
        const extension = attachmentExtensions[attachment.file.type]
        const path = `${reportId}/${ownerKey}/${crypto.randomUUID()}.${extension}`
        const { error } = await storageClient.storage.from(reportBucket).upload(path, attachment.file, {
          cacheControl: '31536000',
          contentType: attachment.file.type,
          upsert: false,
        })
        if (error) throw error
        uploadedPaths.push(path)
      }

      if (uploadedPaths.length > 0) {
        await apiRequest<{ report: { id: string } }>(
          `/api/reports/${reportId}/attachments`,
          token,
          {
            method: 'PATCH',
            body: JSON.stringify({
              paths: uploadedPaths,
              ...(session?.user.id ? {} : { anonId }),
            }),
          },
        )
      }

      showToast(type === 'bug' ? 'Bug reportado. ¡Gracias!' : 'Sugerencia enviada. ¡Gracias!')
      resetForm()
      setOpen(false)
    } catch (error) {
      console.error('Unable to submit report.', error)
      if (uploadedPaths.length > 0 && storageClient) {
        const { error: cleanupError } = await storageClient.storage.from(reportBucket).remove(uploadedPaths)
        if (cleanupError) console.error('Unable to clean up failed report uploads.', cleanupError)
      }
      if (reportId) {
        try {
          const cleanupQuery = session?.user.id ? '' : `?anonId=${encodeURIComponent(anonId)}`
          await apiRequest(`/api/reports/${reportId}${cleanupQuery}`, token, { method: 'DELETE' })
        } catch (cleanupError) {
          console.error('Unable to clean up failed report.', cleanupError)
        }
      }
      showToast(error instanceof Error ? error.message : 'No se pudo enviar el reporte.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="pointer-events-none fixed bottom-24 right-3 z-40 flex w-[min(calc(100vw-1.5rem),24rem)] flex-col items-stretch gap-3 lg:bottom-5 lg:right-5">
      <section
        aria-hidden={!open}
        aria-labelledby="report-widget-title"
        aria-modal="false"
        className={`max-h-[70vh] overflow-y-auto border-2 border-black bg-panel p-4 shadow-[0_6px_0_#000] transition duration-200 ease-out sm:p-5 ${
          open
            ? 'pointer-events-auto translate-y-0 opacity-100'
            : 'pointer-events-none translate-y-2 opacity-0'
        }`}
        id="report-widget-panel"
        inert={!open}
        role="dialog"
      >
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <p className="inline-flex items-center gap-1.5 text-[9px] font-black uppercase tracking-[0.22em] text-violet-200">
                <Bug aria-hidden="true" className="h-3.5 w-3.5" />
                Ayúdanos a mejorar
              </p>
              <h2 className="mt-1 font-display text-xl font-black uppercase text-white" id="report-widget-title">
                Reportar bug o sugerencia
              </h2>
            </div>
            <button
              aria-label="Cerrar reporte"
              className="grid h-9 w-9 shrink-0 place-items-center border-2 border-black text-muted transition hover:text-white"
              onClick={() => setOpen(false)}
              type="button"
            >
              <X aria-hidden="true" className="h-4 w-4" />
            </button>
          </div>

          <form className="grid gap-4" onSubmit={(event) => void submitReport(event)}>
            <fieldset>
              <legend className="text-[10px] font-black uppercase tracking-wider text-muted">Tipo</legend>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button
                  aria-pressed={type === 'bug'}
                  className={`inline-flex min-h-10 items-center justify-center gap-2 border-2 border-black px-3 text-xs font-black uppercase transition ${
                    type === 'bug'
                      ? 'bg-rose-300 text-ink shadow-[0_3px_0_#000]'
                      : 'bg-[#0b0d13] text-muted hover:text-white'
                  }`}
                  onClick={() => setType('bug')}
                  type="button"
                >
                  <Bug aria-hidden="true" className="h-4 w-4" />
                  Bug
                </button>
                <button
                  aria-pressed={type === 'suggestion'}
                  className={`inline-flex min-h-10 items-center justify-center gap-2 border-2 border-black px-3 text-xs font-black uppercase transition ${
                    type === 'suggestion'
                      ? 'bg-amber-300 text-ink shadow-[0_3px_0_#000]'
                      : 'bg-[#0b0d13] text-muted hover:text-white'
                  }`}
                  onClick={() => setType('suggestion')}
                  type="button"
                >
                  <Lightbulb aria-hidden="true" className="h-4 w-4" />
                  Sugerencia
                </button>
              </div>
            </fieldset>

            <label className="grid gap-1.5 text-[10px] font-black uppercase tracking-wider text-muted">
              Título
              <input
                className="min-h-10 w-full border-2 border-black bg-[#0b0d13] px-3 text-sm font-semibold normal-case tracking-normal text-white outline-none placeholder:text-muted focus:border-violet-300"
                maxLength={160}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="Resumen breve del problema o idea"
                ref={titleRef}
                required
                value={title}
              />
            </label>

            <label className="grid gap-1.5 text-[10px] font-black uppercase tracking-wider text-muted">
              Descripción
              <textarea
                className="min-h-28 w-full resize-y border-2 border-black bg-[#0b0d13] px-3 py-2 text-sm font-semibold normal-case tracking-normal text-white outline-none placeholder:text-muted focus:border-violet-300"
                maxLength={4000}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="Cuéntanos qué ocurrió o qué te gustaría ver."
                required
                value={description}
              />
            </label>

            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-muted">
                  Capturas ({attachments.length}/3)
                </span>
                <button
                  className="inline-flex min-h-9 items-center gap-1.5 border-2 border-black bg-[#0b0d13] px-3 text-[10px] font-black uppercase text-white transition hover:bg-panel-raised disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={attachments.length >= maxAttachments || submitting}
                  onClick={() => fileInputRef.current?.click()}
                  type="button"
                >
                  <ImagePlus aria-hidden="true" className="h-3.5 w-3.5" />
                  Añadir
                </button>
                <input
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="sr-only"
                  multiple
                  onChange={addAttachments}
                  ref={fileInputRef}
                  type="file"
                />
              </div>
              {attachments.length > 0 && (
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {attachments.map((attachment) => (
                    <div className="relative aspect-square overflow-hidden border-2 border-black bg-[#0b0d13]" key={attachment.id}>
                      <img
                        alt="Vista previa de captura"
                        className="h-full w-full object-cover"
                        src={attachment.previewUrl}
                      />
                      <button
                        aria-label="Eliminar captura"
                        className="absolute right-1 top-1 grid h-7 w-7 place-items-center rounded-full border-2 border-black bg-rose-300 text-ink"
                        onClick={() => removeAttachment(attachment.id)}
                        type="button"
                      >
                        <X aria-hidden="true" className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <p className="mt-1.5 text-[10px] text-muted">PNG, JPG, WEBP o GIF · máx. 5 MB por imagen.</p>
            </div>

            <button
              className="inline-flex min-h-11 items-center justify-center gap-2 border-2 border-black bg-violet-300 px-4 text-sm font-black uppercase text-ink shadow-[0_3px_0_#000] transition hover:bg-violet-200 disabled:cursor-not-allowed disabled:opacity-60"
              disabled={submitting}
              type="submit"
            >
              {submitting ? (
                <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
              ) : (
                <Send aria-hidden="true" className="h-4 w-4" />
              )}
              {submitting ? 'Enviando...' : 'Enviar reporte'}
            </button>
          </form>
      </section>

      <button
        aria-controls="report-widget-panel"
        aria-expanded={open}
        aria-label={open ? 'Cerrar reporte de bug o sugerencia' : 'Abrir reporte de bug o sugerencia'}
        className="pointer-events-auto ml-auto grid h-12 w-12 place-items-center self-end border-2 border-black bg-violet-300 text-ink shadow-[0_4px_0_#000] transition hover:-translate-y-0.5 hover:bg-violet-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-200"
        onClick={() => setOpen((current) => !current)}
        title={open ? 'Cerrar reporte' : 'Reportar bug o sugerencia'}
        type="button"
      >
        {open ? <X aria-hidden="true" className="h-5 w-5" /> : <Bug aria-hidden="true" className="h-5 w-5" />}
      </button>
    </div>
  )
}
