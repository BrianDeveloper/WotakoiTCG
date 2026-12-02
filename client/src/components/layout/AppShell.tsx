import type { PropsWithChildren } from 'react'
import { NavLink } from 'react-router-dom'
import { LogOut, ShieldCheck, Sparkles } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useAuth } from '../../auth/useAuth'
import { useToast } from '../toast/useToast'
import { navigationItems } from './navigation'
import { apiRequest } from '../../lib/api'
import { useHomeData } from '../../features/home/useHomeData'
import { usePreferences } from '../../features/profile/usePreferences'

function Brand() {
  return (
    <div className="flex items-center gap-3">
      <div className="grid h-10 w-10 place-items-center border-2 border-black bg-violet-300 text-ink shadow-[0_3px_0_#000]">
        <Sparkles aria-hidden="true" className="h-5 w-5" />
      </div>
      <div>
        <p className="font-display text-lg font-black uppercase leading-none tracking-wide text-white">
          Wotakoi
        </p>
        <p className="mt-1 text-[10px] font-bold uppercase tracking-[0.24em] text-muted">
          Trading card club
        </p>
      </div>
    </div>
  )
}

function NavigationLinks({
  mobile = false,
  isAdmin,
}: {
  mobile?: boolean
  isAdmin: boolean
}) {
  const links = isAdmin
    ? [...navigationItems, { label: 'Admin', to: '/admin', icon: ShieldCheck }]
    : navigationItems

  return (
    <nav
      aria-label={mobile ? 'Navegación móvil' : 'Navegación principal'}
      className={
        mobile
            ? `grid ${isAdmin ? 'grid-cols-6' : 'grid-cols-5'}`
          : 'mt-12 flex flex-col gap-2'
      }
    >
      {links.map(({ label, to, icon: Icon }) => (
        <NavLink
          key={to}
          className={({ isActive }) =>
            `flex items-center ${mobile ? 'flex-col gap-1 px-1 py-2 text-[10px]' : 'gap-3 px-3 py-3 text-sm'} font-bold transition ${
              isActive
                ? 'border-2 border-black bg-violet-300 text-ink shadow-[0_3px_0_#000]'
                : 'text-muted hover:bg-panel-raised hover:text-white'
            }`
          }
          end={to === '/'}
          to={to}
        >
          <Icon aria-hidden="true" className="h-5 w-5 shrink-0" />
          <span>{label}</span>
        </NavLink>
      ))}
    </nav>
  )
}

export function AppShell({ children }: PropsWithChildren) {
  const { user, session, signOut } = useAuth()
  const { data: homeData } = useHomeData()
  const { accent, pattern } = usePreferences()
  const showToast = useToast()
  const [isAdmin, setIsAdmin] = useState(false)
  const displayName =
    user?.user_metadata?.global_name ??
    user?.user_metadata?.full_name ??
    user?.user_metadata?.name ??
    'Coleccionista'

  useEffect(() => {
    const token = session?.access_token
    if (!token) return

    let active = true
    void apiRequest<{ isAdmin: boolean }>('/api/admin/me', token)
      .then(({ isAdmin: hasAdminRole }) => {
        if (active) setIsAdmin(hasAdminRole)
      })
      .catch((error: unknown) => {
        if (!active) return
        if (error instanceof Error && error.message === 'Administrator access required.') {
          setIsAdmin(false)
          return
        }
        console.error('Unable to check admin navigation access.', error)
        showToast('No se pudo validar el acceso administrativo.')
      })

    return () => {
      active = false
    }
  }, [session?.access_token, showToast])

  const handleSignOut = async () => {
    try {
      await signOut()
    } catch (error) {
      console.error('Unable to sign out.', error)
      showToast('No se pudo cerrar la sesión. Inténtalo de nuevo.')
    }
  }

  return (
    <div className="app-shell min-h-screen overflow-x-hidden bg-ink text-white" data-accent={accent}>
      <div className="mx-auto flex min-h-screen max-w-[1600px]">
        <aside className="hidden w-64 shrink-0 border-r-2 border-black bg-[#10131d] p-5 lg:block">
          <Brand />
          <NavigationLinks isAdmin={isAdmin} />
          <div className="mt-auto pt-12">
            <div className="border-2 border-black bg-panel p-4 shadow-[0_4px_0_#000]">
              <p className="text-[10px] font-black uppercase tracking-[0.2em] text-muted">
                Temporada inicial
              </p>
              <p className="mt-2 text-sm font-bold text-white">Tu próxima carta te espera.</p>
            </div>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex min-h-16 items-center justify-between gap-3 border-b-2 border-black bg-[#0e1119]/95 px-4 backdrop-blur md:px-8">
            <div className="lg:hidden">
              <Brand />
            </div>
            <div className="hidden items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-emerald-300 lg:flex">
              <span className="h-2 w-2 rounded-full bg-emerald-300 shadow-[0_0_12px_#6ee7b7]" />
              Cuenta conectada
            </div>
            <div className="ml-auto flex min-w-0 items-center gap-3">
              {homeData && (
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 border-2 border-black bg-panel px-2 py-1.5 text-[10px] font-black text-white sm:px-3 sm:text-xs">
                    <span aria-hidden="true" className="text-amber-200">T</span>
                    {homeData.wallet.tickets}
                  </span>
                  <span className="hidden items-center gap-1.5 border-2 border-black bg-panel px-3 py-1.5 text-xs font-black text-white sm:inline-flex">
                    <span aria-hidden="true" className="text-yellow-300">¢</span>
                    {homeData.wallet.coins}
                  </span>
                  {homeData.banners.some((banner) => banner.kind === 'limited') && (
                    <span className="hidden items-center gap-1.5 border-2 border-black bg-panel px-3 py-1.5 text-xs font-black text-white md:inline-flex">
                      <span aria-hidden="true" className="text-cyan-200">E</span>
                      {homeData.wallet.event_tokens}
                    </span>
                  )}
                </div>
              )}
              <span className="hidden max-w-32 truncate text-right text-xs font-bold text-white sm:inline md:max-w-none">
                {displayName}
              </span>
              <button
                aria-label="Cerrar sesión"
                className="grid h-10 w-10 shrink-0 place-items-center border-2 border-black bg-panel text-muted shadow-[0_3px_0_#000] transition hover:bg-rose-300 hover:text-ink"
                onClick={() => void handleSignOut()}
                type="button"
              >
                <LogOut aria-hidden="true" className="h-4 w-4" />
              </button>
            </div>
          </header>

          <main
            className={`min-w-0 flex-1 px-4 pb-28 pt-6 md:px-8 md:pt-8 lg:pb-10 ${
              pattern === 'grid' ? 'panel-grid' : ''
            }`}
            style={
              pattern === 'dots'
                ? {
                    backgroundImage: 'radial-gradient(rgba(255,255,255,0.07) 1px, transparent 1px)',
                    backgroundSize: '24px 24px',
                  }
                : undefined
            }
          >
            {children}
          </main>
        </div>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-40 border-t-2 border-black bg-[#10131d]/95 px-2 pb-[max(env(safe-area-inset-bottom),0.5rem)] pt-2 backdrop-blur lg:hidden">
        <NavigationLinks isAdmin={isAdmin} mobile />
      </div>
    </div>
  )
}
