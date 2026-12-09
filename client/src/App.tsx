import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './auth/AuthProvider'
import { useAuth } from './auth/useAuth'
import { AppShell } from './components/layout/AppShell'
import { AuthPage } from './features/auth/AuthPage'
import { HomePage } from './features/home/HomePage'
import { ToastProvider } from './components/toast/ToastProvider'
import { AdminPage } from './features/admin/AdminPage'
import { HomeProvider } from './features/home/HomeContext'
import { CollectionPage } from './features/collection/CollectionPage'
import { MarketPage } from './features/market/MarketPage'
import { MinigamesPage } from './features/minigames/MinigamesPage'
import { NotificationsProvider } from './features/notifications/NotificationsProvider'
import { PreferencesProvider } from './features/profile/PreferencesProvider'
import { ProfilePage } from './features/profile/ProfilePage'
import { PreferencesPage } from './features/profile/PreferencesPage'
import { AdventCalendarPage } from './features/advent/AdventCalendarPage'
import { SocialPage } from './features/social/SocialPage'

function AppRoutes() {
  const { session, loading } = useAuth()

  if (loading) {
    return (
      <main className="grid min-h-screen place-items-center bg-ink px-6 text-center">
        <p className="font-display text-sm font-bold uppercase tracking-[0.24em] text-muted">
          Preparando tu colección...
        </p>
      </main>
    )
  }

  return (
    <Routes>
      <Route
        path="/login"
        element={session ? <Navigate to="/" replace /> : <AuthPage />}
      />
      <Route
        path="/"
        element={
          session ? (
            <AppShell>
              <HomePage />
            </AppShell>
          ) : (
            <AuthPage />
          )
        }
      />
      <Route
        path="/collection"
        element={
          session ? (
            <AppShell>
              <CollectionPage />
            </AppShell>
          ) : (
            <Navigate to="/login" replace />
          )
        }
      />
      <Route
        path="/games"
        element={
          session ? (
            <AppShell>
              <MinigamesPage />
            </AppShell>
          ) : (
            <Navigate to="/login" replace />
          )
        }
      />
      <Route
        path="/social"
        element={
          session ? (
            <AppShell>
              <SocialPage />
            </AppShell>
          ) : (
            <Navigate to="/login" replace />
          )
        }
      />
      <Route
        path="/advent-calendar"
        element={
          session ? (
            <AppShell>
              <AdventCalendarPage />
            </AppShell>
          ) : (
            <Navigate to="/login" replace />
          )
        }
      />
      <Route
        path="/market"
        element={
          session ? (
            <AppShell>
              <MarketPage />
            </AppShell>
          ) : (
            <Navigate to="/login" replace />
          )
        }
      />
      <Route
        path="/profile"
        element={
          session ? (
            <AppShell>
              <ProfilePage />
            </AppShell>
          ) : (
            <Navigate to="/login" replace />
          )
        }
      />
      <Route
        path="/preferences"
        element={
          session ? (
            <AppShell>
              <PreferencesPage />
            </AppShell>
          ) : (
            <Navigate to="/login" replace />
          )
        }
      />
      <Route
        path="/admin"
        element={
          session ? (
            <AppShell>
              <AdminPage />
            </AppShell>
          ) : (
            <Navigate to="/login" replace />
          )
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <ToastProvider>
        <AuthProvider>
          <PreferencesProvider>
            <HomeProvider>
              <NotificationsProvider>
                <AppRoutes />
              </NotificationsProvider>
            </HomeProvider>
          </PreferencesProvider>
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  )
}

export default App
