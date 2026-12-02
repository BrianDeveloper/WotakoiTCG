import { ArrowLeft, Construction } from 'lucide-react'
import { Link } from 'react-router-dom'

export function PlaceholderPage({
  title,
  eyebrow,
}: {
  title: string
  eyebrow: string
}) {
  return (
    <div className="mx-auto flex min-h-[55vh] w-full max-w-4xl flex-col justify-center">
      <Link
        className="mb-8 inline-flex w-fit items-center gap-2 text-xs font-bold text-muted transition hover:text-white"
        to="/"
      >
        <ArrowLeft aria-hidden="true" className="h-4 w-4" />
        Volver al inicio
      </Link>
      <div className="border-2 border-black bg-panel p-6 shadow-[0_6px_0_#000] sm:p-10">
        <span className="grid h-12 w-12 place-items-center border-2 border-black bg-amber-200 text-ink">
          <Construction aria-hidden="true" className="h-5 w-5" />
        </span>
        <p className="mt-8 text-[10px] font-black uppercase tracking-[0.22em] text-violet-200">
          {eyebrow}
        </p>
        <h1 className="mt-2 font-display text-4xl font-black uppercase">{title}</h1>
        <p className="mt-4 max-w-xl text-sm leading-6 text-muted">
          Esta sección se habilitará en su fase de construcción. La estructura
          base y el acceso ya están preparados.
        </p>
      </div>
    </div>
  )
}
