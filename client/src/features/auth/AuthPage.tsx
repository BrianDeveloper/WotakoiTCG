import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, Disc3, ShieldCheck, Sparkles } from 'lucide-react'
import { useAuth } from '../../auth/useAuth'
import { useToast } from '../../components/toast/useToast'

export function AuthPage() {
  const { clientConfigured, signInWithDiscord } = useAuth()
  const showToast = useToast()
  const [isSigningIn, setIsSigningIn] = useState(false)

  const handleSignIn = async () => {
    setIsSigningIn(true)
    try {
      await signInWithDiscord()
    } catch (error) {
      console.error('Discord sign-in failed.', error)
      showToast('No se pudo iniciar sesión con Discord.')
      setIsSigningIn(false)
    }
  }

  return (
    <main className="relative grid min-h-screen overflow-hidden bg-ink px-5 py-10 text-white lg:grid-cols-[1.1fr_0.9fr] lg:px-16">
      <div className="pointer-events-none absolute -left-36 top-24 h-96 w-96 rounded-full bg-violet-500/10 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-48 right-0 h-[34rem] w-[34rem] rounded-full bg-cyan-400/5 blur-3xl" />

      <section className="relative z-10 flex flex-col justify-between">
        <Link aria-label="Wotakoi TCG inicio" className="inline-flex w-fit items-center gap-3" to="/">
          <span className="grid h-11 w-11 place-items-center border-2 border-black bg-violet-300 text-ink shadow-[0_4px_0_#000]">
            <Sparkles aria-hidden="true" className="h-5 w-5" />
          </span>
          <span>
            <span className="block font-display text-xl font-black uppercase tracking-wide">
              Wotakoi
            </span>
            <span className="block text-[10px] font-bold uppercase tracking-[0.24em] text-muted">
              Trading card club
            </span>
          </span>
        </Link>

        <div className="my-16 max-w-2xl lg:my-0 lg:py-24">
          <p className="mb-5 inline-flex items-center gap-2 border-2 border-black bg-panel px-3 py-2 text-[10px] font-black uppercase tracking-[0.2em] text-violet-200 shadow-[0_3px_0_#000]">
            <Disc3 aria-hidden="true" className="h-4 w-4" /> Tu club de cartas
          </p>
          <h1 className="font-display text-5xl font-black uppercase leading-[0.92] tracking-tight sm:text-6xl lg:text-8xl">
            Encuentra
            <br />
            <span className="text-violet-300">tu próxima</span>
            <br />
            favorita.
          </h1>
          <p className="mt-7 max-w-lg text-sm leading-7 text-muted sm:text-base">
            Colecciona personajes, completa retos y comparte tu pasión por tus
            series favoritas en un solo lugar.
          </p>
          <div className="mt-10 flex flex-wrap gap-3 text-xs font-bold text-muted">
            <span className="inline-flex items-center gap-2 border-2 border-black bg-panel px-3 py-2">
              <ShieldCheck aria-hidden="true" className="h-4 w-4 text-emerald-300" />
              Inicio de sesión seguro
            </span>
            <span className="border-2 border-black bg-panel px-3 py-2">Colección a tu ritmo</span>
          </div>
        </div>

        <p className="hidden text-[10px] font-bold uppercase tracking-[0.2em] text-muted lg:block">
          Hecho para coleccionistas · Web y Android
        </p>
      </section>

      <section className="relative z-10 flex items-center justify-center">
        <div className="w-full max-w-md border-2 border-black bg-panel p-6 shadow-[0_8px_0_#000] sm:p-9">
          <div className="mb-8 flex items-start justify-between gap-4">
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.22em] text-violet-200">
                Acceso de coleccionista
              </p>
              <h2 className="mt-3 font-display text-3xl font-black uppercase text-white">
                Bienvenido
                <br />
                al club.
              </h2>
            </div>
            <span className="grid h-12 w-12 place-items-center border-2 border-black bg-[#202538] text-violet-200">
              <Sparkles aria-hidden="true" className="h-5 w-5" />
            </span>
          </div>

          <p className="mb-7 text-sm leading-6 text-muted">
            Conecta tu cuenta de Discord para entrar a tu colección.
          </p>

          <button
            className="flex min-h-14 w-full items-center justify-center gap-3 border-2 border-black bg-violet-300 px-4 font-black text-ink shadow-[0_4px_0_#000] transition hover:-translate-y-0.5 hover:bg-violet-200 hover:shadow-[0_6px_0_#000] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0"
            disabled={!clientConfigured || isSigningIn}
            onClick={() => void handleSignIn()}
            type="button"
          >
            <span className="grid h-7 w-7 place-items-center rounded-full bg-[#5865f2] text-white">
              <span className="font-black">D</span>
            </span>
            {isSigningIn ? 'Conectando...' : 'Continuar con Discord'}
            {!isSigningIn && <ArrowUpRight aria-hidden="true" className="ml-auto h-4 w-4" />}
          </button>

          {!clientConfigured && (
            <p className="mt-4 border-l-2 border-amber-300 pl-3 text-xs leading-5 text-amber-100">
              Faltan `VITE_SUPABASE_URL` o `VITE_SUPABASE_ANON_KEY` en la configuración
              de entorno del cliente.
            </p>
          )}

          <p className="mt-6 text-center text-[11px] leading-5 text-muted">
            Al continuar, se creará tu perfil de coleccionista si es tu primer acceso.
          </p>
        </div>
      </section>
    </main>
  )
}
