import { useState } from 'react'
import { LockKeyhole, Sparkles } from 'lucide-react'

export type CardRarity = 'common' | 'rare' | 'epic' | 'legendary' | 'mythic'

export type TradingCardData = {
  id: string
  name: string
  series_name: string
  rarity: CardRarity
  image_url: string | null
  is_untradeable: boolean
}

const rarityStyles: Record<CardRarity, { label: string; frame: string; glow: string }> = {
  common: {
    label: 'Común',
    frame: 'border-slate-400',
    glow: 'shadow-[0_0_16px_rgba(148,163,184,0.12)]',
  },
  rare: {
    label: 'Rara',
    frame: 'border-sky-300',
    glow: 'shadow-[0_0_18px_rgba(125,211,252,0.2)]',
  },
  epic: {
    label: 'Épica',
    frame: 'border-[#c4b5fd]',
    glow: 'shadow-[0_0_20px_rgba(196,181,253,0.24)]',
  },
  legendary: {
    label: 'Legendaria',
    frame: 'border-amber-300',
    glow: 'shadow-[0_0_22px_rgba(252,211,77,0.22)]',
  },
  mythic: {
    label: 'Mítica',
    frame: 'border-rose-300',
    glow: 'shadow-[0_0_24px_rgba(253,164,175,0.24)]',
  },
}

export function TradingCard({
  card,
  compact = false,
  display = 'standard',
  imageEffect = 'normal',
  imageZoom = 1,
}: {
  card: TradingCardData
  compact?: boolean
  display?: 'standard' | 'image' | 'back'
  imageEffect?: 'normal' | 'silhouette'
  imageZoom?: number
}) {
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null)
  const rarity = rarityStyles[card.rarity]
  const label = display === 'back'
    ? 'Carta oculta'
    : display === 'image'
      ? 'Imagen del reto'
      : `${card.name}, rareza ${rarity.label}${card.is_untradeable ? ', intransferible' : ''}`

  return (
    <article
      aria-label={label}
      className={`relative isolate flex aspect-[2/3] w-full max-w-[190px] flex-col overflow-hidden border-2 ${rarity.frame} bg-[#10131d] ${rarity.glow}`}
      data-trading-card
    >
      <div className="relative min-h-0 flex-1 overflow-hidden bg-[#1a2030]">
        {display === 'back' ? (
          <div className="panel-grid grid h-full w-full place-items-center text-violet-200/50">
            <Sparkles aria-hidden="true" className="h-10 w-10" />
          </div>
        ) : card.image_url && failedImageUrl !== card.image_url ? (
          <img
            alt={card.name}
            className={`h-full w-full object-cover transition-transform duration-300 ${
              imageEffect === 'silhouette' ? 'grayscale brightness-0' : ''
            }`}
            loading="lazy"
            onError={() => setFailedImageUrl(card.image_url)}
            referrerPolicy="no-referrer"
            src={card.image_url}
            style={{ transform: `scale(${Math.min(4.5, Math.max(1, imageZoom))})` }}
          />
        ) : (
          <div className="panel-grid grid h-full w-full place-items-center text-white/20">
            <Sparkles aria-hidden="true" className="h-10 w-10" />
          </div>
        )}
        {display === 'standard' && (
          <span
            className={`absolute left-2 top-2 border border-black/80 bg-black/75 px-2 py-1 text-[9px] font-black uppercase tracking-wider text-white ${compact ? 'hidden sm:inline-flex' : ''}`}
          >
            {rarity.label}
          </span>
        )}
        {display === 'standard' && card.is_untradeable && (
          <span className="absolute bottom-2 left-2 inline-flex max-w-[calc(100%-1rem)] items-center gap-1 border border-black bg-rose-300 px-2 py-1 text-[8px] font-black uppercase tracking-wide text-ink shadow-[0_2px_0_#000]">
            <LockKeyhole aria-hidden="true" className="h-3 w-3 shrink-0" />
            <span className="truncate">Intransferible</span>
          </span>
        )}
      </div>
      {display === 'standard' && (
        <div className="border-t-2 border-black bg-[#121622] p-2.5">
          <h3 className="truncate text-xs font-black text-white">{card.name}</h3>
          <p className="mt-1 truncate text-[9px] font-bold uppercase tracking-wide text-muted">
            {card.series_name}
          </p>
        </div>
      )}
    </article>
  )
}
