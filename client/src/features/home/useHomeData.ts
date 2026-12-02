import { useContext } from 'react'
import { HomeContext } from './HomeStore'

export function useHomeData() {
  const context = useContext(HomeContext)
  if (!context) throw new Error('useHomeData must be used within HomeProvider.')
  return context
}
