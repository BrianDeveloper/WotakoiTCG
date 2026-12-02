import { useState } from 'react'
import { LoaderCircle, LockKeyhole, Sparkles, Star } from 'lucide-react'

export type CardRarity = 'common' | 'rare' | 'epic' | 'legendary' | 'mythic'

export type TradingCardData = {
  id: string
  name: string
  series_name: string
  rarity: CardRarity
  image_url: string | null
  is_untradeable: boolean
}

const rarityStyles: Record<
  CardRarity,
  {
    label: string
    shortLabel: string
    frame: string
    bar: string
    badge: string
    glow: string
  }
> = {
  common: {
    label: 'Común',
    shortLabel: 'C',
    frame: 'border-slate-400',
    bar: 'bg-slate-300',
    badge: 'bg-slate-300',
    glow: 'shadow-[0_4px_0_#000,0_0_16px_rgba(148,163,184,0.15)]',
  },
  rare: {
    label: 'Rara',
    shortLabel: 'R',
    frame: 'border-sky-300',
    bar: 'bg-sky-300',
    badge: 'bg-sky-300',
    glow: 'shadow-[0_4px_0_#000,0_0_18px_rgba(125,211,252,0.22)]',
  },
  epic: {
    label: 'Épica',
    shortLabel: 'SR',
    frame: 'border-[#c4b5fd]',
    bar: 'bg-[#c4b5fd]',
    badge: 'bg-[#c4b5fd]',
    glow: 'shadow-[0_4px_0_#000,0_0_20px_rgba(196,181,253,0.26)]',
  },
  legendary: {
    label: 'Legendaria',
    shortLabel: 'SSR',
    frame: 'border-amber-300',
    bar: 'bg-amber-300',
    badge: 'bg-amber-300',
    glow: 'shadow-[0_4px_0_#000,0_0_22px_rgba(252,211,77,0.24)]',
  },
  mythic: {
    label: 'Mítica',
    shortLabel: 'UR',
    frame: 'border-rose-300',
    bar: 'bg-rose-300',
    badge: 'bg-rose-300',
    glow: 'shadow-[0_4px_0_#000,0_0_24px_rgba(253,164,175,0.26)]',
  },
}

export function TradingCard({
  card,
  className,
  compact = false,
  copyCount,
  display = 'standard',
  imageEffect = 'normal',
  imageZoom = 1,
  isFavorite = false,
  favoriteBusy = false,
  onToggleFavorite,
}: {
  card: TradingCardData
  className?: string
  compact?: boolean
  copyCount?: number
  display?: 'standard' | 'image' | 'back'
  imageEffect?: 'normal' | 'silhouette'
  imageZoom?: number
  isFavorite?: boolean
  favoriteBusy?: boolean
  onToggleFavorite?: () => void
}) {
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null)
  const rarity = rarityStyles[card.rarity] ?? rarityStyles.common
  const isBack = display === 'back'
  const hasMultipleCopies = display === 'standard' && copyCount !== undefined && copyCount > 1
  const label = isBack
    ? 'Carta oculta'
    : display === 'image'
      ? 'Imagen del reto'
      : `${card.name}, rareza ${rarity.label}${card.is_untradeable ? ', intransferible' : ''}${hasMultipleCopies ? `, ${copyCount} copias` : ''}`

  return (
    <article
      aria-label={label}
      className={`relative isolate flex aspect-[2/3] w-full flex-col overflow-hidden rounded-2xl border-2 border-black bg-[#0b0d13] ${
        isBack
          ? 'shadow-[0_4px_0_#000,0_0_24px_rgba(196,181,253,0.2)]'
          : rarity.glow
      } ${className ?? 'max-w-[190px]'}`}
      data-trading-card
    >
      <div
        className={`flex h-full min-h-0 flex-col overflow-hidden rounded-[14px] border-2 ${
          isBack ? 'border-violet-300/80 bg-[#141827]' : `${rarity.frame} bg-[#121622]`
        }`}
      >
        <div className={`h-1.5 w-full shrink-0 ${isBack ? 'bg-violet-300' : rarity.bar}`} />

        <div className="relative min-h-0 flex-1 overflow-hidden bg-[#1a2030]">
          {isBack ? (
            <div className="panel-grid relative grid h-full w-full place-items-center bg-[radial-gradient(circle_at_50%_40%,rgba(196,181,253,0.22),rgba(18,22,34,0.92)_72%)] p-3 text-violet-200">
              <div className="pointer-events-none flex h-full w-full items-center justify-center rounded-xl border border-violet-300/25">
                <div className="grid h-16 w-16 place-items-center rounded-full border-2 border-violet-300/50 bg-[#0b0d13]/75 shadow-[0_0_24px_rgba(196,181,253,0.25)]">
                  <Sparkles aria-hidden="true" className="h-7 w-7 text-violet-200" />
                </div>
              </div>
            </div>
          ) : card.image_url && failedImageUrl !== card.image_url ? (
            <img
              alt={card.name}
              className={`h-full w-full select-none object-cover object-top transition-transform duration-300 ${
                imageEffect === 'silhouette' ? 'pointer-events-none invert' : ''
              }`}
              draggable={false}
              loading="lazy"
              onDragStart={(event) => event.preventDefault()}
              onError={() => setFailedImageUrl(card.image_url)}
              referrerPolicy="no-referrer"
              src={card.image_url}
              style={{ transform: `scale(${Math.min(4.5, Math.max(1, imageZoom))})` }}
            />
          ) : (
            <div className="grid h-full w-full place-items-center bg-[radial-gradient(circle_at_50%_35%,rgba(255,255,255,0.1),transparent_65%)] text-white/20">
              <Sparkles aria-hidden="true" className="h-10 w-10" />
            </div>
          )}

          {display === 'standard' && (
            <span
              aria-hidden="true"
              className={`absolute left-2 top-2 inline-flex items-center justify-center rounded-lg border-2 border-black px-1.5 font-black text-ink shadow-[0_2px_0_#000] ${
                compact ? 'h-5 min-w-5 text-[8px]' : 'h-6 min-w-6 text-[9px]'
              } ${rarity.badge}`}
            >
              {rarity.shortLabel}
            </span>
          )}

          {display === 'standard' && onToggleFavorite && (
            <button
              aria-label={isFavorite ? `Quitar ${card.name} de favoritas` : `Marcar ${card.name} como favorita`}
              aria-pressed={isFavorite}
              className={`absolute right-2 top-2 z-10 grid place-items-center rounded-lg border-2 border-black shadow-[0_2px_0_#000] disabled:opacity-50 ${
                compact ? 'h-7 w-7' : 'h-8 w-8'
              } ${isFavorite ? 'bg-amber-200 text-ink' : 'bg-[#0b0d13]/90 text-white'}`}
              disabled={favoriteBusy}
              onClick={(event) => {
                event.stopPropagation()
                onToggleFavorite()
              }}
              type="button"
            >
              {favoriteBusy ? (
                <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
              ) : (
                <Star aria-hidden="true" className={`h-4 w-4 ${isFavorite ? 'fill-current' : ''}`} />
              )}
            </button>
          )}

          {display === 'standard' && card.is_untradeable && (
            <span
              className={`absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-lg border-2 border-black bg-rose-300 px-1.5 py-1 text-[8px] font-black uppercase tracking-wide text-ink shadow-[0_2px_0_#000] ${
                hasMultipleCopies ? 'max-w-[calc(100%-3.5rem)]' : 'max-w-[calc(100%-1rem)]'
              }`}
            >
              <LockKeyhole aria-hidden="true" className="h-3 w-3 shrink-0" />
              <span className="truncate">Intransferible</span>
            </span>
          )}

          {hasMultipleCopies && (
            <span
              aria-hidden="true"
              className={`absolute bottom-2 right-2 inline-flex items-center justify-center rounded-lg border-2 border-black bg-[#0b0d13]/95 px-1.5 font-black tabular-nums text-violet-200 shadow-[0_2px_0_#000] ${
                compact ? 'h-5 min-w-6 text-[9px]' : 'h-6 min-w-7 text-[10px]'
              }`}
            >
              x{copyCount}
            </span>
          )}
        </div>

        {display === 'standard' && (
          <div className={`min-w-0 shrink-0 border-t-2 border-black bg-[#121622] ${compact ? 'px-2 py-1.5' : 'px-2.5 py-2'}`}>
            <h3 className={`truncate font-black text-white ${compact ? 'text-[11px]' : 'text-xs'}`} title={card.name}>
              {card.name}
            </h3>
            {card.series_name && (
              <p className="mt-0.5 truncate text-[9px] font-bold uppercase tracking-wide text-muted" title={card.series_name}>
                {card.series_name}
              </p>
            )}
          </div>
        )}
      </div>
    </article>
  )
}
