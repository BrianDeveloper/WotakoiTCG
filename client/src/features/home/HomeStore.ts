import { createContext } from 'react'
import type { TradingCardData } from '../../components/cards/TradingCard'

export type BannerPityState = {
  pityEnabled: boolean
  srCounter: number
  srThreshold: number
  srSoftPityEnabled: boolean
  srSoftStart: number
  srSoftStep: number
  ssrCounter: number
  ssrThreshold: number
  ssrSoftPityEnabled: boolean
  ssrSoftStart: number
  ssrSoftStep: number
  urCounter: number
  urThreshold: number
  urSoftPityEnabled: boolean
  urSoftStart: number
  urSoftStep: number
  softPityEnabled: boolean
  resetSsrOnUr: boolean
  resetLowerPitiesOnHigherDrop: boolean
  pityScope: 'per_banner' | 'shared'
}

export type HomeBanner = {
  id: string
  slug: string
  name: string
  kind: 'permanent' | 'limited'
  description: string
  background_url: string | null
  pool_mode: 'dynamic' | 'selected'
  cost_tickets: number
  starts_at: string | null
  ends_at: string | null
  rates: Array<{ rarity: string; rate: number }>
  featuredCards: TradingCardData[]
  poolCardCount: number
  pity?: BannerPityState
}

export type HomeQuest = {
  id: string
  quest_code: string
  title: string
  description: string
  event_type: string
  target: number
  reward_tickets: number
  reward_coins: number
  progress: number
  isClaimed: boolean
  completedAt: string | null
  claimedAt: string | null
}

export type HomeData = {
  wallet: { tickets: number; coins: number; event_tokens: number }
  drop: {
    pendingTickets: number
    secondsToNext: number
    maxPending: number
    intervalMinutes: number
    dailyClaimed: number
    dailyLimit: number
    dailyResetAt: string
  }
  dailyGift: { tickets: number; secondsRemaining: number; claimedAt: string | null }
  banners: HomeBanner[]
  quests: HomeQuest[]
  questResetAt: string
}

export type HomeContextValue = {
  data: HomeData | null
  loading: boolean
  refresh: () => Promise<void>
}

export const HomeContext = createContext<HomeContextValue | null>(null)
