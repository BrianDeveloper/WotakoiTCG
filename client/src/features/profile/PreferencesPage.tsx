import { Check, Grid2X2, Palette, Sparkles } from 'lucide-react'
import { usePreferences } from './usePreferences'
import type { AccentColor, BackgroundPattern } from './PreferencesStore'

const accents: Array<{ value: AccentColor; label: string; swatch: string }> = [
  { value: 'violet', label: 'Violeta', swatch: 'bg-violet-300' },
  { value: 'cyan', label: 'Cian', swatch: 'bg-cyan-300' },
  { value: 'rose', label: 'Rosa', swatch: 'bg-rose-300' },
]

const patterns: Array<{ value: BackgroundPattern; label: string; description: string }> = [
  { value: 'grid', label: 'Cuadrícula', description: 'Líneas sutiles en el fondo general.' },
  { value: 'dots', label: 'Puntos', description: 'Textura de puntos discretos.' },
  { value: 'none', label: 'Sin patrón', description: 'Fondo liso, sin textura.' },
]

export function PreferencesPage() {
  const { accent, pattern, updatePreferences } = usePreferences()
  const previewStyle = pattern === 'dots'
    ? {
        backgroundImage: 'radial-gradient(rgba(255,255,255,0.12) 1px, transparent 1px)',
        backgroundSize: '18px 18px',
      }
    : undefined

  return (
    <div className="mx-auto w-full max-w-6xl">
      <header className="mb-6">
        <p className="mb-2 inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.22em] text-violet-200">
          <Palette aria-hidden="true" className="h-4 w-4" />
          Personalización
        </p>
        <h1 className="font-display text-4xl font-black uppercase sm:text-5xl">Preferencias</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
          Ajusta el acento y el patrón del fondo de la aplicación. Estos cambios no modifican el color ni los marcos de rareza de las cartas.
        </p>
      </header>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(280px,0.8fr)]">
        <div className="grid gap-5">
          <section className="overflow-hidden rounded-2xl border-2 border-black bg-panel shadow-[0_4px_0_#000]">
            <div className="border-b-2 border-black px-4 py-3 sm:px-5">
              <h2 className="font-display text-lg font-black uppercase">Color de acento</h2>
              <p className="mt-1 text-xs text-muted">Usado en controles y estados activos de la interfaz.</p>
            </div>
            <div className="grid gap-3 p-4 sm:grid-cols-3 sm:p-5">
              {accents.map((option) => (
                <button
                  aria-pressed={accent === option.value}
                  className={`flex min-h-14 items-center gap-3 rounded-xl border-2 border-black px-3 text-left text-xs font-black shadow-[0_3px_0_#000] transition ${
                    accent === option.value ? 'bg-[#202538] text-white' : 'bg-[#0b0d13] text-muted hover:text-white'
                  }`}
                  key={option.value}
                  onClick={() => updatePreferences({ accent: option.value })}
                  type="button"
                >
                  <span className={`h-7 w-7 rounded-lg border-2 border-black ${option.swatch}`} />
                  <span className="flex-1">{option.label}</span>
                  {accent === option.value && <Check aria-hidden="true" className="h-4 w-4 text-violet-200" />}
                </button>
              ))}
            </div>
          </section>

          <section className="overflow-hidden rounded-2xl border-2 border-black bg-panel shadow-[0_4px_0_#000]">
            <div className="border-b-2 border-black px-4 py-3 sm:px-5">
              <h2 className="font-display text-lg font-black uppercase">Patrón del fondo</h2>
              <p className="mt-1 text-xs text-muted">La textura se aplica al fondo general, nunca a las cartas.</p>
            </div>
            <div className="grid gap-3 p-4 sm:grid-cols-3 sm:p-5">
              {patterns.map((option) => (
                <button
                  aria-pressed={pattern === option.value}
                  className={`min-h-28 rounded-xl border-2 border-black p-3 text-left shadow-[0_3px_0_#000] transition ${
                    pattern === option.value ? 'bg-[#202538] text-white' : 'bg-[#0b0d13] text-muted hover:text-white'
                  }`}
                  key={option.value}
                  onClick={() => updatePreferences({ pattern: option.value })}
                  type="button"
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black">{option.label}</span>
                    {pattern === option.value && <Check aria-hidden="true" className="h-4 w-4 text-violet-200" />}
                  </span>
                  <span className="mt-2 block text-[10px] leading-4">{option.description}</span>
                  <span
                    aria-hidden="true"
                    className={`mt-3 block h-8 rounded-lg border border-black ${
                      option.value === 'grid' ? 'panel-grid' : 'bg-[#121622]'
                    }`}
                    style={option.value === 'dots'
                      ? { backgroundImage: 'radial-gradient(rgba(255,255,255,0.15) 1px, transparent 1px)', backgroundSize: '12px 12px' }
                      : undefined}
                  />
                </button>
              ))}
            </div>
          </section>
        </div>

        <aside className="rounded-2xl border-2 border-black bg-panel p-4 shadow-[0_4px_0_#000] sm:p-5">
          <div className="flex items-center gap-2">
            <Sparkles aria-hidden="true" className="h-4 w-4 text-violet-200" />
            <h2 className="font-display text-lg font-black uppercase">Vista previa</h2>
          </div>
          <div
            className={`mt-4 grid min-h-52 content-between rounded-xl border-2 border-black bg-[#0b0d13] p-4 ${
              pattern === 'grid' ? 'panel-grid' : ''
            }`}
            style={previewStyle}
          >
            <div className="flex items-center gap-2">
              <span className={`grid h-9 w-9 place-items-center rounded-lg border-2 border-black text-ink ${
                accent === 'cyan' ? 'bg-cyan-300' : accent === 'rose' ? 'bg-rose-300' : 'bg-violet-300'
              }`}>
                <Palette aria-hidden="true" className="h-4 w-4" />
              </span>
              <span className="text-xs font-black uppercase">Wotakoi TCG</span>
            </div>
            <div className="flex items-center justify-between gap-3 rounded-xl border-2 border-black bg-panel p-3">
              <span className="inline-flex items-center gap-2 text-xs font-bold text-white">
                <Grid2X2 aria-hidden="true" className="h-4 w-4 text-violet-200" />
                Interfaz oscura
              </span>
              <span className={`rounded-lg border-2 border-black px-3 py-1.5 text-[10px] font-black text-ink ${
                accent === 'cyan' ? 'bg-cyan-300' : accent === 'rose' ? 'bg-rose-300' : 'bg-violet-300'
              }`}>
                Activo
              </span>
            </div>
          </div>
          <p className="mt-3 text-[10px] leading-5 text-muted">
            Preferencias guardadas automáticamente en este dispositivo.
          </p>
        </aside>
      </div>
    </div>
  )
}
