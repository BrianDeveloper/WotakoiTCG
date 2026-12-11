import { Hono } from 'hono'
import { z } from 'zod'
import { type AppEnv, requireUser } from '../lib/auth.ts'
import { supabaseAdmin } from '../lib/supabase.ts'

const claimMilestoneSchema = z.object({
  franchise_id: z.string().uuid(),
  milestone_pct: z.enum([25, 50, 100] as const),
})

export const medalsRouter = new Hono<AppEnv>()

medalsRouter.use('*', requireUser)

medalsRouter.get('/medals', async (c) => {
  const userId = c.get('auth').id

  const [medalsResult, earnedResult, claimsResult] = await Promise.all([
    supabaseAdmin
      .from('franchise_medals')
      .select('id, series_name, center_image_url, primary_color, accent_color, frame_style, unlockable_title_id')
      .order('series_name'),
    supabaseAdmin
      .from('user_franchise_medals')
      .select('franchise_id, medal_earned, medal_earned_at')
      .eq('user_id', userId),
    supabaseAdmin
      .from('user_franchise_milestone_claims')
      .select('franchise_id, milestone_pct, claimed_at')
      .eq('user_id', userId),
  ])

  if (medalsResult.error || earnedResult.error || claimsResult.error) {
    console.error('Unable to load medals.', medalsResult.error ?? earnedResult.error ?? claimsResult.error)
    return c.json({ error: 'Unable to load medals.' }, 500)
  }

  const earnedByFranchise = new Map(
    (earnedResult.data ?? []).map((row) => [row.franchise_id, { earned: row.medal_earned, earnedAt: row.medal_earned_at }]),
  )
  const claimsByFranchisePct = new Map(
    (claimsResult.data ?? []).map((row) => [`${row.franchise_id}-${row.milestone_pct}`, row.claimed_at]),
  )

  const franchiseIds = (medalsResult.data ?? []).map((m) => m.id)
  const milestonesResult = franchiseIds.length > 0
    ? await supabaseAdmin
        .from('franchise_milestones')
        .select('franchise_id, milestone_pct, reward_tickets, reward_coins, title_item_id')
        .in('franchise_id', franchiseIds)
    : { data: [], error: null }

  if (milestonesResult.error) {
    console.error('Unable to load franchise milestones.', milestonesResult.error)
    return c.json({ error: 'Unable to load milestones.' }, 500)
  }

  const milestonesByFranchise = new Map<string, any[]>()
  for (const ms of milestonesResult.data ?? []) {
    const list = milestonesByFranchise.get(ms.franchise_id) ?? []
    list.push(ms)
    milestonesByFranchise.set(ms.franchise_id, list)
  }

  const medals = (medalsResult.data ?? []).map((medal) => {
    const earnedInfo = earnedByFranchise.get(medal.id)
    const milestones = (milestonesByFranchise.get(medal.id) ?? []).map((ms) => ({
      milestone_pct: ms.milestone_pct,
      reward_tickets: ms.reward_tickets,
      reward_coins: ms.reward_coins,
      title_item_id: ms.title_item_id,
      claimed: Boolean(claimsByFranchisePct.get(`${medal.id}-${ms.milestone_pct}`)),
      claimed_at: claimsByFranchisePct.get(`${medal.id}-${ms.milestone_pct}`) ?? null,
    }))

    return {
      id: medal.id,
      series_name: medal.series_name,
      center_image_url: medal.center_image_url,
      primary_color: medal.primary_color,
      accent_color: medal.accent_color,
      frame_style: medal.frame_style,
      unlockable_title_id: medal.unlockable_title_id,
      earned: earnedInfo?.earned ?? false,
      earned_at: earnedInfo?.earnedAt ?? null,
      milestones,
    }
  })

  return c.json({ medals })
})

medalsRouter.post('/medals/claim-milestone', async (c) => {
  const parsed = claimMilestoneSchema.safeParse(await c.req.json().catch(() => null))
  if (!parsed.success) {
    return c.json({ error: 'Datos de hito inválidos.' }, 400)
  }

  const userId = c.get('auth').id
  const { franchise_id, milestone_pct } = parsed.data

  const { data: milestone, error: milestoneError } = await supabaseAdmin
    .from('franchise_milestones')
    .select('id, franchise_id, milestone_pct, reward_tickets, reward_coins, title_item_id')
    .eq('franchise_id', franchise_id)
    .eq('milestone_pct', milestone_pct)
    .maybeSingle()

  if (milestoneError) {
    console.error('Unable to load milestone.', milestoneError)
    return c.json({ error: 'Unable to load milestone.' }, 500)
  }
  if (!milestone) {
    return c.json({ error: 'Hito no encontrado.' }, 404)
  }

  const { data: existingClaim, error: claimError } = await supabaseAdmin
    .from('user_franchise_milestone_claims')
    .select('id')
    .eq('user_id', userId)
    .eq('franchise_id', franchise_id)
    .eq('milestone_pct', milestone_pct)
    .maybeSingle()

  if (claimError) {
    console.error('Unable to verify milestone claim.', claimError)
    return c.json({ error: 'Unable to verify milestone claim.' }, 500)
  }
  if (existingClaim) {
    return c.json({ error: 'Este hito ya fue reclamado.' }, 409)
  }

  const { error: insertError } = await supabaseAdmin
    .from('user_franchise_milestone_claims')
    .insert({ user_id: userId, franchise_id, milestone_pct, claimed_at: new Date().toISOString() })

  if (insertError) {
    console.error('Unable to claim milestone.', insertError)
    return c.json({ error: 'Unable to claim milestone.' }, 500)
  }

  if (milestone.reward_tickets > 0 || milestone.reward_coins > 0) {
    const { data: wallet, error: walletError } = await supabaseAdmin
      .from('wallets')
      .select('tickets, coins')
      .eq('user_id', userId)
      .maybeSingle()

    if (walletError) {
      console.error('Unable to load wallet.', walletError)
      return c.json({ error: 'Unable to load wallet.' }, 500)
    }
    if (!wallet) {
      return c.json({ error: 'Wallet not found.' }, 404)
    }

    const nextTickets = Math.min(100, Number(wallet.tickets) + milestone.reward_tickets)
    const nextCoins = Number(wallet.coins) + milestone.reward_coins

    const { error: updateError } = await supabaseAdmin
      .from('wallets')
      .update({ tickets: nextTickets, coins: nextCoins, updated_at: new Date().toISOString() })
      .eq('user_id', userId)

    if (updateError) {
      console.error('Unable to update wallet.', updateError)
      return c.json({ error: 'Unable to update wallet.' }, 500)
    }
  }

  if (milestone.title_item_id) {
    const { data: item, error: itemError } = await supabaseAdmin
      .from('profile_items')
      .select('id, item_type, is_active')
      .eq('id', milestone.title_item_id)
      .maybeSingle()

    if (!itemError && item && item.item_type === 'title' && item.is_active) {
      await supabaseAdmin
        .from('user_profile_items')
        .insert({ user_id: userId, item_id: milestone.title_item_id, acquired_via: 'earned' })
        .catch((grantError) => {
          if (grantError.code !== '23505') {
            console.error('Unable to grant title reward.', grantError)
          }
        })
    }
  }

  return c.json({ claimed: true, franchise_id, milestone_pct })
})
