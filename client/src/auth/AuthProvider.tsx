import {
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react'
import type { Session, SupabaseClient } from '@supabase/supabase-js'
import { Capacitor } from '@capacitor/core'
import { AuthContext, type AuthContextValue } from './AuthContext'
import { useToast } from '../components/toast/useToast'

export function AuthProvider({ children }: PropsWithChildren) {
  const [session, setSession] = useState<Session | null>(null)
  const [client, setClient] = useState<SupabaseClient | null>(null)
  const clientConfigured = Boolean(
    import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY,
  )
  const [loading, setLoading] = useState(clientConfigured)
  const showToast = useToast()

  useEffect(() => {
    if (!clientConfigured) return

    let active = true
    let unsubscribe = () => {}
    let removeNativeListener = () => {}
    void import('../lib/supabase')
      .then(({ supabase }) => {
        if (!active || !supabase) return
        setClient(supabase)
        const {
          data: { subscription },
        } = supabase.auth.onAuthStateChange((_event, nextSession) => {
          if (active) setSession(nextSession)
        })
        unsubscribe = () => subscription.unsubscribe()
        if (Capacitor.isNativePlatform()) {
          void import('@capacitor/app')
            .then(({ App }) =>
              App.addListener('appUrlOpen', async ({ url }) => {
                try {
                  const callback = new URL(url)
                  if (
                    callback.protocol !== 'com.wotakoitcg.app:' ||
                    callback.host !== 'auth' ||
                    callback.pathname !== '/callback'
                  ) {
                    return
                  }

                  const code = callback.searchParams.get('code')
                  if (!code) throw new Error('OAuth callback did not include a code.')
                  const { error } = await supabase.auth.exchangeCodeForSession(code)
                  if (error) throw error
                  const { Browser } = await import('@capacitor/browser')
                  await Browser.close()
                } catch (error) {
                  console.error('Unable to complete the native OAuth callback.', error)
                  showToast('No se pudo completar el inicio de sesión con Discord.')
                }
              }),
            )
            .then((listener) => {
              if (active) removeNativeListener = () => void listener.remove()
              else void listener.remove()
            })
            .catch((error: unknown) => {
              console.error('Unable to register the native OAuth callback.', error)
              showToast('No se pudo preparar el acceso seguro en Android.')
            })
        }
        return supabase.auth.getSession().then(({ data, error }) => {
          if (error) throw error
          if (active) setSession(data.session)
        })
      })
      .catch((error: unknown) => {
        console.error('Unable to restore the Supabase session.', error)
        showToast('No se pudo restaurar la sesión.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
      unsubscribe()
      removeNativeListener()
    }
  }, [clientConfigured, showToast])

  const value = useMemo<AuthContextValue>(
    () => ({
      user: session?.user ?? null,
      session,
      loading,
      clientConfigured: clientConfigured && client !== null,
      signInWithDiscord: async () => {
        if (!client) {
          throw new Error('Supabase authentication is not configured.')
        }

        const isNative = Capacitor.isNativePlatform()
        const { data, error } = await client.auth.signInWithOAuth({
          provider: 'discord',
          options: {
            redirectTo: isNative
              ? 'com.wotakoitcg.app://auth/callback'
              : new URL(import.meta.env.BASE_URL, window.location.origin).toString(),
            skipBrowserRedirect: isNative,
          },
        })
        if (error) throw error
        if (isNative && data.url) {
          const { Browser } = await import('@capacitor/browser')
          await Browser.open({ url: data.url })
        }
      },
      signOut: async () => {
        if (!client) throw new Error('Supabase authentication is not configured.')
        const { error } = await client.auth.signOut()
        if (error) throw error
      },
    }),
    [client, clientConfigured, loading, session],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
