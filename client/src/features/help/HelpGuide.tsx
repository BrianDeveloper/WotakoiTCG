import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Bug,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Coins,
  Gamepad2,
  Gift,
  Heart,
  History,
  House,
  Image as ImageIcon,
  Layers3,
  List,
  Palette,
  Settings2,
  ShieldCheck,
  Sparkles,
  Star,
  Store,
  Swords,
  Ticket,
  UserRound,
  Users,
  X,
} from 'lucide-react'
import {
  guidePages,
  type GuideIconKey,
  type GuidePageId,
  type GuideTone,
} from './guideContent'

type HelpGuideProps = {
  open: boolean
  initialPageId: GuidePageId
  isAdmin: boolean
  onClose: () => void
}

const guideIcons: Record<GuideIconKey, typeof House> = {
  home: House,
  sparkles: Sparkles,
  layers: Layers3,
  store: Store,
  gamepad: Gamepad2,
  users: Users,
  calendar: CalendarDays,
  user: UserRound,
  settings: Settings2,
  shield: ShieldCheck,
  ticket: Ticket,
  history: History,
  star: Star,
  bug: Bug,
  gift: Gift,
  clock: Clock3,
  coins: Coins,
  heart: Heart,
  image: ImageIcon,
  palette: Palette,
  swords: Swords,
}

const toneClasses: Record<GuideTone, string> = {
  violet: 'bg-violet-300 text-ink',
  cyan: 'bg-cyan-300 text-ink',
  amber: 'bg-amber-200 text-ink',
  rose: 'bg-rose-300 text-ink',
  emerald: 'bg-emerald-300 text-ink',
  sky: 'bg-sky-300 text-ink',
}

export function HelpGuide({ open, initialPageId, isAdmin, onClose }: HelpGuideProps) {
  const [pageId, setPageId] = useState<GuidePageId>(initialPageId)
  const titleId = useId()
  const panelRef = useRef<HTMLElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const visiblePages = isAdmin ? guidePages : guidePages.filter((page) => page.id !== 'admin')
  const effectivePageId = pageId === 'admin' && !isAdmin ? 'index' : pageId
  const activePage = effectivePageId === 'index'
    ? null
    : visiblePages.find((page) => page.id === effectivePageId) ?? null
  const activePageIndex = activePage ? visiblePages.indexOf(activePage) : -1
  const totalSteps = visiblePages.length + 1
  const currentStep = activePage ? activePageIndex + 2 : 1
  const isIndex = effectivePageId === 'index'
  const canGoPrevious = activePage !== null
  const canGoNext = !activePage || activePageIndex < visiblePages.length - 1

  useEffect(() => {
    if (!open) return

    const previouslyFocused = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeButtonRef.current?.focus()

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
        return
      }

      if (event.key !== 'Tab') return

      const panel = panelRef.current
      if (!panel) return

      const focusable = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      )

      if (focusable.length === 0) {
        event.preventDefault()
        return
      }

      const first = focusable[0]
      const last = focusable[focusable.length - 1]

      if (!panel.contains(document.activeElement)) {
        event.preventDefault()
        first.focus()
        return
      }

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
        return
      }

      if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    window.addEventListener('keydown', handleKeyDown)

    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = previousOverflow
      previouslyFocused?.focus()
    }
  }, [open, onClose])

  const goToPreviousPage = () => {
    if (!activePage) return

    if (activePageIndex === 0) {
      setPageId('index')
      return
    }

    setPageId(visiblePages[activePageIndex - 1]?.id ?? 'index')
  }

  const goToNextPage = () => {
    if (!activePage) {
      setPageId(visiblePages[0]?.id ?? 'index')
      return
    }

    setPageId(visiblePages[activePageIndex + 1]?.id ?? activePage.id)
  }

  const headingTitle = activePage?.title ?? 'Índice de ayuda'
  const headingSummary = activePage?.summary ?? 'Elige un tema para ver explicaciones breves y consejos.'
  const portalTarget = document.querySelector<HTMLElement>('.app-shell') ?? document.body

  return createPortal(
    <div className="pointer-events-none fixed inset-0 z-[85] flex items-center justify-center p-3 sm:p-6">
      <div
        aria-hidden="true"
        className={`absolute inset-0 bg-black/80 backdrop-blur-sm transition-opacity duration-200 ${
          open ? 'pointer-events-auto opacity-100' : 'opacity-0'
        }`}
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) onClose()
        }}
      />
      <section
        aria-hidden={!open}
        aria-labelledby={titleId}
        aria-modal="true"
        className={`relative flex max-h-[min(85vh,52rem)] w-full max-w-3xl flex-col overflow-hidden border-2 border-black bg-panel shadow-[0_8px_0_#000] transition duration-200 ease-out ${
          open
            ? 'pointer-events-auto translate-y-0 scale-100 opacity-100'
            : 'pointer-events-none translate-y-3 scale-[0.98] opacity-0'
        }`}
        id="help-guide-panel"
        inert={!open}
        ref={panelRef}
        role="dialog"
      >
        <header className="flex items-start justify-between gap-3 border-b-2 border-black bg-[#10131d] px-4 py-4 sm:px-6">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-1.5 text-[9px] font-black uppercase tracking-[0.22em] text-violet-200">
              <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
              Guía rápida
            </p>
            <h2 className="mt-1 font-display text-2xl font-black uppercase leading-none text-white" id={titleId}>
              {headingTitle}
            </h2>
            <p className="mt-2 max-w-2xl text-xs leading-5 text-muted">{headingSummary}</p>
          </div>
          <button
            aria-label="Cerrar guía de ayuda"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border-2 border-black bg-panel text-muted shadow-[0_3px_0_#000] transition hover:bg-rose-300 hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-200"
            onClick={onClose}
            ref={closeButtonRef}
            title="Cerrar guía"
            type="button"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        </header>

        <div aria-live="polite" className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
          {activePage ? (
            <div className="space-y-3">
              {activePage.sections.map((section) => {
                const SectionIcon = guideIcons[section.icon ?? activePage.icon]
                const sectionTone = section.tone ?? activePage.tone

                return (
                  <article
                    className="rounded-2xl border-2 border-black bg-[#0f121b] p-4"
                    key={`${activePage.id}-${section.title}`}
                  >
                    <div className="flex gap-3">
                      <span
                        aria-hidden="true"
                        className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl border-2 border-black shadow-[0_2px_0_#000] ${toneClasses[sectionTone]}`}
                      >
                        <SectionIcon className="h-5 w-5" />
                      </span>
                      <div className="min-w-0">
                        <h3 className="font-display text-base font-black uppercase leading-tight text-white">
                          {section.title}
                        </h3>
                        <p className="mt-1 text-xs leading-5 text-muted">{section.body}</p>
                        {section.bullets && (
                          <ul className="mt-2 space-y-1 text-xs leading-5 text-white/70">
                            {section.bullets.map((bullet) => (
                              <li className="flex gap-2" key={bullet}>
                                <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-violet-300" />
                                <span>{bullet}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                  </article>
                )
              })}
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {visiblePages.map((page) => {
                const PageIcon = guideIcons[page.icon]

                return (
                  <button
                    className="group flex min-h-24 items-start gap-3 rounded-2xl border-2 border-black bg-[#0f121b] p-3 text-left transition hover:-translate-y-0.5 hover:bg-panel-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-200"
                    key={page.id}
                    onClick={() => setPageId(page.id)}
                    type="button"
                  >
                    <span
                      aria-hidden="true"
                      className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl border-2 border-black shadow-[0_2px_0_#000] ${toneClasses[page.tone]}`}
                    >
                      <PageIcon className="h-5 w-5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[9px] font-black uppercase tracking-[0.18em] text-muted">
                        {page.eyebrow}
                      </span>
                      <span className="mt-1 block font-display text-base font-black uppercase leading-tight text-white">
                        {page.title}
                      </span>
                      <span className="mt-1 block text-xs leading-5 text-muted">{page.summary}</span>
                    </span>
                    <ChevronRight
                      aria-hidden="true"
                      className="mt-2 h-4 w-4 shrink-0 text-muted transition group-hover:translate-x-0.5 group-hover:text-violet-200"
                    />
                  </button>
                )
              })}
            </div>
          )}
        </div>

        <footer className="flex flex-col gap-2 border-t-2 border-black bg-[#10131d] px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <button
            className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-xl border-2 border-black bg-panel px-3 text-[10px] font-black uppercase tracking-wide text-white shadow-[0_3px_0_#000] transition hover:bg-panel-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-200 disabled:cursor-not-allowed disabled:opacity-40"
            disabled={isIndex}
            onClick={() => setPageId('index')}
            type="button"
          >
            <List aria-hidden="true" className="h-3.5 w-3.5" />
            Índice
          </button>
          <div className="flex items-center justify-between gap-2 sm:justify-end">
            <span className="min-w-20 text-center text-[10px] font-black uppercase tracking-wider text-muted" aria-live="polite">
              Página {currentStep} / {totalSteps}
            </span>
            <button
              className="inline-flex min-h-9 items-center justify-center gap-1 rounded-xl border-2 border-black bg-panel px-3 text-[10px] font-black uppercase tracking-wide text-white shadow-[0_3px_0_#000] transition hover:bg-panel-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-200 disabled:cursor-not-allowed disabled:opacity-40"
              disabled={!canGoPrevious}
              onClick={goToPreviousPage}
              type="button"
            >
              <ChevronLeft aria-hidden="true" className="h-3.5 w-3.5" />
              Anterior
            </button>
            <button
              className="inline-flex min-h-9 items-center justify-center gap-1 rounded-xl border-2 border-black bg-violet-300 px-3 text-[10px] font-black uppercase tracking-wide text-ink shadow-[0_3px_0_#000] transition hover:bg-violet-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-200 disabled:cursor-not-allowed disabled:opacity-40"
              disabled={!canGoNext}
              onClick={goToNextPage}
              type="button"
            >
              Siguiente
              <ChevronRight aria-hidden="true" className="h-3.5 w-3.5" />
            </button>
          </div>
        </footer>
      </section>
    </div>,
    portalTarget,
  )
}
