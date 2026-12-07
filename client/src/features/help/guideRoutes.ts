import type { GuidePageId } from './guideContent'

const routePageMap: Readonly<Record<string, GuidePageId>> = {
  '/': 'home',
  '/collection': 'collection',
  '/games': 'minigames',
  '/market': 'market',
  '/social': 'social',
  '/advent-calendar': 'advent',
  '/profile': 'profile',
  '/preferences': 'profile',
  '/admin': 'admin',
}

export function resolveGuidePage(pathname: string): GuidePageId {
  const normalizedPathname = pathname.replace(/\/+$/, '') || '/'
  return routePageMap[normalizedPathname] ?? 'index'
}
