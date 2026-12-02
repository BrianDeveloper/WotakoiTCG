import { createContext } from 'react'
import type { TradingCardData } from '../../components/cards/TradingCard'

export type HomeBanner = {
  id: string
  slug: string
  name: string
  kind: 'permanent' | 'limited'
  description: string
  background_url: string | null
  pool_mode: 'dynamic' | 'selected'
  cost_tickets: number
  daily_pull_limit: number
  starts_at: string | null
  ends_at: string | null
  rates: Array<{ rarity: string; rate: number }>
  featuredCards: TradingCardData[]
  poolCardCount: number
  pullsRemaining: number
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
  drop: { pendingTickets: number; secondsToNext: number }
  dailyGift: { tickets: number; secondsRemaining: number; claimedAt: string | null }
  pullsToday: number
  pullLimit: number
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
