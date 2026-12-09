import type { PropsWithChildren } from 'react'
import { NavLink } from 'react-router-dom'
import { Coins, LogOut, Settings2, ShieldCheck, Sparkles, Ticket, UserRound } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useAuth } from '../../auth/useAuth'
import { useToast } from '../toast/useToast'
import { navigationItems } from './navigation'
import { apiRequest } from '../../lib/api'
import { useHomeData } from '../../features/home/useHomeData'
import { usePreferences } from '../../features/profile/usePreferences'
import { ReportWidget } from '../../features/reports/ReportWidget'
import { HelpButton } from '../../features/help/HelpButton'
import { NotificationBell } from '../../features/notifications/NotificationBell'

function Brand() {
  return (
    <NavLink aria-label="Wotakoi TCG - Inicio" className="flex shrink-0 items-center gap-2.5" to="/">
      <span className="grid h-9 w-9 place-items-center rounded-xl border-2 border-black bg-violet-300 text-ink shadow-[0_3px_0_#000] sm:h-10 sm:w-10">
        <Sparkles aria-hidden="true" className="h-5 w-5" />
      </span>
      <span className="hidden sm:block">
        <span className="block font-display text-base font-black uppercase leading-none tracking-wide text-white sm:text-lg">
          Wotakoi
        </span>
        <span className="mt-1 hidden text-[9px] font-bold uppercase tracking-[0.2em] text-muted xl:block">
          Trading card club
        </span>
      </span>
    </NavLink>
  )
}

function NavigationLinks({
  mobile = false,
  isAdmin,
}: {
  mobile?: boolean
  isAdmin: boolean
}) {
  const links = [
    ...navigationItems,
    ...(isAdmin ? [{ label: 'Admin', to: '/admin', icon: ShieldCheck }] : []),
    ...(mobile ? [{ label: 'Perfil', to: '/profile', icon: UserRound }] : []),
  ]

  return (
    <nav
      aria-label={mobile ? 'Navegación móvil' : 'Navegación principal'}
      className={
        mobile
          ? `grid ${isAdmin ? 'grid-cols-8' : 'grid-cols-7'}`
          : 'flex flex-col items-center gap-2'
      }
    >
      {links.map(({ label, to, icon: Icon }) => (
        <NavLink
          key={to}
          className={({ isActive }) =>
            `group relative flex items-center font-bold transition ${
              mobile
                ? 'min-w-0 flex-col gap-1 rounded-xl px-1 py-2 text-[10px]'
                : 'h-12 w-12 justify-center rounded-xl'
            } ${
              isActive
                ? 'border-2 border-black bg-violet-300 text-ink shadow-[0_3px_0_#000]'
                : 'text-muted hover:bg-panel-raised hover:text-white'
            }`
          }
          aria-label={label}
          end={to === '/'}
          title={label}
          to={to}
        >
          <Icon aria-hidden="true" className="h-5 w-5 shrink-0" />
          {mobile ? (
            <span className="max-w-full truncate">{label}</span>
          ) : (
            <span className="pointer-events-none absolute left-[calc(100%+0.75rem)] top-1/2 z-50 hidden -translate-y-1/2 whitespace-nowrap rounded-lg border-2 border-black bg-[#161b2a] px-3 py-2 text-xs font-black text-white shadow-[0_3px_0_#000] group-hover:block group-focus-visible:block">
              {label}
            </span>
          )}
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
  const metadataAvatar = user?.user_metadata?.avatar_url ?? user?.user_metadata?.picture
  const avatarUrl = typeof metadataAvatar === 'string' && metadataAvatar.startsWith('https://')
    ? metadataAvatar
    : null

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
        <aside aria-label="Navegación lateral" className="hidden h-0 w-[92px] shrink-0 lg:block">
          <div
            className="fixed top-1/2 z-[80] w-[92px] -translate-y-1/2 px-3 py-4"
            style={{ left: 'max(0px, calc((100vw - 1600px) / 2))' }}
          >
            <div className="flex flex-col items-center rounded-2xl border-2 border-black bg-[#10131d] px-2 py-3 shadow-[0_4px_0_#000]">
              <NavigationLinks isAdmin={isAdmin} />
              <div className="mt-auto flex flex-col items-center gap-2 border-t-2 border-black pt-3">
                <NavLink
                  aria-label="Perfil"
                  className={({ isActive }) =>
                    `group relative grid h-12 w-12 place-items-center rounded-full border-2 border-black shadow-[0_3px_0_#000] ${
                      isActive ? 'bg-violet-300 text-ink' : 'bg-panel text-muted hover:text-white'
                    }`
                  }
                  title="Perfil"
                  to="/profile"
                >
                  {avatarUrl ? (
                    <img
                      alt=""
                      className="h-full w-full rounded-full object-cover"
                      referrerPolicy="no-referrer"
                      src={avatarUrl}
                    />
                  ) : (
                    <span className="grid h-full w-full place-items-center text-sm font-black">
                      {displayName.slice(0, 1).toUpperCase() || <UserRound aria-hidden="true" className="h-5 w-5" />}
                    </span>
                  )}
                  <span className="pointer-events-none absolute left-[calc(100%+0.75rem)] top-1/2 z-50 hidden -translate-y-1/2 whitespace-nowrap rounded-lg border-2 border-black bg-[#161b2a] px-3 py-2 text-xs font-black text-white shadow-[0_3px_0_#000] group-hover:block group-focus-visible:block">
                    Perfil
                  </span>
                </NavLink>
                <NavLink
                  aria-label="Preferencias"
                  className={({ isActive }) =>
                    `group relative grid h-12 w-12 place-items-center rounded-xl transition ${
                      isActive ? 'bg-violet-300 text-ink shadow-[0_3px_0_#000]' : 'text-muted hover:bg-panel-raised hover:text-white'
                    }`
                  }
                  title="Preferencias"
                  to="/preferences"
                >
                  <Settings2 aria-hidden="true" className="h-5 w-5" />
                  <span className="pointer-events-none absolute left-[calc(100%+0.75rem)] top-1/2 z-50 hidden -translate-y-1/2 whitespace-nowrap rounded-lg border-2 border-black bg-[#161b2a] px-3 py-2 text-xs font-black text-white shadow-[0_3px_0_#000] group-hover:block group-focus-visible:block">
                    Preferencias
                  </span>
                </NavLink>
              </div>
            </div>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-[60] flex min-h-16 items-center justify-between gap-2 border-b-2 border-black bg-[#0e1119]/95 px-3 backdrop-blur sm:px-4 md:px-6">
            <div className="flex min-w-0 items-center gap-2 sm:gap-4">
              <Brand />
            </div>
            <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
              {homeData && (
                <div aria-label="Saldo" className="flex min-w-0 items-center gap-1.5 sm:gap-2" role="group">
                  <span className="inline-flex min-h-9 items-center gap-1.5 rounded-full border-2 border-black bg-panel px-2.5 text-[10px] font-black text-white shadow-[0_3px_0_#000] sm:px-3 sm:text-xs">
                    <Ticket aria-hidden="true" className="h-3.5 w-3.5 text-amber-200" />
                    {homeData.wallet.tickets}
                  </span>
                  <span className="inline-flex min-h-9 items-center gap-1.5 rounded-full border-2 border-black bg-panel px-2.5 text-[10px] font-black text-white shadow-[0_3px_0_#000] sm:px-3 sm:text-xs">
                    <Coins aria-hidden="true" className="h-3.5 w-3.5 text-yellow-300" />
                    {homeData.wallet.coins}
                  </span>
                  {homeData.banners.some((banner) => banner.kind === 'limited') && (
                    <span className="hidden min-h-9 items-center gap-1.5 rounded-full border-2 border-black bg-panel px-3 text-xs font-black text-white shadow-[0_3px_0_#000] md:inline-flex">
                      <Sparkles aria-hidden="true" className="h-3.5 w-3.5 text-cyan-200" />
                      {homeData.wallet.event_tokens}
                    </span>
                  )}
                </div>
              )}
              <NavLink
                aria-label={`Perfil de ${displayName}`}
                className={({ isActive }) =>
                  `hidden min-h-10 items-center gap-2 rounded-full border-2 border-black bg-panel p-1 pr-2 shadow-[0_3px_0_#000] transition hover:bg-panel-raised sm:flex ${
                    isActive ? 'ring-2 ring-violet-300' : ''
                  }`
                }
                title="Perfil"
                to="/profile"
              >
                {avatarUrl ? (
                  <img
                    alt=""
                    className="h-7 w-7 rounded-full border border-black object-cover sm:h-8 sm:w-8"
                    referrerPolicy="no-referrer"
                    src={avatarUrl}
                  />
                ) : (
                  <span className="grid h-7 w-7 place-items-center rounded-full border border-black bg-violet-300 text-[10px] font-black text-ink sm:h-8 sm:w-8">
                    {displayName.slice(0, 1).toUpperCase()}
                  </span>
                )}
                <span className="hidden max-w-28 truncate text-xs font-black text-white md:block">{displayName}</span>
              </NavLink>
              <NotificationBell />
              <HelpButton isAdmin={isAdmin} />
              <button
                aria-label="Cerrar sesión"
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full border-2 border-black bg-panel text-muted shadow-[0_3px_0_#000] transition hover:bg-rose-300 hover:text-ink"
                onClick={() => void handleSignOut()}
                title="Cerrar sesión"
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
        <NavigationLinks
          isAdmin={isAdmin}
          mobile
        />
      </div>

      <ReportWidget />
    </div>
  )
}
