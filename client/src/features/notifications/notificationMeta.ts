import {
  Bell,
  CheckCheck,
  CircleDollarSign,
  Clock3,
  Gavel,
  Gift,
  Handshake,
  Sparkles,
  Trophy,
  UserCheck,
  UserPlus,
  UserX,
  XCircle,
  type LucideIcon,
} from 'lucide-react'
import type { NotificationEventType } from './NotificationContext'

type NotificationVisual = {
  icon: LucideIcon
  tone: string
}

const visualByType: Record<NotificationEventType, NotificationVisual> = {
  friend_request: { icon: UserPlus, tone: 'bg-amber-200 text-ink' },
  friend_accepted: { icon: UserCheck, tone: 'bg-emerald-200 text-ink' },
  friend_declined: { icon: UserX, tone: 'bg-rose-200 text-ink' },
  trade_offer: { icon: Handshake, tone: 'bg-cyan-200 text-ink' },
  trade_accepted: { icon: CheckCheck, tone: 'bg-emerald-200 text-ink' },
  trade_declined: { icon: XCircle, tone: 'bg-rose-200 text-ink' },
  trade_cancelled: { icon: XCircle, tone: 'bg-rose-200 text-ink' },
  trade_expired: { icon: Clock3, tone: 'bg-slate-300 text-ink' },
  gift_received: { icon: Gift, tone: 'bg-violet-300 text-ink' },
  auction_bid: { icon: Gavel, tone: 'bg-amber-200 text-ink' },
  auction_outbid: { icon: CircleDollarSign, tone: 'bg-orange-200 text-ink' },
  auction_won: { icon: Trophy, tone: 'bg-emerald-200 text-ink' },
  auction_sold: { icon: CircleDollarSign, tone: 'bg-yellow-200 text-ink' },
  auction_expired: { icon: Clock3, tone: 'bg-slate-300 text-ink' },
  auction_cancelled: { icon: XCircle, tone: 'bg-rose-200 text-ink' },
  system: { icon: Sparkles, tone: 'bg-violet-300 text-ink' },
}

const fallbackVisual: NotificationVisual = {
  icon: Bell,
  tone: 'bg-panel-raised text-white',
}

export function notificationVisual(type: string): NotificationVisual {
  return visualByType[type as NotificationEventType] ?? fallbackVisual
}
