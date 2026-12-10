begin;

-- 1. Update pull_banner return type to include duplicate detection and ticket bonus
drop function if exists public.pull_banner_batch(uuid, text, integer);
drop function if exists public.pull_banner(uuid, text);

create or replace function public.pull_banner(p_user_id uuid, p_banner_slug text)
returns table (
  pull_id uuid,
  inventory_id uuid,
  card_id uuid,
  card_name text,
  card_rarity text,
  card_image_url text,
  pity_triggered text,
  sr_counter integer,
  ssr_counter integer,
  ur_counter integer,
  is_duplicate boolean,
  ticket_bonus integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  banner_row public.banners%rowtype;
  wallet_row public.wallets%rowtype;
  pity_row public.user_banner_pity%rowtype;
  v_scope_key text;
  next_sr integer;
  next_ssr integer;
  next_ur integer;
  new_sr integer;
  new_ssr integer;
  new_ur integer;
  has_ur_pool boolean := false;
  has_ssr_pool boolean := false;
  has_sr_pool boolean := false;
  base_common numeric := 0;
  base_rare numeric := 0;
  base_sr numeric := 0;
  base_ssr numeric := 0;
  base_ur numeric := 0;
  base_total numeric := 0;
  norm_common numeric := 0;
  norm_rare numeric := 0;
  norm_sr numeric := 0;
  norm_ssr numeric := 0;
  norm_ur numeric := 0;
  ur_boost numeric := 0;
  ssr_boost numeric := 0;
  sr_boost numeric := 0;
  eff_ur numeric := 0;
  eff_ssr numeric := 0;
  eff_sr numeric := 0;
  low_base_sum numeric := 0;
  remaining_prob numeric := 0;
  eff_common numeric := 0;
  eff_rare numeric := 0;
  effective_total numeric := 0;
  rate_draw numeric;
  selected_rarity text;
  trigger_tag text := null;
  selected_card_id uuid;
  selected_card public.cards%rowtype;
  pool_total numeric;
  pool_draw numeric;
  new_inventory_id uuid;
  new_pull_id uuid;
  is_dup boolean;
begin
  select * into banner_row
    from public.banners banner
   where banner.slug = p_banner_slug
     and banner.is_active
     and (banner.starts_at is null or banner.starts_at <= now())
     and (banner.ends_at is null or banner.ends_at > now())
    for update;
  if not found then
    raise exception 'Banner is not active.' using errcode = 'P0001';
  end if;

  select * into wallet_row
    from public.wallets
   where user_id = p_user_id
    for update;
  if not found then
    raise exception 'Ticket wallet does not exist.';
  end if;

  if wallet_row.tickets < banner_row.cost_tickets then
    raise exception 'Not enough tickets.' using errcode = 'P0001';
  end if;

  v_scope_key := case
    when banner_row.pity_scope = 'shared' then 'shared'
    else banner_row.id::text
  end;

  insert into public.user_banner_pity (user_id, scope_key, sr_counter, ssr_counter, ur_counter)
  values (p_user_id, v_scope_key, 0, 0, 0)
  on conflict (user_id, scope_key) do nothing;

  select * into pity_row
    from public.user_banner_pity
   where user_id = p_user_id
     and scope_key = v_scope_key
    for update;

  next_sr := pity_row.sr_counter + 1;
  next_ssr := pity_row.ssr_counter + 1;
  next_ur := pity_row.ur_counter + 1;

  -- Check active pool availability for SR, SSR and UR
  select exists (
           select 1
             from public.cards card
             left join public.banner_pool_cards pool
               on pool.card_id = card.id and pool.banner_id = banner_row.id
            where card.is_active
              and card.rarity = 'mythic'
              and (
                banner_row.kind = 'permanent'
                or banner_row.pool_mode = 'dynamic'
                or pool.card_id is not null
              )
          ),
          exists (
            select 1
              from public.cards card
              left join public.banner_pool_cards pool
                on pool.card_id = card.id and pool.banner_id = banner_row.id
             where card.is_active
               and card.rarity = 'legendary'
               and (
                 banner_row.kind = 'permanent'
                 or banner_row.pool_mode = 'dynamic'
                 or pool.card_id is not null
               )
          ),
          exists (
            select 1
              from public.cards card
              left join public.banner_pool_cards pool
                on pool.card_id = card.id and pool.banner_id = banner_row.id
             where card.is_active
               and card.rarity = 'epic'
               and (
                 banner_row.kind = 'permanent'
                 or banner_row.pool_mode = 'dynamic'
                 or pool.card_id is not null
               )
          )
    into has_ur_pool, has_ssr_pool, has_sr_pool;

  select coalesce(max(case when rate.rarity = 'common' then rate.rate else 0 end), 0),
         coalesce(max(case when rate.rarity = 'rare' then rate.rate else 0 end), 0),
         coalesce(max(case when rate.rarity = 'epic' then rate.rate else 0 end), 0),
         coalesce(max(case when rate.rarity = 'legendary' then rate.rate else 0 end), 0),
         coalesce(max(case when rate.rarity = 'mythic' then rate.rate else 0 end), 0)
    into base_common, base_rare, base_sr, base_ssr, base_ur
    from public.banner_rates rate
   where rate.banner_id = banner_row.id
     and rate.rate > 0
     and exists (
       select 1
         from public.cards card
         left join public.banner_pool_cards pool
           on pool.card_id = card.id and pool.banner_id = banner_row.id
        where card.is_active
          and card.rarity = rate.rarity
          and (
            banner_row.kind = 'permanent'
            or banner_row.pool_mode = 'dynamic'
            or pool.card_id is not null
          )
      );

  base_total := base_common + base_rare + base_sr + base_ssr + base_ur;
  if base_total <= 0 then
    raise exception 'Banner rarity rates are not configured.' using errcode = 'P0001';
  end if;

  -- Priority evaluation: UR -> SSR -> SR hard pity first, then soft pity boost + weighted draw
  if banner_row.pity_enabled and has_ur_pool and next_ur >= banner_row.ur_pity_threshold then
    selected_rarity := 'mythic';
    trigger_tag := 'ur_hard';
  elsif banner_row.pity_enabled and has_ssr_pool and next_ssr >= banner_row.ssr_pity_threshold then
    selected_rarity := 'legendary';
    trigger_tag := 'ssr_hard';
  elsif banner_row.pity_enabled and has_sr_pool and next_sr >= banner_row.sr_pity_threshold then
    selected_rarity := 'epic';
    trigger_tag := 'sr_hard';
  else
    norm_common := base_common / base_total;
    norm_rare := base_rare / base_total;
    norm_sr := base_sr / base_total;
    norm_ssr := base_ssr / base_total;
    norm_ur := base_ur / base_total;

    if banner_row.pity_enabled then
      if banner_row.ur_soft_pity_enabled and has_ur_pool
        and next_ur >= banner_row.ur_soft_start and banner_row.ur_soft_step > 0 then
        ur_boost := (next_ur - banner_row.ur_soft_start + 1) * banner_row.ur_soft_step;
      end if;
      if banner_row.ssr_soft_pity_enabled and has_ssr_pool
        and next_ssr >= banner_row.ssr_soft_start and banner_row.ssr_soft_step > 0 then
        ssr_boost := (next_ssr - banner_row.ssr_soft_start + 1) * banner_row.ssr_soft_step;
      end if;
      if banner_row.sr_soft_pity_enabled and has_sr_pool
        and next_sr >= banner_row.sr_soft_start and banner_row.sr_soft_step > 0 then
        sr_boost := (next_sr - banner_row.sr_soft_start + 1) * banner_row.sr_soft_step;
      end if;
    end if;

    if ur_boost > 0 or ssr_boost > 0 or sr_boost > 0 then
      eff_ur := case when has_ur_pool then least(0.99, norm_ur + ur_boost) else norm_ur end;
      eff_ssr := case
        when has_ssr_pool then least(greatest(0, 1.0 - eff_ur), norm_ssr + ssr_boost)
        else least(greatest(0, 1.0 - eff_ur), norm_ssr)
      end;
      eff_sr := case
        when has_sr_pool then least(greatest(0, 1.0 - eff_ur - eff_ssr), norm_sr + sr_boost)
        else least(greatest(0, 1.0 - eff_ur - eff_ssr), norm_sr)
      end;

      low_base_sum := norm_common + norm_rare;
      remaining_prob := greatest(0, 1.0 - eff_ur - eff_ssr - eff_sr);
      if low_base_sum > 0 then
        eff_common := remaining_prob * (norm_common / low_base_sum);
        eff_rare := remaining_prob * (norm_rare / low_base_sum);
      else
        eff_common := 0;
        eff_rare := 0;
      end if;
    else
      eff_common := norm_common;
      eff_rare := norm_rare;
      eff_sr := norm_sr;
      eff_ssr := norm_ssr;
      eff_ur := norm_ur;
    end if;

    effective_total := eff_common + eff_rare + eff_sr + eff_ssr + eff_ur;
    rate_draw := random() * effective_total;

    if rate_draw < eff_common and eff_common > 0 then
      selected_rarity := 'common';
    elsif rate_draw < (eff_common + eff_rare) and eff_rare > 0 then
      selected_rarity := 'rare';
    elsif rate_draw < (eff_common + eff_rare + eff_sr) and eff_sr > 0 then
      selected_rarity := 'epic';
      if sr_boost > 0 then trigger_tag := 'sr_soft'; end if;
    elsif rate_draw < (eff_common + eff_rare + eff_sr + eff_ssr) and eff_ssr > 0 then
      selected_rarity := 'legendary';
      if ssr_boost > 0 then trigger_tag := 'ssr_soft'; end if;
    else
      selected_rarity := case
        when eff_ur > 0 then 'mythic'
        when eff_ssr > 0 then 'legendary'
        when eff_sr > 0 then 'epic'
        when eff_rare > 0 then 'rare'
        else 'common'
      end;
      if selected_rarity = 'mythic' and ur_boost > 0 then trigger_tag := 'ur_soft';
      elsif selected_rarity = 'legendary' and ssr_boost > 0 then trigger_tag := 'ssr_soft';
      elsif selected_rarity = 'epic' and sr_boost > 0 then trigger_tag := 'sr_soft';
      end if;
    end if;
  end if;

  select coalesce(sum(coalesce(pool.weight, 1)), 0) into pool_total
    from public.cards card
    left join public.banner_pool_cards pool
      on pool.card_id = card.id and pool.banner_id = banner_row.id
   where card.is_active
     and card.rarity = selected_rarity
     and (
       banner_row.kind = 'permanent'
       or banner_row.pool_mode = 'dynamic'
       or pool.card_id is not null
     );
  if pool_total <= 0 then
    raise exception 'No active cards match the selected banner rarity.' using errcode = 'P0001';
  end if;

  pool_draw := random() * pool_total;
  select candidates.card_id into selected_card_id
    from (
      select card.id as card_id,
             sum(coalesce(pool.weight, 1)) over (order by card.id) as cumulative_weight
        from public.cards card
        left join public.banner_pool_cards pool
          on pool.card_id = card.id and pool.banner_id = banner_row.id
       where card.is_active
         and card.rarity = selected_rarity
         and (
           banner_row.kind = 'permanent'
           or banner_row.pool_mode = 'dynamic'
           or pool.card_id is not null
         )
    ) candidates
   where candidates.cumulative_weight >= pool_draw
   order by candidates.cumulative_weight
   limit 1;
  select * into selected_card from public.cards where id = selected_card_id;

  -- Check if this card is a duplicate (already owned by user before this pull)
  select exists (
    select 1
      from public.user_cards
     where user_id = p_user_id
       and user_cards.card_id = selected_card.id
  ) into is_dup;

  -- Update SR, SSR & UR counters
  if selected_card.rarity = 'mythic' then
    new_ur := 0;
    new_ssr := case
      when banner_row.reset_ssr_on_ur or banner_row.reset_lower_pities_on_higher_drop then 0
      else next_ssr
    end;
    new_sr := case
      when banner_row.reset_lower_pities_on_higher_drop then 0
      else next_sr
    end;
  elsif selected_card.rarity = 'legendary' then
    new_ur := next_ur;
    new_ssr := 0;
    new_sr := case
      when banner_row.reset_lower_pities_on_higher_drop then 0
      else next_sr
    end;
  elsif selected_card.rarity = 'epic' then
    new_ur := next_ur;
    new_ssr := next_ssr;
    new_sr := 0;
  else
    new_ur := next_ur;
    new_ssr := next_ssr;
    new_sr := next_sr;
  end if;

  update public.user_banner_pity
     set sr_counter = new_sr,
         ssr_counter = new_ssr,
         ur_counter = new_ur,
         updated_at = now()
   where user_id = p_user_id
     and scope_key = v_scope_key;

  update public.wallets
     set tickets = tickets - banner_row.cost_tickets,
         updated_at = now()
   where user_id = p_user_id;

  insert into public.user_cards (user_id, card_id, acquired_via)
  values (p_user_id, selected_card.id, 'banner')
  returning id into new_inventory_id;

  insert into public.banner_pulls (user_id, banner_id, user_card_id)
  values (p_user_id, banner_row.id, new_inventory_id)
  returning id into new_pull_id;

  -- Credit ticket bonus if duplicate
  if is_dup then
    update public.wallets
       set tickets = tickets + 1,
           updated_at = now()
     where user_id = p_user_id;
  end if;

  pull_id := new_pull_id;
  inventory_id := new_inventory_id;
  card_id := selected_card.id;
  card_name := selected_card.name;
  card_rarity := selected_card.rarity;
  card_image_url := selected_card.image_url;
  pity_triggered := trigger_tag;
  sr_counter := new_sr;
  ssr_counter := new_ssr;
  ur_counter := new_ur;
  is_duplicate := is_dup;
  ticket_bonus := case when is_dup then 1 else 0 end;
  return next;
end;
$$;

create or replace function public.pull_banner_batch(
  p_user_id uuid,
  p_banner_slug text,
  p_count integer
)
returns table (
  pull_id uuid,
  inventory_id uuid,
  card_id uuid,
  card_name text,
  card_rarity text,
  card_image_url text,
  pity_triggered text,
  sr_counter integer,
  ssr_counter integer,
  ur_counter integer,
  is_duplicate boolean,
  ticket_bonus integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  banner_row public.banners%rowtype;
  wallet_row public.wallets%rowtype;
  retention_days integer := 30;
  pull_number integer;
  pulled_rec record;
  card_series text;
  snapshot_items jsonb := '[]'::jsonb;
  c_count integer := 0;
  r_count integer := 0;
  sr_count integer := 0;
  ssr_count integer := 0;
  ur_count integer := 0;
  now_value timestamptz := now();
  total_bonus integer := 0;
begin
  if p_count is null or p_count < 1 or p_count > 10 then
    raise exception 'Banner pull quantity must be between 1 and 10.';
  end if;

  select * into banner_row
    from public.banners banner
   where banner.slug = p_banner_slug
     and banner.is_active
     and (banner.starts_at is null or banner.starts_at <= now_value)
     and (banner.ends_at is null or banner.ends_at > now_value);
  if not found then
    raise exception 'Banner is not active.' using errcode = 'P0001';
  end if;

  select * into wallet_row
    from public.wallets
   where user_id = p_user_id
    for update;
  if not found then
    raise exception 'Ticket wallet does not exist.';
  end if;

  if wallet_row.tickets < banner_row.cost_tickets * p_count then
    raise exception 'Not enough tickets.' using errcode = 'P0001';
  end if;

  select coalesce(econ.pull_history_retention_days, 30)
    into retention_days
    from public.economy_settings econ
   where econ.id = 1;
  retention_days := greatest(1, least(365, coalesce(retention_days, 30)));

  for pull_number in 1..p_count loop
    select * into pulled_rec
      from public.pull_banner(p_user_id, p_banner_slug)
      limit 1;

    total_bonus := total_bonus + coalesce(pulled_rec.ticket_bonus, 0);

    select coalesce(card.series_name, '')
      into card_series
      from public.cards card
     where card.id = pulled_rec.card_id;

    if pulled_rec.card_rarity = 'mythic' then
      ur_count := ur_count + 1;
    elsif pulled_rec.card_rarity = 'legendary' then
      ssr_count := ssr_count + 1;
    elsif pulled_rec.card_rarity = 'epic' then
      sr_count := sr_count + 1;
    elsif pulled_rec.card_rarity = 'rare' then
      r_count := r_count + 1;
    else
      c_count := c_count + 1;
    end if;

    snapshot_items := snapshot_items || jsonb_build_array(
      jsonb_build_object(
        'cardId', pulled_rec.card_id,
        'inventoryId', pulled_rec.inventory_id,
        'name', pulled_rec.card_name,
        'seriesName', coalesce(card_series, ''),
        'rarity', pulled_rec.card_rarity,
        'imageUrl', pulled_rec.card_image_url,
        'pityTriggered', pulled_rec.pity_triggered,
        'isDuplicate', pulled_rec.is_duplicate,
        'ticketBonus', pulled_rec.ticket_bonus
      )
    );

    pull_id := pulled_rec.pull_id;
    inventory_id := pulled_rec.inventory_id;
    card_id := pulled_rec.card_id;
    card_name := pulled_rec.card_name;
    card_rarity := pulled_rec.card_rarity;
    card_image_url := pulled_rec.card_image_url;
    pity_triggered := pulled_rec.pity_triggered;
    sr_counter := pulled_rec.sr_counter;
    ssr_counter := pulled_rec.ssr_counter;
    ur_counter := pulled_rec.ur_counter;
    is_duplicate := pulled_rec.is_duplicate;
    ticket_bonus := pulled_rec.ticket_bonus;
    return next;
  end loop;

  delete from public.pull_history
   where user_id = p_user_id
     and expires_at <= now_value;

  insert into public.pull_history (
    user_id,
    banner_id,
    banner_name,
    pull_count,
    tickets_spent,
    rarity_counts,
    cards_snapshot,
    source,
    created_at,
    expires_at
  )
  values (
    p_user_id,
    banner_row.id,
    banner_row.name,
    p_count,
    banner_row.cost_tickets * p_count,
    jsonb_build_object(
      'mythic', ur_count,
      'legendary', ssr_count,
      'epic', sr_count,
      'rare', r_count,
      'common', c_count
    ),
    snapshot_items,
    'site',
    now_value,
    now_value + make_interval(days => retention_days)
  );
end;
$$;

revoke all on function public.pull_banner(uuid, text) from public, anon, authenticated;
grant execute on function public.pull_banner(uuid, text) to service_role;
revoke all on function public.pull_banner_batch(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.pull_banner_batch(uuid, text, integer) to service_role;

notify pgrst, 'reload schema';

commit;
