import { useState } from 'react'
import { useLocation } from 'react-router-dom'
import { HelpGuide } from './HelpGuide'
import { resolveGuidePage } from './guideRoutes'

export function HelpButton({ isAdmin }: { isAdmin: boolean }) {
  const location = useLocation()
  const [open, setOpen] = useState(false)
  const [session, setSession] = useState(0)
  const resolvedPageId = resolveGuidePage(location.pathname)
  const contextPageId = !isAdmin && resolvedPageId === 'admin' ? 'index' : resolvedPageId

  const handleOpen = () => {
    setSession((current) => current + 1)
    setOpen(true)
  }

  return (
    <>
      <button
        aria-controls="help-guide-panel"
        aria-expanded={open}
        aria-label="Abrir guía de ayuda"
        className="grid h-9 w-9 shrink-0 place-items-center rounded-full border-2 border-black bg-panel text-muted shadow-[0_3px_0_#000] transition hover:bg-violet-300 hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-200"
        onClick={handleOpen}
        title="Abrir guía de ayuda"
        type="button"
      >
        <span aria-hidden="true" className="font-display text-lg font-black leading-none">?</span>
      </button>
      <HelpGuide
        initialPageId={contextPageId}
        isAdmin={isAdmin}
        key={`${contextPageId}-${isAdmin ? 'admin' : 'user'}-${session}`}
        onClose={() => setOpen(false)}
        open={open}
      />
    </>
  )
}
