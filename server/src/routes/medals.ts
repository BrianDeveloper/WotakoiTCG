import { Router } from 'express'
import { z } from 'zod'
import { requireUser } from '../middleware/requireUser.js'
import { supabaseAdmin } from '../lib/supabaseAdmin.js'

const claimMilestoneSchema = z.object({
  franchise_id: z.string().uuid(),
  milestone_pct: z.union([z.literal(25), z.literal(50), z.literal(100)]),
})

export const medalsRouter = Router()
medalsRouter.use(requireUser)

medalsRouter.get('/medals', async (_request, response) => {
  const userId: string = response.locals.userId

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
    response.status(500).json({ error: 'Unable to load medals.' })
    return
  }

  const earnedByFranchise = new Map(
    (earnedResult.data ?? []).map((row) => [row.franchise_id, { earned: row.medal_earned, earnedAt: row.medal_earned_at }]),
  )
  const claimsByFranchisePct = new Map(
    (claimsResult.data ?? []).map((row) => [`${row.franchise_id}-${row.milestone_pct}`, row.claimed_at]),
  )

  // Load milestones for all franchises
  const franchiseIds = (medalsResult.data ?? []).map((m) => m.id)
  const milestonesResult = franchiseIds.length > 0
    ? await supabaseAdmin
        .from('franchise_milestones')
        .select('franchise_id, milestone_pct, reward_tickets, reward_coins, title_item_id')
        .in('franchise_id', franchiseIds)
    : { data: [], error: null }

  if (milestonesResult.error) {
    console.error('Unable to load franchise milestones.', milestonesResult.error)
    response.status(500).json({ error: 'Unable to load milestones.' })
    return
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

  response.json({ medals })
})

medalsRouter.post('/medals/claim-milestone', async (request, response) => {
  const parsed = claimMilestoneSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({ error: 'Datos de hito inválidos.' })
    return
  }

  const userId: string = response.locals.userId
  const { franchise_id, milestone_pct } = parsed.data

  // Verify the franchise and milestone exist
  const { data: milestone, error: milestoneError } = await supabaseAdmin
    .from('franchise_milestones')
    .select('id, franchise_id, milestone_pct, reward_tickets, reward_coins, title_item_id')
    .eq('franchise_id', franchise_id)
    .eq('milestone_pct', milestone_pct)
    .maybeSingle()

  if (milestoneError) {
    console.error('Unable to load milestone.', milestoneError)
    response.status(500).json({ error: 'Unable to load milestone.' })
    return
  }
  if (!milestone) {
    response.status(404).json({ error: 'Hito no encontrado.' })
    return
  }

  // Check if already claimed (no-duplication rule)
  const { data: existingClaim, error: claimError } = await supabaseAdmin
    .from('user_franchise_milestone_claims')
    .select('id')
    .eq('user_id', userId)
    .eq('franchise_id', franchise_id)
    .eq('milestone_pct', milestone_pct)
    .maybeSingle()

  if (claimError) {
    console.error('Unable to verify milestone claim.', claimError)
    response.status(500).json({ error: 'Unable to verify milestone claim.' })
    return
  }
  if (existingClaim) {
    response.status(409).json({ error: 'Este hito ya fue reclamado.' })
    return
  }

  // Claim the milestone
  const { error: insertError } = await supabaseAdmin
    .from('user_franchise_milestone_claims')
    .insert({ user_id: userId, franchise_id, milestone_pct, claimed_at: new Date().toISOString() })

  if (insertError) {
    console.error('Unable to claim milestone.', insertError)
    response.status(500).json({ error: 'Unable to claim milestone.' })
    return
  }

  // Grant rewards (tickets/coins)
  if (milestone.reward_tickets > 0 || milestone.reward_coins > 0) {
    const { data: wallet, error: walletError } = await supabaseAdmin
      .from('wallets')
      .select('tickets, coins')
      .eq('user_id', userId)
      .maybeSingle()

    if (walletError) {
      console.error('Unable to load wallet.', walletError)
      response.status(500).json({ error: 'Unable to load wallet.' })
      return
    }
    if (!wallet) {
      response.status(404).json({ error: 'Wallet not found.' })
      return
    }

    const nextTickets = Math.min(100, Number(wallet.tickets) + milestone.reward_tickets)
    const nextCoins = Number(wallet.coins) + milestone.reward_coins

    const { error: updateError } = await supabaseAdmin
      .from('wallets')
      .update({ tickets: nextTickets, coins: nextCoins, updated_at: new Date().toISOString() })
      .eq('user_id', userId)

    if (updateError) {
      console.error('Unable to update wallet.', updateError)
      response.status(500).json({ error: 'Unable to update wallet.' })
      return
    }
  }

  // Grant title reward if configured
  if (milestone.title_item_id) {
    const { data: item, error: itemError } = await supabaseAdmin
      .from('profile_items')
      .select('id, item_type, is_active')
      .eq('id', milestone.title_item_id)
      .maybeSingle()

    if (!itemError && item && item.item_type === 'title' && item.is_active) {
      try {
        await supabaseAdmin
          .from('user_profile_items')
          .insert({ user_id: userId, item_id: milestone.title_item_id, acquired_via: 'earned' })
      } catch (grantError) {
        const err = grantError as { code?: string }
        if (err.code !== '23505') {
          console.error('Unable to grant title reward.', grantError)
        }
      }
    }
  }

  response.json({ claimed: true, franchise_id, milestone_pct })
})
