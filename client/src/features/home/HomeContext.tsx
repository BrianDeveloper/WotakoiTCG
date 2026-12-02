import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react'
import { useAuth } from '../../auth/useAuth'
import { useToast } from '../../components/toast/useToast'
import { apiRequest } from '../../lib/api'
import { HomeContext, type HomeContextValue, type HomeData } from './HomeStore'

type HomeSnapshot = { token: string; data: HomeData }

export function HomeProvider({ children }: PropsWithChildren) {
  const { session } = useAuth()
  const showToast = useToast()
  const token = session?.access_token ?? ''
  const [snapshot, setSnapshot] = useState<HomeSnapshot | null>(null)
  const [completedToken, setCompletedToken] = useState('')

  const refresh = useCallback(async () => {
    if (!token) return
    try {
      const data = await apiRequest<HomeData>('/api/home', token)
      setSnapshot({ token, data })
    } catch (error) {
      console.error('Unable to load home data.', error)
      showToast(error instanceof Error ? error.message : 'No se pudo cargar el inicio.')
    } finally {
      setCompletedToken(token)
    }
  }, [showToast, token])

  useEffect(() => {
    if (!token) return
    let active = true
    void Promise.resolve().then(() => {
      if (active) return refresh()
    })
    return () => {
      active = false
    }
  }, [refresh, token])

  const data = snapshot?.token === token ? snapshot.data : null
  const value = useMemo<HomeContextValue>(
    () => ({ data, loading: Boolean(token) && completedToken !== token, refresh }),
    [completedToken, data, refresh, token],
  )

  return <HomeContext.Provider value={value}>{children}</HomeContext.Provider>
}
