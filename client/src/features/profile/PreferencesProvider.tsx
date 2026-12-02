import { useCallback, useEffect, useMemo, useState, type PropsWithChildren } from 'react'
import {
  defaultPreferences,
  PreferencesContext,
  type AccentColor,
  type AppearancePreferences,
  type BackgroundPattern,
} from './PreferencesStore'

const storageKey = 'wotakoi:appearance'

function isAccent(value: unknown): value is AccentColor {
  return value === 'violet' || value === 'cyan' || value === 'rose'
}

function isPattern(value: unknown): value is BackgroundPattern {
  return value === 'grid' || value === 'dots' || value === 'none'
}

function readPreferences(): AppearancePreferences {
  try {
    const saved = window.localStorage.getItem(storageKey)
    if (!saved) return defaultPreferences
    const parsed: unknown = JSON.parse(saved)
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'accent' in parsed &&
      'pattern' in parsed &&
      isAccent(parsed.accent) &&
      isPattern(parsed.pattern)
    ) {
      return {
        accent: parsed.accent,
        pattern: parsed.pattern,
      }
    }
    console.warn('Ignoring invalid saved appearance preferences.')
  } catch (error) {
    console.warn('Ignoring unreadable saved appearance preferences.', error)
  }
  return defaultPreferences
}

export function PreferencesProvider({ children }: PropsWithChildren) {
  const [preferences, setPreferences] = useState<AppearancePreferences>(readPreferences)

  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(preferences))
    } catch (error) {
      console.error('Unable to persist appearance preferences.', error)
    }
  }, [preferences])

  const updatePreferences = useCallback((next: Partial<AppearancePreferences>) => {
    setPreferences((current) => ({ ...current, ...next }))
  }, [])
  const value = useMemo(
    () => ({ ...preferences, updatePreferences }),
    [preferences, updatePreferences],
  )

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>
}
