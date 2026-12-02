import { useContext } from 'react'
import { PreferencesContext } from './PreferencesStore'

export function usePreferences() {
  const context = useContext(PreferencesContext)
  if (!context) throw new Error('usePreferences must be used within PreferencesProvider.')
  return context
}
