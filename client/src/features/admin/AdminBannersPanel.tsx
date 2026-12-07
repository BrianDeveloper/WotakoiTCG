import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { ChevronDown, ImagePlus, Info, LoaderCircle, Pencil, Plus, Radio, Save, Search, Sparkles, Upload } from 'lucide-react'
import type { CardRarity } from '../../components/cards/TradingCard'
import { useToast } from '../../components/toast/useToast'
import { apiRequest } from '../../lib/api'
import { CollapsibleAdminSection } from './CollapsibleAdminSection'

type BannerCardOption = {
  id: string
  name: string
  series_name: string
  rarity: CardRarity
  is_active: boolean
}

type BannerPityRecord = {
  pity_enabled?: boolean
  sr_pity_threshold?: number
  sr_soft_pity_enabled?: boolean
  sr_soft_start?: number
  sr_soft_step?: number | string
  ssr_pity_threshold?: number
  ssr_soft_pity_enabled?: boolean
  soft_pity_enabled?: boolean
  ssr_soft_start?: number
  ssr_soft_step?: number | string
  ur_pity_threshold?: number
  ur_soft_pity_enabled?: boolean
  ur_soft_start?: number
  ur_soft_step?: number | string
  reset_ssr_on_ur?: boolean
  reset_lower_pities_on_higher_drop?: boolean
  pity_scope?: 'per_banner' | 'shared'
}

type PityConfigForm = {
  pityEnabled: boolean
  srPityThreshold: string
  srSoftPityEnabled: boolean
  srSoftStart: string
  srSoftStepPercent: string
  ssrPityThreshold: string
  ssrSoftPityEnabled: boolean
  ssrSoftStart: string
  ssrSoftStepPercent: string
  urPityThreshold: string
  urSoftPityEnabled: boolean
  urSoftStart: string
  urSoftStepPercent: string
  resetSsrOnUr: boolean
  resetLowerPitiesOnHigherDrop: boolean
  pityScope: 'per_banner' | 'shared'
}

type BannerRecord = BannerPityRecord & {
  id: string
  slug: string
  name: string
  description: string
  background_url: string | null
  pool_mode: 'dynamic' | 'selected'
  is_active: boolean
  starts_at: string | null
  ends_at: string | null
  cost_tickets: number
  daily_pull_limit: number
  banner_rates: Array<{ rarity: CardRarity; rate: number | string }>
  banner_pool_cards: Array<{ card_id: string }>
  banner_featured_cards: Array<{ card_id: string; display_order: number }>
}

type BannerForm = {
  slug: string
  name: string
  description: string
  background_url: string
  pool_mode: 'dynamic' | 'selected'
  is_active: boolean
  starts_at: string
  ends_at: string
  cost_tickets: string
  daily_pull_limit: string
  rates: Record<CardRarity, string>
  pity: PityConfigForm
  featured_card_ids: string[]
  pool_card_ids: string[]
}

type PermanentBannerRecord = BannerPityRecord & {
  id: string
  slug: string
  name: string
  description: string
  background_url: string | null
  is_active: boolean
  cost_tickets: number
  daily_pull_limit: number
  banner_rates: Array<{ rarity: CardRarity; rate: number | string }>
}

type PermanentBannerForm = {
  name: string
  description: string
  background_url: string
  is_active: boolean
  cost_tickets: string
  daily_pull_limit: string
  rates: Record<CardRarity, string>
  pity: PityConfigForm
}

const rarityOptions: Array<{ value: CardRarity; label: string; short: string; pillClass: string }> = [
  { value: 'common', label: 'Común', short: 'C', pillClass: 'bg-slate-300 text-ink' },
  { value: 'rare', label: 'Rara', short: 'R', pillClass: 'bg-sky-300 text-ink' },
  { value: 'epic', label: 'Épica', short: 'SR', pillClass: 'bg-[#c4b5fd] text-ink' },
  { value: 'legendary', label: 'Legendaria', short: 'SSR', pillClass: 'bg-amber-300 text-ink' },
  { value: 'mythic', label: 'Mítica', short: 'UR', pillClass: 'bg-rose-300 text-ink' },
]

// Stored as percentages (0-100) in UI state, converted to 0-1 proportions on submit.
const defaultPercentRates: Record<CardRarity, string> = {
  common: '60',
  rare: '25',
  epic: '10',
  legendary: '4',
  mythic: '1',
}

const ratePresets: Array<{ label: string; values: Record<CardRarity, string> }> = [
  {
    label: 'Estándar (60/25/10/4/1)',
    values: { common: '60', rare: '25', epic: '10', legendary: '4', mythic: '1' },
  },
  {
    label: 'Evento (50/28/14/6/2)',
    values: { common: '50', rare: '28', epic: '14', legendary: '6', mythic: '2' },
  },
]

function defaultPityForm(): PityConfigForm {
  return {
    pityEnabled: true,
    srPityThreshold: '10',
    srSoftPityEnabled: true,
    srSoftStart: '9',
    srSoftStepPercent: '15',
    ssrPityThreshold: '90',
    ssrSoftPityEnabled: true,
    ssrSoftStart: '74',
    ssrSoftStepPercent: '2',
    urPityThreshold: '180',
    urSoftPityEnabled: true,
    urSoftStart: '150',
    urSoftStepPercent: '1',
    resetSsrOnUr: true,
    resetLowerPitiesOnHigherDrop: true,
    pityScope: 'per_banner',
  }
}

function recordToPityForm(record?: BannerPityRecord | null): PityConfigForm {
  return {
    pityEnabled: record?.pity_enabled ?? true,
    srPityThreshold: String(record?.sr_pity_threshold ?? 10),
    srSoftPityEnabled: record?.sr_soft_pity_enabled ?? true,
    srSoftStart: String(record?.sr_soft_start ?? 9),
    srSoftStepPercent: dbRateToPercentString(record?.sr_soft_step ?? 0.15),
    ssrPityThreshold: String(record?.ssr_pity_threshold ?? 90),
    ssrSoftPityEnabled: record?.ssr_soft_pity_enabled ?? record?.soft_pity_enabled ?? true,
    ssrSoftStart: String(record?.ssr_soft_start ?? 74),
    ssrSoftStepPercent: dbRateToPercentString(record?.ssr_soft_step ?? 0.02),
    urPityThreshold: String(record?.ur_pity_threshold ?? 180),
    urSoftPityEnabled: record?.ur_soft_pity_enabled ?? record?.soft_pity_enabled ?? true,
    urSoftStart: String(record?.ur_soft_start ?? 150),
    urSoftStepPercent: dbRateToPercentString(record?.ur_soft_step ?? 0.01),
    resetSsrOnUr: record?.reset_ssr_on_ur ?? true,
    resetLowerPitiesOnHigherDrop: record?.reset_lower_pities_on_higher_drop ?? true,
    pityScope: record?.pity_scope === 'shared' ? 'shared' : 'per_banner',
  }
}

function validateAndSerializePity(pity: PityConfigForm): {
  error: string | null
  payload: Record<string, unknown>
} {
  const srThreshold = Math.round(Number(pity.srPityThreshold) || 0)
  const ssrThreshold = Math.round(Number(pity.ssrPityThreshold) || 0)
  const urThreshold = Math.round(Number(pity.urPityThreshold) || 0)
  const srSoftStart = Math.round(Number(pity.srSoftStart) || 0)
  const ssrSoftStart = Math.round(Number(pity.ssrSoftStart) || 0)
  const urSoftStart = Math.round(Number(pity.urSoftStart) || 0)
  const srSoftStep = percentToDbRate(pity.srSoftStepPercent)
  const ssrSoftStep = percentToDbRate(pity.ssrSoftStepPercent)
  const urSoftStep = percentToDbRate(pity.urSoftStepPercent)

  if (srThreshold < 1 || srThreshold > 500) {
    return { error: 'El umbral duro de SR debe estar entre 1 y 500.', payload: {} }
  }
  if (ssrThreshold < 1 || ssrThreshold > 1000) {
    return { error: 'El umbral duro de SSR debe estar entre 1 y 1000.', payload: {} }
  }
  if (urThreshold < 1 || urThreshold > 2000) {
    return { error: 'El umbral duro de UR debe estar entre 1 y 2000.', payload: {} }
  }
  if (pity.srSoftPityEnabled && (srSoftStart < 1 || srSoftStart > srThreshold)) {
    return {
      error: 'El inicio de soft pity SR debe estar entre 1 y el umbral duro SR.',
      payload: {},
    }
  }
  if (pity.ssrSoftPityEnabled && (ssrSoftStart < 1 || ssrSoftStart > ssrThreshold)) {
    return {
      error: 'El inicio de soft pity SSR debe estar entre 1 y el umbral duro SSR.',
      payload: {},
    }
  }
  if (pity.urSoftPityEnabled && (urSoftStart < 1 || urSoftStart > urThreshold)) {
    return {
      error: 'El inicio de soft pity UR debe estar entre 1 y el umbral duro UR.',
      payload: {},
    }
  }

  return {
    error: null,
    payload: {
      pity_enabled: pity.pityEnabled,
      sr_pity_threshold: srThreshold,
      sr_soft_pity_enabled: pity.srSoftPityEnabled,
      sr_soft_start: srSoftStart,
      sr_soft_step: srSoftStep,
      ssr_pity_threshold: ssrThreshold,
      ssr_soft_pity_enabled: pity.ssrSoftPityEnabled,
      ssr_soft_start: ssrSoftStart,
      ssr_soft_step: ssrSoftStep,
      ur_pity_threshold: urThreshold,
      ur_soft_pity_enabled: pity.urSoftPityEnabled,
      ur_soft_start: urSoftStart,
      ur_soft_step: urSoftStep,
      soft_pity_enabled:
        pity.srSoftPityEnabled || pity.ssrSoftPityEnabled || pity.urSoftPityEnabled,
      reset_ssr_on_ur: pity.resetSsrOnUr,
      reset_lower_pities_on_higher_drop: pity.resetLowerPitiesOnHigherDrop,
      pity_scope: pity.pityScope,
    },
  }
}

function emptyBannerForm(): BannerForm {
  return {
    slug: '',
    name: '',
    description: '',
    background_url: '',
    pool_mode: 'selected',
    is_active: false,
    starts_at: '',
    ends_at: '',
    cost_tickets: '1',
    daily_pull_limit: '10',
    rates: { ...defaultPercentRates },
    pity: defaultPityForm(),
    featured_card_ids: [],
    pool_card_ids: [],
  }
}

const bannerMediaBucket = 'banner-media'
const maxBannerImageBytes = 5 * 1024 * 1024
const bannerImageExtensions: Record<string, string> = {
  'image/gif': 'gif',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

function emptyPermanentForm(): PermanentBannerForm {
  return {
    name: '',
    description: '',
    background_url: '',
    is_active: true,
    cost_tickets: '1',
    daily_pull_limit: '10',
    rates: { ...defaultPercentRates },
    pity: defaultPityForm(),
  }
}

function dbRateToPercentString(raw: number | string): string {
  const num = Number(raw)
  if (!Number.isFinite(num) || num <= 0) return '0'
  return String(Number((num * 100).toFixed(4)))
}

function percentToDbRate(raw: string): number {
  const num = Number(raw)
  if (!Number.isFinite(num) || num <= 0) return 0
  return Math.min(1, Number((num / 100).toFixed(6)))
}

function normalizeRatesTo100(rates: Record<CardRarity, string>): Record<CardRarity, string> {
  const values = rarityOptions.map(({ value }) => Math.max(0, Number(rates[value]) || 0))
  const total = values.reduce((sum, item) => sum + item, 0)
  if (total <= 0) return { ...defaultPercentRates }

  const next = { ...rates }
  let running = 0
  const lastPositiveIndex = values.reduce((acc, item, index) => (item > 0 ? index : acc), -1)
  rarityOptions.forEach(({ value }, index) => {
    if (values[index] <= 0) {
      next[value] = '0'
      return
    }
    if (index === lastPositiveIndex) {
      next[value] = String(Number(Math.max(0, 100 - running).toFixed(2)))
    } else {
      const share = Number(((values[index] / total) * 100).toFixed(2))
      running += share
      next[value] = String(share)
    }
  })
  return next
}

function permanentToForm(banner: PermanentBannerRecord): PermanentBannerForm {
  const rates: Record<CardRarity, string> = {
    common: '0',
    rare: '0',
    epic: '0',
    legendary: '0',
    mythic: '0',
  }
  for (const rate of banner.banner_rates) rates[rate.rarity] = dbRateToPercentString(rate.rate)
  return {
    name: banner.name,
    description: banner.description,
    background_url: banner.background_url ?? '',
    is_active: banner.is_active,
    cost_tickets: String(banner.cost_tickets),
    daily_pull_limit: String(banner.daily_pull_limit),
    rates,
    pity: recordToPityForm(banner),
  }
}

function BannerPityEditor({
  pity,
  disabled,
  onChange,
}: {
  pity: PityConfigForm
  disabled?: boolean
  onChange: (next: PityConfigForm) => void
}) {
  const srThreshold = Number(pity.srPityThreshold) || 0
  const ssrThreshold = Number(pity.ssrPityThreshold) || 0
  const urThreshold = Number(pity.urPityThreshold) || 0
  const srSoftStart = Number(pity.srSoftStart) || 0
  const ssrSoftStart = Number(pity.ssrSoftStart) || 0
  const urSoftStart = Number(pity.urSoftStart) || 0
  const srCoherenceWarning =
    pity.srSoftPityEnabled && (srSoftStart < 1 || srSoftStart > srThreshold)
  const ssrCoherenceWarning =
    pity.ssrSoftPityEnabled && (ssrSoftStart < 1 || ssrSoftStart > ssrThreshold)
  const urCoherenceWarning =
    pity.urSoftPityEnabled && (urSoftStart < 1 || urSoftStart > urThreshold)

  return (
    <div className="border-2 border-black bg-[#0e1119] p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[11px] font-black uppercase tracking-wider text-violet-200">
            Sistema de Pity de 3 niveles (SR, SSR y UR)
          </p>
          <p className="mt-0.5 text-[10px] text-muted">
            Prioridad secuencial UR → SSR → SR. Configura garantía dura, soft pity progresivo y reglas de reinicio.
          </p>
        </div>
        <label className="inline-flex cursor-pointer items-center gap-2 border border-black bg-panel px-2.5 py-1.5 text-xs font-bold text-white">
          <input
            checked={pity.pityEnabled}
            className="h-4 w-4 accent-violet-300"
            disabled={disabled}
            onChange={(event) => onChange({ ...pity, pityEnabled: event.target.checked })}
            type="checkbox"
          />
          Pity activado
        </label>
      </div>

      {pity.pityEnabled && (
        <div className="mt-3 grid gap-3">
          <div className="grid gap-3 lg:grid-cols-3">
            {/* SR */}
            <div className="grid gap-2.5 rounded-lg border border-black bg-[#0b0d13] p-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-black uppercase text-[#c4b5fd]">Nivel SR</span>
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-[10px] font-bold text-white">
                  <input
                    checked={pity.srSoftPityEnabled}
                    className="h-3.5 w-3.5 accent-violet-300"
                    disabled={disabled}
                    onChange={(event) =>
                      onChange({ ...pity, srSoftPityEnabled: event.target.checked })
                    }
                    type="checkbox"
                  />
                  Soft pity
                </label>
              </div>
              <label className="text-[10px] font-bold text-muted">
                Umbral duro (tiradas)
                <input
                  className="mt-1 min-h-9 w-full border-2 border-black bg-panel px-2.5 text-xs font-black text-white outline-none focus:border-violet-300"
                  disabled={disabled}
                  max={500}
                  min={1}
                  onChange={(event) => onChange({ ...pity, srPityThreshold: event.target.value })}
                  type="number"
                  value={pity.srPityThreshold}
                />
              </label>
              {pity.srSoftPityEnabled && (
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-[10px] font-bold text-muted">
                    Inicio soft
                    <input
                      className="mt-1 min-h-9 w-full border-2 border-black bg-panel px-2 text-xs font-black text-white outline-none focus:border-violet-300"
                      disabled={disabled}
                      max={500}
                      min={1}
                      onChange={(event) => onChange({ ...pity, srSoftStart: event.target.value })}
                      type="number"
                      value={pity.srSoftStart}
                    />
                  </label>
                  <label className="text-[10px] font-bold text-muted">
                    +% / tirada
                    <input
                      className="mt-1 min-h-9 w-full border-2 border-black bg-panel px-2 text-xs font-black text-white outline-none focus:border-violet-300"
                      disabled={disabled}
                      max={100}
                      min={0}
                      onChange={(event) =>
                        onChange({ ...pity, srSoftStepPercent: event.target.value })
                      }
                      step="0.1"
                      type="number"
                      value={pity.srSoftStepPercent}
                    />
                  </label>
                </div>
              )}
            </div>

            {/* SSR */}
            <div className="grid gap-2.5 rounded-lg border border-black bg-[#0b0d13] p-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-black uppercase text-amber-200">Nivel SSR</span>
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-[10px] font-bold text-white">
                  <input
                    checked={pity.ssrSoftPityEnabled}
                    className="h-3.5 w-3.5 accent-amber-300"
                    disabled={disabled}
                    onChange={(event) =>
                      onChange({ ...pity, ssrSoftPityEnabled: event.target.checked })
                    }
                    type="checkbox"
                  />
                  Soft pity
                </label>
              </div>
              <label className="text-[10px] font-bold text-muted">
                Umbral duro (tiradas)
                <input
                  className="mt-1 min-h-9 w-full border-2 border-black bg-panel px-2.5 text-xs font-black text-white outline-none focus:border-amber-300"
                  disabled={disabled}
                  max={1000}
                  min={1}
                  onChange={(event) => onChange({ ...pity, ssrPityThreshold: event.target.value })}
                  type="number"
                  value={pity.ssrPityThreshold}
                />
              </label>
              {pity.ssrSoftPityEnabled && (
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-[10px] font-bold text-muted">
                    Inicio soft
                    <input
                      className="mt-1 min-h-9 w-full border-2 border-black bg-panel px-2 text-xs font-black text-white outline-none focus:border-amber-300"
                      disabled={disabled}
                      max={1000}
                      min={1}
                      onChange={(event) => onChange({ ...pity, ssrSoftStart: event.target.value })}
                      type="number"
                      value={pity.ssrSoftStart}
                    />
                  </label>
                  <label className="text-[10px] font-bold text-muted">
                    +% / tirada
                    <input
                      className="mt-1 min-h-9 w-full border-2 border-black bg-panel px-2 text-xs font-black text-white outline-none focus:border-amber-300"
                      disabled={disabled}
                      max={100}
                      min={0}
                      onChange={(event) =>
                        onChange({ ...pity, ssrSoftStepPercent: event.target.value })
                      }
                      step="0.1"
                      type="number"
                      value={pity.ssrSoftStepPercent}
                    />
                  </label>
                </div>
              )}
            </div>

            {/* UR */}
            <div className="grid gap-2.5 rounded-lg border border-black bg-[#0b0d13] p-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-black uppercase text-rose-200">Nivel UR</span>
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-[10px] font-bold text-white">
                  <input
                    checked={pity.urSoftPityEnabled}
                    className="h-3.5 w-3.5 accent-rose-300"
                    disabled={disabled}
                    onChange={(event) =>
                      onChange({ ...pity, urSoftPityEnabled: event.target.checked })
                    }
                    type="checkbox"
                  />
                  Soft pity
                </label>
              </div>
              <label className="text-[10px] font-bold text-muted">
                Umbral duro (tiradas)
                <input
                  className="mt-1 min-h-9 w-full border-2 border-black bg-panel px-2.5 text-xs font-black text-white outline-none focus:border-rose-300"
                  disabled={disabled}
                  max={2000}
                  min={1}
                  onChange={(event) => onChange({ ...pity, urPityThreshold: event.target.value })}
                  type="number"
                  value={pity.urPityThreshold}
                />
              </label>
              {pity.urSoftPityEnabled && (
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-[10px] font-bold text-muted">
                    Inicio soft
                    <input
                      className="mt-1 min-h-9 w-full border-2 border-black bg-panel px-2 text-xs font-black text-white outline-none focus:border-rose-300"
                      disabled={disabled}
                      max={2000}
                      min={1}
                      onChange={(event) => onChange({ ...pity, urSoftStart: event.target.value })}
                      type="number"
                      value={pity.urSoftStart}
                    />
                  </label>
                  <label className="text-[10px] font-bold text-muted">
                    +% / tirada
                    <input
                      className="mt-1 min-h-9 w-full border-2 border-black bg-panel px-2 text-xs font-black text-white outline-none focus:border-rose-300"
                      disabled={disabled}
                      max={100}
                      min={0}
                      onChange={(event) =>
                        onChange({ ...pity, urSoftStepPercent: event.target.value })
                      }
                      step="0.1"
                      type="number"
                      value={pity.urSoftStepPercent}
                    />
                  </label>
                </div>
              )}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
            <div className="flex flex-wrap gap-2.5">
              <label className="inline-flex cursor-pointer items-center gap-2 border border-black bg-panel px-3 py-2 text-[11px] font-bold text-white">
                <input
                  checked={pity.resetLowerPitiesOnHigherDrop}
                  className="h-4 w-4 accent-violet-300"
                  disabled={disabled}
                  onChange={(event) =>
                    onChange({ ...pity, resetLowerPitiesOnHigherDrop: event.target.checked })
                  }
                  type="checkbox"
                />
                SSR/UR reinicia pities inferiores
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2 border border-black bg-panel px-3 py-2 text-[11px] font-bold text-white">
                <input
                  checked={pity.resetSsrOnUr}
                  className="h-4 w-4 accent-violet-300"
                  disabled={disabled}
                  onChange={(event) => onChange({ ...pity, resetSsrOnUr: event.target.checked })}
                  type="checkbox"
                />
                Obtener UR reinicia SSR
              </label>
            </div>
            <label className="flex items-center gap-2 border border-black bg-panel px-3 py-1.5 text-[10px] font-black uppercase text-muted">
              Alcance
              <select
                className="bg-transparent text-xs font-bold text-white outline-none"
                disabled={disabled}
                onChange={(event) =>
                  onChange({ ...pity, pityScope: event.target.value as 'per_banner' | 'shared' })
                }
                value={pity.pityScope}
              >
                <option className="bg-panel" value="per_banner">Por banner</option>
                <option className="bg-panel" value="shared">Compartido</option>
              </select>
            </label>
          </div>

          {(srCoherenceWarning || ssrCoherenceWarning || urCoherenceWarning) && (
            <p className="border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-[11px] font-bold text-rose-100">
              {srCoherenceWarning
                ? 'El inicio de soft pity SR debe ser menor o igual al umbral duro SR.'
                : ssrCoherenceWarning
                  ? 'El inicio de soft pity SSR debe ser menor o igual al umbral duro SSR.'
                  : 'El inicio de soft pity UR debe ser menor o igual al umbral duro UR.'}
            </p>
          )}
        </div>
      )}
    </div>
  )
}

function BannerRatesEditor({
  idPrefix,
  rates,
  poolCards,
  disabled,
  onChangeRates,
}: {
  idPrefix: string
  rates: Record<CardRarity, string>
  poolCards: BannerCardOption[]
  disabled?: boolean
  onChangeRates: (next: Record<CardRarity, string>) => void
}) {
  const countsByRarity = useMemo(() => {
    const counts: Record<CardRarity, number> = {
      common: 0,
      rare: 0,
      epic: 0,
      legendary: 0,
      mythic: 0,
    }
    for (const card of poolCards) counts[card.rarity] += 1
    return counts
  }, [poolCards])

  const numericRates = rarityOptions.map(({ value }) => Math.max(0, Number(rates[value]) || 0))
  const totalEntered = numericRates.reduce((sum, item) => sum + item, 0)
  const missingPoolRarities = rarityOptions.filter(
    ({ value }, index) => numericRates[index] > 0 && countsByRarity[value] === 0,
  )

  return (
    <fieldset className="border-2 border-black bg-[#0e1119] p-3.5">
      <legend className="px-1.5 text-[10px] font-black uppercase tracking-wider text-violet-200">
        Probabilidades por rareza (%)
      </legend>

      <div className="mb-3 flex items-start gap-2 rounded-lg border border-black bg-[#0b0d13] p-2.5 text-[11px] leading-4 text-muted">
        <Info aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-violet-200" />
        <p>
          Indica el porcentaje de aparición de cada rareza (0 = desactivada). En cada tirada se sortea primero la rareza según estas proporciones y luego una carta aleatoria del pool con esa rareza.
        </p>
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {ratePresets.map((preset) => (
            <button
              className="rounded-lg border border-black bg-[#171c2b] px-2.5 py-1 text-[10px] font-bold text-violet-100 hover:bg-violet-300 hover:text-ink"
              disabled={disabled}
              key={preset.label}
              onClick={() => onChangeRates({ ...preset.values })}
              type="button"
            >
              {preset.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`rounded-lg border border-black px-2 py-1 text-[10px] font-black tabular-nums ${
              Math.abs(totalEntered - 100) < 0.01
                ? 'bg-emerald-300 text-ink'
                : totalEntered > 0
                  ? 'bg-amber-200 text-ink'
                  : 'bg-rose-300 text-ink'
            }`}
          >
            Suma: {totalEntered.toFixed(2)}%
          </span>
          {totalEntered > 0 && Math.abs(totalEntered - 100) >= 0.01 && (
            <button
              className="rounded-lg border border-black bg-violet-300 px-2.5 py-1 text-[10px] font-black uppercase text-ink hover:bg-violet-200"
              disabled={disabled}
              onClick={() => onChangeRates(normalizeRatesTo100(rates))}
              type="button"
            >
              Normalizar a 100%
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
        {rarityOptions.map(({ value, label, short, pillClass }, index) => {
          const entered = numericRates[index]
          const realChance = totalEntered > 0 ? (entered / totalEntered) * 100 : 0
          const cardCount = countsByRarity[value]
          const hasMissingCards = entered > 0 && cardCount === 0
          return (
            <div
              className={`rounded-xl border-2 p-2.5 ${
                hasMissingCards ? 'border-rose-400 bg-rose-950/30' : 'border-black bg-[#0b0d13]'
              }`}
              key={`${idPrefix}-${value}`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className={`rounded px-1.5 py-0.5 text-[9px] font-black ${pillClass}`}>
                  {short}
                </span>
                <span className="text-[9px] font-bold text-muted">{label}</span>
              </div>
              <div className="relative mt-2">
                <input
                  aria-label={`Probabilidad para ${label}`}
                  className="min-h-9 w-full min-w-0 rounded-lg border-2 border-black bg-panel pl-2 pr-6 text-xs font-black text-white outline-none focus:border-violet-300"
                  disabled={disabled}
                  max={100}
                  min={0}
                  onChange={(event) =>
                    onChangeRates({ ...rates, [value]: event.target.value })
                  }
                  required
                  step="0.01"
                  type="number"
                  value={rates[value]}
                />
                <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-black text-muted">
                  %
                </span>
              </div>
              <p className="mt-1.5 text-[9px] font-bold text-violet-200 tabular-nums">
                Real: {realChance.toFixed(2)}%
              </p>
              <p className={`text-[9px] font-bold ${hasMissingCards ? 'text-rose-200' : 'text-muted'}`}>
                {cardCount} carta{cardCount === 1 ? '' : 's'} en pool
              </p>
            </div>
          )
        })}
      </div>

      {missingPoolRarities.length > 0 && (
        <p className="mt-2.5 rounded-lg border border-rose-400 bg-rose-950/50 px-3 py-2 text-[11px] font-bold text-rose-100">
          Atención: {missingPoolRarities.map((item) => item.label).join(', ')} tiene porcentaje mayor a 0% pero 0 cartas activas en el pool actual. Añade cartas o déjala en 0%.
        </p>
      )}
    </fieldset>
  )
}

function BannerCardSelector({
  title,
  description,
  cards,
  selectedIds,
  onChangeSelected,
  idPrefix,
}: {
  title: string
  description: string
  cards: BannerCardOption[]
  selectedIds: string[]
  onChangeSelected: (nextIds: string[]) => void
  idPrefix: string
}) {
  const [search, setSearch] = useState('')
  const [seriesFilter, setSeriesFilter] = useState('all')
  const [rarityFilters, setRarityFilters] = useState<Set<CardRarity>>(new Set())
  const [onlySelected, setOnlySelected] = useState(false)
  const [showBreakdown, setShowBreakdown] = useState(true)

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])

  const franchiseStats = useMemo(() => {
    const map = new Map<string, { series: string; cards: BannerCardOption[]; selectedCount: number }>()
    for (const card of cards) {
      const series = card.series_name.trim() || 'Sin franquicia'
      const entry = map.get(series) ?? { series, cards: [], selectedCount: 0 }
      entry.cards.push(card)
      if (selectedSet.has(card.id)) entry.selectedCount += 1
      map.set(series, entry)
    }
    return [...map.values()].sort((a, b) => a.series.localeCompare(b.series, 'es'))
  }, [cards, selectedSet])

  const filteredFranchises = useMemo(() => {
    const q = search.trim().toLocaleLowerCase()
    return franchiseStats.filter((item) => {
      if (seriesFilter !== 'all' && item.series !== seriesFilter) return false
      if (!q) return true
      return (
        item.series.toLocaleLowerCase().includes(q)
        || item.cards.some((card) => card.name.toLocaleLowerCase().includes(q))
      )
    })
  }, [franchiseStats, search, seriesFilter])

  const filteredCards = useMemo(() => {
    const q = search.trim().toLocaleLowerCase()
    return cards.filter((card) => {
      const series = card.series_name.trim() || 'Sin franquicia'
      if (seriesFilter !== 'all' && series !== seriesFilter) return false
      if (rarityFilters.size > 0 && !rarityFilters.has(card.rarity)) return false
      if (onlySelected && !selectedSet.has(card.id)) return false
      if (q && !`${card.name} ${series}`.toLocaleLowerCase().includes(q)) return false
      return true
    })
  }, [cards, onlySelected, rarityFilters, search, selectedSet, seriesFilter])

  const addCards = (targetCards: BannerCardOption[]) => {
    const next = new Set(selectedIds)
    for (const card of targetCards) next.add(card.id)
    onChangeSelected([...next])
  }

  const removeCards = (targetCards: BannerCardOption[]) => {
    const removeSet = new Set(targetCards.map((card) => card.id))
    onChangeSelected(selectedIds.filter((id) => !removeSet.has(id)))
  }

  const toggleRarity = (rarity: CardRarity) => {
    setRarityFilters((current) => {
      const next = new Set(current)
      if (next.has(rarity)) next.delete(rarity)
      else next.add(rarity)
      return next
    })
  }

  return (
    <fieldset className="border-2 border-black bg-[#0e1119] p-3.5">
      <legend className="px-1.5 text-[10px] font-black uppercase tracking-wider text-violet-200">
        {title} ({selectedIds.length} seleccionadas)
      </legend>
      <p className="mb-3 text-[11px] leading-4 text-muted">{description}</p>

      {cards.length === 0 ? (
        <p className="text-xs text-muted">Primero crea cartas activas en el catálogo.</p>
      ) : (
        <div className="grid gap-3">
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="relative min-w-0">
              <span className="sr-only">Buscar carta o franquicia</span>
              <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
              <input
                className="min-h-9 w-full rounded-lg border-2 border-black bg-[#0b0d13] pl-8 pr-2.5 text-xs text-white outline-none placeholder:text-muted focus:border-violet-300"
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Buscar franquicia o personaje..."
                value={search}
              />
            </label>
            <select
              aria-label="Filtrar por franquicia"
              className="min-h-9 w-full rounded-lg border-2 border-black bg-[#0b0d13] px-2.5 text-xs font-bold text-white outline-none focus:border-violet-300"
              onChange={(event) => setSeriesFilter(event.target.value)}
              value={seriesFilter}
            >
              <option value="all">Todas las franquicias ({franchiseStats.length})</option>
              {franchiseStats.map((item) => (
                <option key={item.series} value={item.series}>
                  {item.series} ({item.selectedCount}/{item.cards.length})
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              {rarityOptions.map((option) => {
                const active = rarityFilters.has(option.value)
                return (
                  <button
                    className={`min-h-7 rounded-md border border-black px-2 text-[9px] font-black uppercase ${
                      active ? option.pillClass : 'bg-[#0b0d13] text-muted hover:text-white'
                    }`}
                    key={`${idPrefix}-rar-${option.value}`}
                    onClick={() => toggleRarity(option.value)}
                    type="button"
                  >
                    {option.short}
                  </button>
                )
              })}
              <button
                className={`min-h-7 rounded-md border border-black px-2 text-[9px] font-black uppercase ${
                  onlySelected ? 'bg-emerald-300 text-ink' : 'bg-[#0b0d13] text-muted hover:text-white'
                }`}
                onClick={() => setOnlySelected((current) => !current)}
                type="button"
              >
                Solo seleccionadas
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                className="min-h-7 rounded-md border border-black bg-violet-300 px-2 text-[9px] font-black uppercase text-ink hover:bg-violet-200"
                disabled={filteredCards.length === 0}
                onClick={() => addCards(filteredCards)}
                type="button"
              >
                + Añadir filtradas ({filteredCards.length})
              </button>
              <button
                className="min-h-7 rounded-md border border-black bg-[#0b0d13] px-2 text-[9px] font-black uppercase text-rose-200 hover:bg-rose-300 hover:text-ink"
                disabled={selectedIds.length === 0}
                onClick={() => onChangeSelected([])}
                type="button"
              >
                Limpiar todo
              </button>
            </div>
          </div>

          <div className="rounded-xl border-2 border-black bg-[#0b0d13] p-2.5">
            <button
              className="flex w-full items-center justify-between text-left text-[10px] font-black uppercase tracking-wider text-violet-200"
              onClick={() => setShowBreakdown((current) => !current)}
              type="button"
            >
              <span>Desglose por franquicia ({filteredFranchises.length})</span>
              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showBreakdown ? 'rotate-180' : ''}`} />
            </button>
            {showBreakdown && (
              <div className="mt-2 grid max-h-44 gap-1.5 overflow-y-auto pr-1">
                {filteredFranchises.map((item) => {
                  const allSelected = item.selectedCount === item.cards.length
                  return (
                    <div
                      className="flex items-center justify-between gap-2 rounded-lg border border-black bg-[#121622] px-2.5 py-1.5 text-xs"
                      key={`${idPrefix}-fr-${item.series}`}
                    >
                      <button
                        className="min-w-0 flex-1 text-left"
                        onClick={() => setSeriesFilter((current) => (current === item.series ? 'all' : item.series))}
                        title="Filtrar cartas de esta franquicia"
                        type="button"
                      >
                        <span className="block truncate font-bold text-white">{item.series}</span>
                        <span className="text-[10px] text-muted">
                          {item.selectedCount} / {item.cards.length} seleccionadas
                        </span>
                      </button>
                      <button
                        className={`shrink-0 rounded-md border border-black px-2 py-1 text-[9px] font-black uppercase ${
                          allSelected
                            ? 'bg-rose-300 text-ink'
                            : 'bg-emerald-200 text-ink hover:bg-emerald-100'
                        }`}
                        onClick={() => (allSelected ? removeCards(item.cards) : addCards(item.cards))}
                        type="button"
                      >
                        {allSelected ? 'Quitar todas' : '+ Toda la franquicia'}
                      </button>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          <div className="grid max-h-56 gap-1 overflow-y-auto rounded-xl border border-black bg-[#0b0d13] p-2">
            {filteredCards.length === 0 ? (
              <p className="p-2 text-xs text-muted">Sin cartas que coincidan con el filtro.</p>
            ) : (
              filteredCards.map((card) => {
                const rarityMeta = rarityOptions.find((option) => option.value === card.rarity)
                return (
                  <label
                    className="flex min-w-0 cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-xs text-white hover:bg-[#161b29]"
                    key={`${idPrefix}-${card.id}`}
                  >
                    <input
                      checked={selectedSet.has(card.id)}
                      className="h-4 w-4 shrink-0 accent-violet-300"
                      onChange={() => onChangeSelected(toggleId(selectedIds, card.id))}
                      type="checkbox"
                    />
                    <span className={`shrink-0 rounded px-1.5 py-0.5 text-[8px] font-black ${rarityMeta?.pillClass ?? 'bg-slate-300 text-ink'}`}>
                      {rarityMeta?.short ?? card.rarity}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-medium">{card.name}</span>
                    <span className="shrink-0 text-[9px] text-muted">{card.series_name}</span>
                  </label>
                )
              })
            )}
          </div>
        </div>
      )}
    </fieldset>
  )
}

function BannerBackgroundField({
  value,
  onChange,
  onFile,
  uploading,
  disabled,
  idPrefix,
}: {
  value: string
  onChange: (value: string) => void
  onFile: (file: File | undefined) => void
  uploading: boolean
  disabled: boolean
  idPrefix: string
}) {
  return (
    <div className="grid gap-2">
      <label className="text-[10px] font-black uppercase tracking-wider text-muted" htmlFor={`${idPrefix}-background`}>
        Imagen de fondo (URL externa)
        <input
          className="mt-2 min-h-11 w-full min-w-0 border-2 border-black bg-[#0b0d13] px-3 text-sm font-medium normal-case text-white outline-none focus:border-violet-300"
          disabled={disabled}
          id={`${idPrefix}-background`}
          onChange={(event) => onChange(event.target.value)}
          placeholder="https://..."
          type="url"
          value={value}
        />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex min-h-10 flex-1 cursor-pointer items-center justify-center gap-2 border-2 border-black bg-[#202638] px-3 text-[10px] font-black uppercase text-white hover:bg-[#2b3348]">
          {uploading ? (
            <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
          ) : (
            <Upload aria-hidden="true" className="h-4 w-4" />
          )}
          {uploading ? 'Subiendo...' : 'Subir imagen'}
          <input
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="sr-only"
            disabled={disabled || uploading}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0]
              event.currentTarget.value = ''
              onFile(file)
            }}
            type="file"
          />
        </label>
        {value ? (
          <button
            className="min-h-10 border-2 border-black bg-panel px-3 text-[10px] font-black uppercase text-muted hover:text-white"
            disabled={disabled}
            onClick={() => onChange('')}
            type="button"
          >
            Quitar
          </button>
        ) : (
          <span className="inline-flex min-h-10 items-center gap-1.5 px-2 text-[10px] font-bold text-muted">
            <ImagePlus aria-hidden="true" className="h-4 w-4" />
            Sin imagen
          </span>
        )}
      </div>
      {value && (
        <div
          aria-label="Vista previa del fondo del banner"
          className="h-28 rounded-lg border-2 border-black bg-cover bg-center"
          style={{ backgroundImage: `linear-gradient(#0b0d13aa,#0b0d13cc), url(${JSON.stringify(value)})` }}
        />
      )}
      <p className="text-[9px] leading-4 text-muted">PNG, JPG, WEBP o GIF · máximo 5 MB · también puedes usar una URL HTTPS.</p>
    </div>
  )
}

function slugify(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 90)
}

function toLocalDateTime(value: string | null) {
  if (!value) return ''
  const date = new Date(value)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16)
}

function toIsoDateTime(value: string) {
  return value ? new Date(value).toISOString() : null
}

function toggleId(current: string[], id: string) {
  return current.includes(id) ? current.filter((value) => value !== id) : [...current, id]
}

export function AdminBannersPanel({
  token,
  cards,
  open,
  onToggle,
}: {
  token: string
  cards: BannerCardOption[]
  open: boolean
  onToggle: () => void
}) {
  const showToast = useToast()
  const [banners, setBanners] = useState<BannerRecord[]>([])
  const [permanent, setPermanent] = useState<PermanentBannerRecord | null>(null)
  const [permanentForm, setPermanentForm] = useState<PermanentBannerForm>(emptyPermanentForm)
  const [form, setForm] = useState<BannerForm>(emptyBannerForm)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [savingPermanent, setSavingPermanent] = useState(false)
  const [uploadingTarget, setUploadingTarget] = useState<'permanent' | 'limited' | null>(null)
  const [error, setError] = useState('')
  const [openPermanent, setOpenPermanent] = useState(true)
  const [openLimitedEditor, setOpenLimitedEditor] = useState(true)

  const loadBanners = useCallback(async (resetPermanent = true) => {
    setLoading(true)
    try {
      const [result, permanentResult] = await Promise.all([
        apiRequest<{ banners: BannerRecord[] }>('/api/admin/banners', token),
        apiRequest<{ banner: PermanentBannerRecord }>('/api/admin/banners/permanent', token),
      ])
      setBanners(result.banners)
      if (resetPermanent) {
        setPermanent(permanentResult.banner)
        setPermanentForm(permanentToForm(permanentResult.banner))
      }
      setError('')
    } catch (loadError) {
      console.error('Unable to load banners.', loadError)
      setError(loadError instanceof Error ? loadError.message : 'No se pudieron cargar los banners.')
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    void Promise.resolve().then(() => loadBanners())
  }, [loadBanners])

  const editBanner = (banner: BannerRecord) => {
    const rates: Record<CardRarity, string> = {
      common: '0',
      rare: '0',
      epic: '0',
      legendary: '0',
      mythic: '0',
    }
    for (const rate of banner.banner_rates) rates[rate.rarity] = dbRateToPercentString(rate.rate)
    setForm({
      slug: banner.slug,
      name: banner.name,
      description: banner.description,
      background_url: banner.background_url ?? '',
      pool_mode: banner.pool_mode,
      is_active: banner.is_active,
      starts_at: toLocalDateTime(banner.starts_at),
      ends_at: toLocalDateTime(banner.ends_at),
      cost_tickets: String(banner.cost_tickets),
      daily_pull_limit: String(banner.daily_pull_limit),
      rates,
      pity: recordToPityForm(banner),
      featured_card_ids: banner.banner_featured_cards
        .sort((left, right) => left.display_order - right.display_order)
        .map((item) => item.card_id),
      pool_card_ids: banner.banner_pool_cards.map((item) => item.card_id),
    })
    setEditingId(banner.id)
    setOpenLimitedEditor(true)
  }

  const saveBanner = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const pityResult = validateAndSerializePity(form.pity)
    if (pityResult.error) {
      setError(pityResult.error)
      return
    }
    setSaving(true)
    setError('')
    try {
      const payload = {
        ...form,
        background_url: form.background_url.trim() || null,
        starts_at: toIsoDateTime(form.starts_at),
        ends_at: toIsoDateTime(form.ends_at),
        cost_tickets: Number(form.cost_tickets),
        daily_pull_limit: Number(form.daily_pull_limit),
        rates: rarityOptions.map(({ value }) => ({
          rarity: value,
          rate: percentToDbRate(form.rates[value]),
        })),
        pity: pityResult.payload,
      }
      const path = editingId ? `/api/admin/banners/${editingId}` : '/api/admin/banners'
      await apiRequest<{ bannerId: string }>(path, token, {
        method: editingId ? 'PATCH' : 'POST',
        body: JSON.stringify(payload),
      })
      showToast(editingId ? 'Banner actualizado.' : 'Banner limitado creado.')
      setForm(emptyBannerForm())
      setEditingId(null)
      await loadBanners(false)
    } catch (saveError) {
      console.error('Unable to save limited banner.', saveError)
      setError(saveError instanceof Error ? saveError.message : 'No se pudo guardar el banner.')
    } finally {
      setSaving(false)
    }
  }

  const uploadBannerBackground = async (target: 'permanent' | 'limited', file: File | undefined) => {
    if (!file) return
    const extension = bannerImageExtensions[file.type]
    if (!extension) {
      showToast('Elige una imagen PNG, JPG, WEBP o GIF.')
      return
    }
    if (file.size > maxBannerImageBytes) {
      showToast('La imagen debe pesar 5 MB o menos.')
      return
    }

    setUploadingTarget(target)
    let uploadedPath: string | null = null
    let storageClient: typeof import('../../lib/supabase').supabase | null = null
    try {
      const { supabase } = await import('../../lib/supabase')
      storageClient = supabase
      if (!storageClient) throw new Error('Supabase Storage no está configurado.')

      uploadedPath = `banners/${target}/${crypto.randomUUID()}.${extension}`
      const { error: uploadError } = await storageClient.storage
        .from(bannerMediaBucket)
        .upload(uploadedPath, file, {
          cacheControl: '31536000',
          contentType: file.type,
          upsert: false,
        })
      if (uploadError) throw uploadError

      const url = storageClient.storage.from(bannerMediaBucket).getPublicUrl(uploadedPath).data.publicUrl
      if (target === 'permanent') {
        setPermanentForm((current) => ({ ...current, background_url: url }))
      } else {
        setForm((current) => ({ ...current, background_url: url }))
      }
      showToast('Imagen de fondo cargada. Guarda los cambios para publicarla.')
    } catch (uploadError) {
      if (uploadedPath && storageClient) {
        const { error: cleanupError } = await storageClient.storage.from(bannerMediaBucket).remove([uploadedPath])
        if (cleanupError) console.error('Unable to clean up failed banner background upload.', cleanupError)
      }
      console.error('Unable to upload banner background.', uploadError)
      showToast(uploadError instanceof Error ? uploadError.message : 'No se pudo subir la imagen.')
    } finally {
      setUploadingTarget(null)
    }
  }

  const savePermanentBanner = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const pityResult = validateAndSerializePity(permanentForm.pity)
    if (pityResult.error) {
      setError(pityResult.error)
      return
    }
    setSavingPermanent(true)
    setError('')
    try {
      const payload = {
        ...permanentForm,
        background_url: permanentForm.background_url.trim() || null,
        cost_tickets: Number(permanentForm.cost_tickets),
        daily_pull_limit: Number(permanentForm.daily_pull_limit),
        rates: rarityOptions.map(({ value }) => ({
          rarity: value,
          rate: percentToDbRate(permanentForm.rates[value]),
        })),
        pity: pityResult.payload,
      }
      await apiRequest<{ saved: boolean }>('/api/admin/banners/permanent', token, {
        method: 'PUT',
        body: JSON.stringify(payload),
      })
      showToast('Banner permanente actualizado.')
      await loadBanners()
    } catch (saveError) {
      console.error('Unable to save permanent banner.', saveError)
      setError(saveError instanceof Error ? saveError.message : 'No se pudo guardar el banner permanente.')
    } finally {
      setSavingPermanent(false)
    }
  }

  const activeCards = useMemo(() => cards.filter((card) => card.is_active), [cards])
  const selectedPoolCards = useMemo(() => {
    if (form.pool_mode === 'dynamic') return activeCards
    const poolSet = new Set(form.pool_card_ids)
    return activeCards.filter((card) => poolSet.has(card.id))
  }, [activeCards, form.pool_card_ids, form.pool_mode])

  return (
    <CollapsibleAdminSection
      badge={`${banners.length} limitados`}
      eyebrow="Administración de banners"
      icon={<Sparkles aria-hidden="true" className="h-5 w-5" />}
      id="admin-banners"
      onToggle={onToggle}
      open={open}
      subtitle="Configura el banner permanente, los banners limitados, probabilidades reales (%) y selección por franquicias."
      title="Banners"
    >
      {error && (
        <p className="mb-4 border-2 border-rose-950 bg-rose-950/40 px-4 py-3 text-sm text-rose-100">
          {error}
        </p>
      )}

      <div className="mb-6 border-2 border-black bg-[#0b0d13] shadow-[0_4px_0_#000]">
        <button
          aria-expanded={openPermanent}
          className="flex w-full items-center justify-between gap-3 p-4 text-left hover:bg-[#141826]"
          onClick={() => setOpenPermanent((current) => !current)}
          type="button"
        >
          <div>
            <h3 className="font-display text-lg font-black uppercase text-white">Banner permanente</h3>
            <p className="mt-0.5 text-[11px] text-muted">
              Usa todas las cartas activas ({activeCards.length} cartas). Sin límite diario de tiradas.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="border-2 border-black bg-[#202538] px-2.5 py-1 text-[9px] font-black uppercase text-violet-100">
              {permanent?.slug ?? 'permanent'}
            </span>
            <ChevronDown className={`h-4 w-4 text-white transition-transform ${openPermanent ? 'rotate-180' : ''}`} />
          </div>
        </button>

        {openPermanent && (
          <form
            className="grid gap-4 border-t-2 border-black p-4 sm:p-5"
            onSubmit={(event) => void savePermanentBanner(event)}
          >
            <div className="grid gap-4 xl:grid-cols-2">
              <div className="grid gap-3">
                <label className="text-[10px] font-black uppercase tracking-wider text-muted">
                  Nombre
                  <input
                    className="mt-2 min-h-11 w-full min-w-0 border-2 border-black bg-panel px-3 text-sm font-medium normal-case text-white outline-none focus:border-violet-300"
                    disabled={savingPermanent}
                    maxLength={100}
                    onChange={(event) => setPermanentForm((current) => ({ ...current, name: event.target.value }))}
                    required
                    value={permanentForm.name}
                  />
                </label>
                <label className="text-[10px] font-black uppercase tracking-wider text-muted">
                  Descripción visible
                  <textarea
                    className="mt-2 min-h-16 w-full resize-y border-2 border-black bg-panel px-3 py-2 text-sm font-medium normal-case text-white outline-none focus:border-violet-300"
                    disabled={savingPermanent}
                    maxLength={1000}
                    onChange={(event) => setPermanentForm((current) => ({ ...current, description: event.target.value }))}
                    value={permanentForm.description}
                  />
                </label>
                <BannerBackgroundField
                  disabled={savingPermanent || uploadingTarget !== null}
                  idPrefix="permanent-banner"
                  onChange={(background_url) => setPermanentForm((current) => ({ ...current, background_url }))}
                  onFile={(file) => void uploadBannerBackground('permanent', file)}
                  uploading={uploadingTarget === 'permanent'}
                  value={permanentForm.background_url}
                />
              </div>

              <div className="grid gap-3">
                <label className="text-[10px] font-black uppercase tracking-wider text-muted">
                  Costo (tickets)
                  <input
                    className="mt-2 min-h-11 w-full border-2 border-black bg-panel px-3 text-sm text-white outline-none focus:border-violet-300"
                    disabled={savingPermanent}
                    max={100}
                    min={1}
                    onChange={(event) => setPermanentForm((current) => ({ ...current, cost_tickets: event.target.value }))}
                    required
                    type="number"
                    value={permanentForm.cost_tickets}
                  />
                </label>
                <label className="flex cursor-pointer items-center gap-3 border-2 border-black bg-[#0e1119] px-3 py-3 text-xs font-bold text-white">
                  <input
                    checked={permanentForm.is_active}
                    className="h-4 w-4 accent-emerald-200"
                    disabled={savingPermanent}
                    onChange={(event) => setPermanentForm((current) => ({ ...current, is_active: event.target.checked }))}
                    type="checkbox"
                  />
                  Banner permanente activo
                </label>
                <BannerRatesEditor
                  disabled={savingPermanent}
                  idPrefix="permanent"
                  onChangeRates={(rates) => setPermanentForm((current) => ({ ...current, rates }))}
                  poolCards={activeCards}
                  rates={permanentForm.rates}
                />
                <BannerPityEditor
                  disabled={savingPermanent}
                  onChange={(pity) => setPermanentForm((current) => ({ ...current, pity }))}
                  pity={permanentForm.pity}
                />
                <button
                  className="inline-flex min-h-11 items-center justify-center gap-2 border-2 border-black bg-violet-300 px-4 text-xs font-black uppercase text-ink shadow-[0_3px_0_#000] disabled:opacity-50"
                  disabled={savingPermanent || loading || uploadingTarget !== null}
                  type="submit"
                >
                  {savingPermanent ? (
                    <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save aria-hidden="true" className="h-4 w-4" />
                  )}
                  Guardar banner permanente
                </button>
              </div>
            </div>
          </form>
        )}
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(280px,0.72fr)_minmax(0,1.28fr)]">
        <div className="border-2 border-black bg-[#0b0d13] p-4 shadow-[0_4px_0_#000] sm:p-5">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h3 className="font-display text-lg font-black uppercase">Banners existentes</h3>
            <button
              className="inline-flex min-h-9 items-center gap-1.5 border-2 border-black bg-violet-300 px-2.5 text-[10px] font-black uppercase text-ink"
              onClick={() => {
                setEditingId(null)
                setForm(emptyBannerForm())
                setOpenLimitedEditor(true)
              }}
              type="button"
            >
              <Plus aria-hidden="true" className="h-3.5 w-3.5" />
              Nuevo
            </button>
          </div>
          {loading ? (
            <div className="flex items-center gap-2 py-6 text-xs text-muted">
              <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />
              Cargando banners...
            </div>
          ) : banners.length === 0 ? (
            <p className="border border-black bg-[#0e1119] p-3 text-xs leading-5 text-muted">
              Aún no hay banners limitados.
            </p>
          ) : (
            <div className="grid gap-2">
              {banners.map((banner) => (
                <article
                  className={`flex min-w-0 items-center justify-between gap-3 border-2 border-black p-3 ${
                    editingId === banner.id ? 'bg-[#1c2235]' : 'bg-[#0e1119]'
                  }`}
                  key={banner.id}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Radio
                        aria-hidden="true"
                        className={`h-3.5 w-3.5 shrink-0 ${banner.is_active ? 'text-emerald-200' : 'text-muted'}`}
                      />
                      <h4 className="truncate text-xs font-black">{banner.name}</h4>
                    </div>
                    <p className="mt-1 truncate pl-5 text-[10px] text-muted">
                      {banner.slug} · {banner.is_active ? 'Activo' : 'Inactivo'} · {banner.pool_mode === 'dynamic' ? 'Dinámico' : `${banner.banner_pool_cards.length} cartas`}
                    </p>
                  </div>
                  <button
                    aria-label={`Editar ${banner.name}`}
                    className="grid h-9 w-9 shrink-0 place-items-center border-2 border-black bg-panel text-muted hover:text-white"
                    onClick={() => editBanner(banner)}
                    type="button"
                  >
                    <Pencil aria-hidden="true" className="h-3.5 w-3.5" />
                  </button>
                </article>
              ))}
            </div>
          )}
        </div>

        <div className="border-2 border-black bg-[#0b0d13] shadow-[0_4px_0_#000]">
          <button
            aria-expanded={openLimitedEditor}
            className="flex w-full items-center justify-between gap-3 p-4 text-left hover:bg-[#141826] sm:p-5"
            onClick={() => setOpenLimitedEditor((current) => !current)}
            type="button"
          >
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 place-items-center border-2 border-black bg-[#202538] text-violet-200">
                {editingId ? <Pencil aria-hidden="true" className="h-4 w-4" /> : <Plus aria-hidden="true" className="h-5 w-5" />}
              </span>
              <div>
                <h3 className="font-display text-lg font-black uppercase">
                  {editingId ? 'Editar banner limitado' : 'Crear banner limitado'}
                </h3>
                <p className="text-[10px] text-muted">Configura fechas, tasas y cartas por franquicia o selección.</p>
              </div>
            </div>
            <ChevronDown className={`h-4 w-4 text-white transition-transform ${openLimitedEditor ? 'rotate-180' : ''}`} />
          </button>

          {openLimitedEditor && (
            <form
              className="grid gap-4 border-t-2 border-black p-4 sm:p-5"
              onSubmit={(event) => void saveBanner(event)}
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-[10px] font-black uppercase tracking-wider text-muted">
                  Nombre
                  <input
                    className="mt-2 min-h-11 w-full min-w-0 border-2 border-black bg-panel px-3 text-sm font-medium normal-case text-white outline-none focus:border-violet-300"
                    maxLength={100}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        name: event.target.value,
                        slug: current.slug || slugify(event.target.value),
                      }))
                    }
                    required
                    value={form.name}
                  />
                </label>
                <label className="text-[10px] font-black uppercase tracking-wider text-muted">
                  Slug único
                  <input
                    className="mt-2 min-h-11 w-full min-w-0 border-2 border-black bg-panel px-3 text-sm font-medium normal-case text-white outline-none focus:border-violet-300"
                    maxLength={100}
                    onChange={(event) => setForm((current) => ({ ...current, slug: slugify(event.target.value) }))}
                    pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
                    required
                    value={form.slug}
                  />
                </label>
              </div>

              <label className="text-[10px] font-black uppercase tracking-wider text-muted">
                Descripción visible
                <textarea
                  className="mt-2 min-h-16 w-full resize-y border-2 border-black bg-panel px-3 py-2 text-sm font-medium normal-case text-white outline-none focus:border-violet-300"
                  maxLength={1000}
                  onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
                  value={form.description}
                />
              </label>

              <BannerBackgroundField
                disabled={saving || uploadingTarget !== null}
                idPrefix="limited-banner"
                onChange={(background_url) => setForm((current) => ({ ...current, background_url }))}
                onFile={(file) => void uploadBannerBackground('limited', file)}
                uploading={uploadingTarget === 'limited'}
                value={form.background_url}
              />

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-[10px] font-black uppercase tracking-wider text-muted">
                  Inicio (opcional)
                  <input
                    className="mt-2 min-h-11 w-full min-w-0 border-2 border-black bg-panel px-2 text-xs font-medium normal-case text-white outline-none focus:border-violet-300"
                    onChange={(event) => setForm((current) => ({ ...current, starts_at: event.target.value }))}
                    type="datetime-local"
                    value={form.starts_at}
                  />
                </label>
                <label className="text-[10px] font-black uppercase tracking-wider text-muted">
                  Fin (opcional)
                  <input
                    className="mt-2 min-h-11 w-full min-w-0 border-2 border-black bg-panel px-2 text-xs font-medium normal-case text-white outline-none focus:border-violet-300"
                    onChange={(event) => setForm((current) => ({ ...current, ends_at: event.target.value }))}
                    type="datetime-local"
                    value={form.ends_at}
                  />
                </label>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-[10px] font-black uppercase tracking-wider text-muted">
                  Costo (tickets)
                  <input
                    className="mt-2 min-h-11 w-full min-w-0 border-2 border-black bg-panel px-3 text-sm text-white outline-none focus:border-violet-300"
                    max={100}
                    min={1}
                    onChange={(event) => setForm((current) => ({ ...current, cost_tickets: event.target.value }))}
                    required
                    type="number"
                    value={form.cost_tickets}
                  />
                </label>
                <label className="text-[10px] font-black uppercase tracking-wider text-muted">
                  Pool de cartas
                  <select
                    className="mt-2 min-h-11 w-full min-w-0 border-2 border-black bg-panel px-2 text-xs font-medium normal-case text-white outline-none focus:border-violet-300"
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        pool_mode: event.target.value as BannerForm['pool_mode'],
                      }))
                    }
                    value={form.pool_mode}
                  >
                    <option value="selected">Selección por cartas o franquicias</option>
                    <option value="dynamic">Todas las cartas activas</option>
                  </select>
                </label>
              </div>

              <BannerRatesEditor
                disabled={saving}
                idPrefix="limited"
                onChangeRates={(rates) => setForm((current) => ({ ...current, rates }))}
                poolCards={selectedPoolCards}
                rates={form.rates}
              />
              <BannerPityEditor
                disabled={saving}
                onChange={(pity) => setForm((current) => ({ ...current, pity }))}
                pity={form.pity}
              />

              <BannerCardSelector
                cards={activeCards}
                description="Cartas que aparecen en la portada y vista previa del banner. Puedes buscar, filtrar por rareza o añadir franquicias completas."
                idPrefix="featured"
                onChangeSelected={(featured_card_ids) =>
                  setForm((current) => ({ ...current, featured_card_ids }))
                }
                selectedIds={form.featured_card_ids}
                title="Cartas destacadas del banner"
              />

              {form.pool_mode === 'selected' && (
                <BannerCardSelector
                  cards={activeCards}
                  description="Cartas elegibles para salir en las tiradas. Útil para armar banners por franquicia o temática en segundos."
                  idPrefix="pool"
                  onChangeSelected={(pool_card_ids) =>
                    setForm((current) => ({ ...current, pool_card_ids }))
                  }
                  selectedIds={form.pool_card_ids}
                  title="Cartas disponibles para tiradas (Pool)"
                />
              )}

              <label className="flex cursor-pointer items-center gap-3 border-2 border-black bg-[#0e1119] px-3 py-3 text-xs font-bold text-white">
                <input
                  checked={form.is_active}
                  className="h-4 w-4 accent-emerald-200"
                  onChange={(event) => setForm((current) => ({ ...current, is_active: event.target.checked }))}
                  type="checkbox"
                />
                Activar banner (respeta las fechas configuradas)
              </label>

              <button
                className="inline-flex min-h-12 items-center justify-center gap-2 border-2 border-black bg-emerald-200 px-4 text-sm font-black text-ink shadow-[0_3px_0_#000] disabled:cursor-not-allowed disabled:opacity-50"
                disabled={saving || loading}
                type="submit"
              >
                {saving ? <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" /> : <Save aria-hidden="true" className="h-4 w-4" />}
                {saving ? 'Guardando...' : editingId ? 'Guardar cambios' : 'Crear banner'}
              </button>
              {editingId && (
                <button
                  className="min-h-10 border-2 border-black bg-panel px-3 text-xs font-bold text-muted hover:text-white"
                  onClick={() => {
                    setEditingId(null)
                    setForm(emptyBannerForm())
                  }}
                  type="button"
                >
                  Cancelar edición
                </button>
              )}
            </form>
          )}
        </div>
      </div>
    </CollapsibleAdminSection>
  )
}
