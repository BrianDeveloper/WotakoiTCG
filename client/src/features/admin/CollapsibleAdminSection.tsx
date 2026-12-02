import type { ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'

export function CollapsibleAdminSection({
  id,
  eyebrow,
  title,
  subtitle,
  badge,
  icon,
  open,
  onToggle,
  accentClass = 'text-violet-200',
  children,
}: {
  id?: string
  eyebrow?: string
  title: string
  subtitle?: string
  badge?: string
  icon?: ReactNode
  open: boolean
  onToggle: () => void
  accentClass?: string
  children: ReactNode
}) {
  return (
    <section
      className="min-w-0 scroll-mt-24 border-2 border-black bg-panel shadow-[0_5px_0_#000]"
      id={id}
    >
      <button
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 p-4 text-left transition hover:bg-[#181d2c] sm:p-5"
        onClick={onToggle}
        type="button"
      >
        <div className="flex min-w-0 items-center gap-3">
          {icon && (
            <span className={`grid h-10 w-10 shrink-0 place-items-center border-2 border-black bg-[#202538] ${accentClass}`}>
              {icon}
            </span>
          )}
          <div className="min-w-0">
            {eyebrow && (
              <p className={`text-[9px] font-black uppercase tracking-[0.22em] ${accentClass}`}>
                {eyebrow}
              </p>
            )}
            <h2 className="truncate font-display text-xl font-black uppercase text-white sm:text-2xl">
              {title}
            </h2>
            {subtitle && (
              <p className="mt-0.5 truncate text-xs text-muted">{subtitle}</p>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {badge && (
            <span className="rounded-full border-2 border-black bg-[#0b0d13] px-2.5 py-1 text-[10px] font-black uppercase text-violet-100">
              {badge}
            </span>
          )}
          <span className="grid h-9 w-9 place-items-center border-2 border-black bg-[#0b0d13] text-white">
            <ChevronDown
              aria-hidden="true"
              className={`h-4 w-4 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
            />
          </span>
        </div>
      </button>
      {open && (
        <div className="border-t-2 border-black p-4 sm:p-6">
          {children}
        </div>
      )}
    </section>
  )
}
