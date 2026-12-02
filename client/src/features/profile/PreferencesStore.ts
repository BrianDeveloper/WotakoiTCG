import { createContext } from 'react'

export type AccentColor = 'violet' | 'cyan' | 'rose'
export type BackgroundPattern = 'grid' | 'dots' | 'none'

export type AppearancePreferences = {
  accent: AccentColor
  pattern: BackgroundPattern
}

export type PreferencesContextValue = AppearancePreferences & {
  updatePreferences: (next: Partial<AppearancePreferences>) => void
}

export const defaultPreferences: AppearancePreferences = {
  accent: 'violet',
  pattern: 'grid',
}

export const PreferencesContext = createContext<PreferencesContextValue | null>(null)
