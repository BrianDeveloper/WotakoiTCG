begin;

-- 1. Extend banners with configurable pity settings
alter table public.banners
  add column if not exists pity_enabled boolean not null default true,
  add column if not exists ssr_pity_threshold integer not null default 50,
  add column if not exists ur_pity_threshold integer not null default 100,
  add column if not exists soft_pity_enabled boolean not null default true,
  add column if not exists ssr_soft_start integer not null default 35,
  add column if not exists ssr_soft_step numeric not null default 0.02,
  add column if not exists ur_soft_start integer not null default 75,
  add column if not exists ur_soft_step numeric not null default 0.01,
  add column if not exists reset_ssr_on_ur boolean not null default true,
  add column if not exists pity_scope text not null default 'per_banner';

alter table public.banners
  drop constraint if exists banners_pity_ssr_threshold_check,
  drop constraint if exists banners_pity_ur_threshold_check,
  drop constraint if exists banners_pity_ssr_soft_start_check,
  drop constraint if exists banners_pity_ur_soft_start_check,
  drop constraint if exists banners_pity_ssr_soft_step_check,
  drop constraint if exists banners_pity_ur_soft_step_check,
  drop constraint if exists banners_pity_scope_check,
  drop constraint if exists banners_pity_ssr_soft_coherence_check,
  drop constraint if exists banners_pity_ur_soft_coherence_check;

alter table public.banners
  add constraint banners_pity_ssr_threshold_check check (ssr_pity_threshold between 1 and 1000),
  add constraint banners_pity_ur_threshold_check check (ur_pity_threshold between 1 and 2000),
  add constraint banners_pity_ssr_soft_start_check check (ssr_soft_start between 1 and 1000),
  add constraint banners_pity_ur_soft_start_check check (ur_soft_start between 1 and 2000),
  add constraint banners_pity_ssr_soft_step_check check (ssr_soft_step >= 0 and ssr_soft_step <= 1),
  add constraint banners_pity_ur_soft_step_check check (ur_soft_step >= 0 and ur_soft_step <= 1),
  add constraint banners_pity_scope_check check (pity_scope in ('per_banner', 'shared')),
  add constraint banners_pity_ssr_soft_coherence_check check (not soft_pity_enabled or ssr_soft_start <= ssr_pity_threshold),
  add constraint banners_pity_ur_soft_coherence_check check (not soft_pity_enabled or ur_soft_start <= ur_pity_threshold);

-- 2. User pity progress table (scoped per banner or shared)
create table if not exists public.user_banner_pity (
  user_id uuid not null references auth.users (id) on delete cascade,
  scope_key text not null,
  ssr_counter integer not null default 0 check (ssr_counter >= 0),
  ur_counter integer not null default 0 check (ur_counter >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, scope_key)
);

alter table public.user_banner_pity enable row level security;

drop policy if exists "Users can read their own pity counters" on public.user_banner_pity;
create policy "Users can read their own pity counters"
  on public.user_banner_pity
  for select
  to authenticated
  using (auth.uid() = user_id);

-- 3. Update pull_banner and pull_banner_batch with sequential hard & soft pity resolution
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
  ssr_counter integer,
  ur_counter integer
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
  next_ssr integer;
  next_ur integer;
  new_ssr integer;
  new_ur integer;
  has_ur_pool boolean := false;
  has_ssr_pool boolean := false;
  base_common numeric := 0;
  base_rare numeric := 0;
  base_epic numeric := 0;
  base_ssr numeric := 0;
  base_ur numeric := 0;
  base_total numeric := 0;
  norm_common numeric := 0;
  norm_rare numeric := 0;
  norm_epic numeric := 0;
  norm_ssr numeric := 0;
  norm_ur numeric := 0;
  ur_boost numeric := 0;
  ssr_boost numeric := 0;
  eff_ur numeric := 0;
  eff_ssr numeric := 0;
  other_base_sum numeric := 0;
  remaining_prob numeric := 0;
  eff_common numeric := 0;
  eff_rare numeric := 0;
  eff_epic numeric := 0;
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

  insert into public.user_banner_pity (user_id, scope_key, ssr_counter, ur_counter)
  values (p_user_id, v_scope_key, 0, 0)
  on conflict (user_id, scope_key) do nothing;

  select * into pity_row
    from public.user_banner_pity
   where user_id = p_user_id
     and scope_key = v_scope_key
   for update;

  next_ssr := pity_row.ssr_counter + 1;
  next_ur := pity_row.ur_counter + 1;

  -- Check eligible high-rarity cards in the active pool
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
         )
    into has_ur_pool, has_ssr_pool;

  -- Load base rates filtered by active rarities present in pool
  select coalesce(max(case when rate.rarity = 'common' then rate.rate else 0 end), 0),
         coalesce(max(case when rate.rarity = 'rare' then rate.rate else 0 end), 0),
         coalesce(max(case when rate.rarity = 'epic' then rate.rate else 0 end), 0),
         coalesce(max(case when rate.rarity = 'legendary' then rate.rate else 0 end), 0),
         coalesce(max(case when rate.rarity = 'mythic' then rate.rate else 0 end), 0)
    into base_common, base_rare, base_epic, base_ssr, base_ur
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

  base_total := base_common + base_rare + base_epic + base_ssr + base_ur;
  if base_total <= 0 then
    raise exception 'Banner rarity rates are not configured.' using errcode = 'P0001';
  end if;

  if banner_row.pity_enabled and next_ur >= banner_row.ur_pity_threshold and has_ur_pool then
    selected_rarity := 'mythic';
    trigger_tag := 'ur_hard';
  elsif banner_row.pity_enabled and next_ssr >= banner_row.ssr_pity_threshold and has_ssr_pool then
    selected_rarity := 'legendary';
    trigger_tag := 'ssr_hard';
  else
    norm_common := base_common / base_total;
    norm_rare := base_rare / base_total;
    norm_epic := base_epic / base_total;
    norm_ssr := base_ssr / base_total;
    norm_ur := base_ur / base_total;

    if banner_row.pity_enabled and banner_row.soft_pity_enabled then
      if has_ur_pool and next_ur >= banner_row.ur_soft_start and banner_row.ur_soft_step > 0 then
        ur_boost := (next_ur - banner_row.ur_soft_start + 1) * banner_row.ur_soft_step;
      end if;
      if has_ssr_pool and next_ssr >= banner_row.ssr_soft_start and banner_row.ssr_soft_step > 0 then
        ssr_boost := (next_ssr - banner_row.ssr_soft_start + 1) * banner_row.ssr_soft_step;
      end if;
    end if;

    if ur_boost > 0 or ssr_boost > 0 then
      trigger_tag := 'soft';
      eff_ur := case when has_ur_pool then least(0.99, norm_ur + ur_boost) else norm_ur end;
      eff_ssr := case when has_ssr_pool then least(greatest(0, 1.0 - eff_ur), norm_ssr + ssr_boost) else norm_ssr end;
      other_base_sum := norm_common + norm_rare + norm_epic;
      remaining_prob := greatest(0, 1.0 - eff_ur - eff_ssr);

      if other_base_sum > 0 then
        eff_common := remaining_prob * (norm_common / other_base_sum);
        eff_rare := remaining_prob * (norm_rare / other_base_sum);
        eff_epic := remaining_prob * (norm_epic / other_base_sum);
      else
        eff_common := 0;
        eff_rare := 0;
        eff_epic := 0;
      end if;
    else
      eff_common := norm_common;
      eff_rare := norm_rare;
      eff_epic := norm_epic;
      eff_ssr := norm_ssr;
      eff_ur := norm_ur;
    end if;

    effective_total := eff_common + eff_rare + eff_epic + eff_ssr + eff_ur;
    rate_draw := random() * effective_total;

    if rate_draw < eff_common and eff_common > 0 then
      selected_rarity := 'common';
    elsif rate_draw < (eff_common + eff_rare) and eff_rare > 0 then
      selected_rarity := 'rare';
    elsif rate_draw < (eff_common + eff_rare + eff_epic) and eff_epic > 0 then
      selected_rarity := 'epic';
    elsif rate_draw < (eff_common + eff_rare + eff_epic + eff_ssr) and eff_ssr > 0 then
      selected_rarity := 'legendary';
    else
      selected_rarity := case
        when eff_ur > 0 then 'mythic'
        when eff_ssr > 0 then 'legendary'
        when eff_epic > 0 then 'epic'
        when eff_rare > 0 then 'rare'
        else 'common'
      end;
    end if;

    if selected_rarity not in ('legendary', 'mythic') then
      trigger_tag := null;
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

  -- Update pity counters based on obtained rarity
  if selected_card.rarity = 'mythic' then
    new_ur := 0;
    new_ssr := case when banner_row.reset_ssr_on_ur then 0 else next_ssr end;
  elsif selected_card.rarity = 'legendary' then
    new_ur := next_ur;
    new_ssr := 0;
  else
    new_ur := next_ur;
    new_ssr := next_ssr;
  end if;

  update public.user_banner_pity
     set ssr_counter = new_ssr,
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

  pull_id := new_pull_id;
  inventory_id := new_inventory_id;
  card_id := selected_card.id;
  card_name := selected_card.name;
  card_rarity := selected_card.rarity;
  card_image_url := selected_card.image_url;
  pity_triggered := trigger_tag;
  ssr_counter := new_ssr;
  ur_counter := new_ur;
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
  ssr_counter integer,
  ur_counter integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  banner_row public.banners%rowtype;
  wallet_row public.wallets%rowtype;
  pull_number integer;
begin
  if p_count is null or p_count < 1 or p_count > 10 then
    raise exception 'Banner pull quantity must be between 1 and 10.';
  end if;

  select * into banner_row
    from public.banners banner
   where banner.slug = p_banner_slug
     and banner.is_active
     and (banner.starts_at is null or banner.starts_at <= now())
     and (banner.ends_at is null or banner.ends_at > now());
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

  for pull_number in 1..p_count loop
    return query
      select pulled.pull_id,
             pulled.inventory_id,
             pulled.card_id,
             pulled.card_name,
             pulled.card_rarity,
             pulled.card_image_url,
             pulled.pity_triggered,
             pulled.ssr_counter,
             pulled.ur_counter
        from public.pull_banner(p_user_id, p_banner_slug) as pulled;
  end loop;
end;
$$;

-- 4. Update admin_save_permanent_banner and admin_save_limited_banner to persist pity settings
drop function if exists public.admin_save_permanent_banner(
  text, text, text, boolean, integer, integer, jsonb
);

create or replace function public.admin_save_permanent_banner(
  p_name text,
  p_description text,
  p_background_url text,
  p_is_active boolean,
  p_cost_tickets integer,
  p_daily_pull_limit integer,
  p_rates jsonb,
  p_pity jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  permanent_banner_id uuid;
  v_pity_enabled boolean := coalesce((p_pity->>'pity_enabled')::boolean, true);
  v_ssr_threshold integer := coalesce((p_pity->>'ssr_pity_threshold')::integer, 50);
  v_ur_threshold integer := coalesce((p_pity->>'ur_pity_threshold')::integer, 100);
  v_soft_enabled boolean := coalesce((p_pity->>'soft_pity_enabled')::boolean, true);
  v_ssr_soft_start integer := coalesce((p_pity->>'ssr_soft_start')::integer, 35);
  v_ssr_soft_step numeric := coalesce((p_pity->>'ssr_soft_step')::numeric, 0.02);
  v_ur_soft_start integer := coalesce((p_pity->>'ur_soft_start')::integer, 75);
  v_ur_soft_step numeric := coalesce((p_pity->>'ur_soft_step')::numeric, 0.01);
  v_reset_ssr_on_ur boolean := coalesce((p_pity->>'reset_ssr_on_ur')::boolean, true);
  v_pity_scope text := coalesce(nullif(p_pity->>'pity_scope', ''), 'per_banner');
begin
  if p_name is null or length(btrim(p_name)) = 0 or length(p_name) > 100 then
    raise exception 'Invalid permanent banner name.';
  end if;
  if p_description is null or length(p_description) > 1000 then
    raise exception 'Invalid permanent banner description.';
  end if;
  if p_is_active is null then
    raise exception 'Permanent banner active state is required.';
  end if;
  if p_cost_tickets is null or p_cost_tickets < 1 or p_cost_tickets > 100 then
    raise exception 'Invalid permanent banner ticket cost.';
  end if;
  if p_daily_pull_limit is null or p_daily_pull_limit < 1 or p_daily_pull_limit > 10 then
    raise exception 'Invalid permanent banner daily pull limit.';
  end if;
  if p_rates is null or jsonb_typeof(p_rates) <> 'array' then
    raise exception 'Banner rates must be an array.';
  end if;
  if exists (
    select rate_entry.value->>'rarity'
      from jsonb_array_elements(p_rates) as rate_entry(value)
     group by rate_entry.value->>'rarity'
    having count(*) > 1
  ) then
    raise exception 'Banner rates contain duplicate rarities.';
  end if;
  if v_ssr_threshold < 1 or v_ssr_threshold > 1000 or v_ur_threshold < 1 or v_ur_threshold > 2000 then
    raise exception 'Los umbrales de pity deben ser positivos.' using errcode = 'P0001';
  end if;
  if v_soft_enabled and (v_ssr_soft_start < 1 or v_ssr_soft_start > v_ssr_threshold or v_ur_soft_start < 1 or v_ur_soft_start > v_ur_threshold) then
    raise exception 'El inicio del soft pity debe estar entre 1 y el umbral duro correspondiente.' using errcode = 'P0001';
  end if;
  if v_ssr_soft_step < 0 or v_ssr_soft_step > 1 or v_ur_soft_step < 0 or v_ur_soft_step > 1 then
    raise exception 'Los incrementos de soft pity deben estar entre 0 y 1.' using errcode = 'P0001';
  end if;
  if v_pity_scope not in ('per_banner', 'shared') then
    raise exception 'Ámbito de pity inválido.' using errcode = 'P0001';
  end if;

  update public.banners
     set name = btrim(p_name),
         description = p_description,
         background_url = nullif(btrim(coalesce(p_background_url, '')), ''),
         is_active = p_is_active,
         cost_tickets = p_cost_tickets,
         daily_pull_limit = p_daily_pull_limit,
         pity_enabled = v_pity_enabled,
         ssr_pity_threshold = v_ssr_threshold,
         ur_pity_threshold = v_ur_threshold,
         soft_pity_enabled = v_soft_enabled,
         ssr_soft_start = v_ssr_soft_start,
         ssr_soft_step = v_ssr_soft_step,
         ur_soft_start = v_ur_soft_start,
         ur_soft_step = v_ur_soft_step,
         reset_ssr_on_ur = v_reset_ssr_on_ur,
         pity_scope = v_pity_scope,
         updated_at = now()
   where kind = 'permanent'
   returning id into permanent_banner_id;

  if permanent_banner_id is null then
    raise exception 'Permanent banner not found.';
  end if;

  delete from public.banner_rates where banner_id = permanent_banner_id;
  insert into public.banner_rates (banner_id, rarity, rate)
  select permanent_banner_id, rate_entry.value->>'rarity', (rate_entry.value->>'rate')::numeric
    from jsonb_array_elements(p_rates) as rate_entry(value)
   where (rate_entry.value->>'rate')::numeric > 0;

  if not exists (
    select 1 from public.banner_rates
     where banner_id = permanent_banner_id and rate > 0
  ) then
    raise exception 'Configure at least one positive rarity rate.';
  end if;
  if exists (
    select 1
      from public.banner_rates rate
     where rate.banner_id = permanent_banner_id
       and rate.rate > 0
       and not exists (
         select 1
           from public.cards card
          where card.is_active and card.rarity = rate.rarity
       )
  ) then
    raise exception 'Every enabled rarity rate must have at least one active card.';
  end if;

  return permanent_banner_id;
end;
$$;

drop function if exists public.admin_save_limited_banner(
  uuid, text, text, text, text, text, boolean, timestamptz, timestamptz,
  integer, integer, jsonb, uuid[], uuid[]
);

create or replace function public.admin_save_limited_banner(
  p_banner_id uuid,
  p_slug text,
  p_name text,
  p_description text,
  p_background_url text,
  p_pool_mode text,
  p_is_active boolean,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_cost_tickets integer,
  p_daily_pull_limit integer,
  p_rates jsonb,
  p_featured_card_ids uuid[],
  p_pool_card_ids uuid[],
  p_pity jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  saved_banner_id uuid;
  v_pity_enabled boolean := coalesce((p_pity->>'pity_enabled')::boolean, true);
  v_ssr_threshold integer := coalesce((p_pity->>'ssr_pity_threshold')::integer, 50);
  v_ur_threshold integer := coalesce((p_pity->>'ur_pity_threshold')::integer, 100);
  v_soft_enabled boolean := coalesce((p_pity->>'soft_pity_enabled')::boolean, true);
  v_ssr_soft_start integer := coalesce((p_pity->>'ssr_soft_start')::integer, 35);
  v_ssr_soft_step numeric := coalesce((p_pity->>'ssr_soft_step')::numeric, 0.02);
  v_ur_soft_start integer := coalesce((p_pity->>'ur_soft_start')::integer, 75);
  v_ur_soft_step numeric := coalesce((p_pity->>'ur_soft_step')::numeric, 0.01);
  v_reset_ssr_on_ur boolean := coalesce((p_pity->>'reset_ssr_on_ur')::boolean, true);
  v_pity_scope text := coalesce(nullif(p_pity->>'pity_scope', ''), 'per_banner');
begin
  if p_pool_mode not in ('dynamic', 'selected') then
    raise exception 'Invalid banner pool mode.';
  end if;
  if p_rates is null or jsonb_typeof(p_rates) <> 'array' then
    raise exception 'Banner rates must be an array.';
  end if;
  if exists (
    select rate_entry.value->>'rarity'
      from jsonb_array_elements(p_rates) as rate_entry(value)
     group by rate_entry.value->>'rarity'
    having count(*) > 1
  ) then
    raise exception 'Banner rates contain duplicate rarities.';
  end if;
  if exists (
    select 1
      from unnest(coalesce(p_featured_card_ids, '{}'::uuid[])) as selected(card_id)
      left join public.cards card on card.id = selected.card_id
     where card.id is null or not card.is_active
  ) or exists (
    select 1
      from unnest(coalesce(p_pool_card_ids, '{}'::uuid[])) as selected(card_id)
      left join public.cards card on card.id = selected.card_id
     where card.id is null or not card.is_active
  ) then
    raise exception 'Banner cards must exist and be active.';
  end if;
  if p_pool_mode = 'selected' and cardinality(coalesce(p_pool_card_ids, '{}'::uuid[])) = 0 then
    raise exception 'A selected banner pool must contain at least one card.';
  end if;
  if v_ssr_threshold < 1 or v_ssr_threshold > 1000 or v_ur_threshold < 1 or v_ur_threshold > 2000 then
    raise exception 'Los umbrales de pity deben ser positivos.' using errcode = 'P0001';
  end if;
  if v_soft_enabled and (v_ssr_soft_start < 1 or v_ssr_soft_start > v_ssr_threshold or v_ur_soft_start < 1 or v_ur_soft_start > v_ur_threshold) then
    raise exception 'El inicio del soft pity debe estar entre 1 y el umbral duro correspondiente.' using errcode = 'P0001';
  end if;
  if v_ssr_soft_step < 0 or v_ssr_soft_step > 1 or v_ur_soft_step < 0 or v_ur_soft_step > 1 then
    raise exception 'Los incrementos de soft pity deben estar entre 0 y 1.' using errcode = 'P0001';
  end if;
  if v_pity_scope not in ('per_banner', 'shared') then
    raise exception 'Ámbito de pity inválido.' using errcode = 'P0001';
  end if;

  if p_banner_id is null then
    insert into public.banners (
      slug, name, kind, description, background_url, pool_mode, is_active,
      starts_at, ends_at, cost_tickets, daily_pull_limit,
      pity_enabled, ssr_pity_threshold, ur_pity_threshold,
      soft_pity_enabled, ssr_soft_start, ssr_soft_step,
      ur_soft_start, ur_soft_step, reset_ssr_on_ur, pity_scope
    )
    values (
      p_slug, p_name, 'limited', p_description, p_background_url, p_pool_mode, p_is_active,
      p_starts_at, p_ends_at, p_cost_tickets, p_daily_pull_limit,
      v_pity_enabled, v_ssr_threshold, v_ur_threshold,
      v_soft_enabled, v_ssr_soft_start, v_ssr_soft_step,
      v_ur_soft_start, v_ur_soft_step, v_reset_ssr_on_ur, v_pity_scope
    )
    returning id into saved_banner_id;
  else
    update public.banners
       set slug = p_slug,
           name = p_name,
           description = p_description,
           background_url = p_background_url,
           pool_mode = p_pool_mode,
           is_active = p_is_active,
           starts_at = p_starts_at,
           ends_at = p_ends_at,
           cost_tickets = p_cost_tickets,
           daily_pull_limit = p_daily_pull_limit,
           pity_enabled = v_pity_enabled,
           ssr_pity_threshold = v_ssr_threshold,
           ur_pity_threshold = v_ur_threshold,
           soft_pity_enabled = v_soft_enabled,
           ssr_soft_start = v_ssr_soft_start,
           ssr_soft_step = v_ssr_soft_step,
           ur_soft_start = v_ur_soft_start,
           ur_soft_step = v_ur_soft_step,
           reset_ssr_on_ur = v_reset_ssr_on_ur,
           pity_scope = v_pity_scope,
           updated_at = now()
     where id = p_banner_id and kind = 'limited'
     returning id into saved_banner_id;
    if saved_banner_id is null then
      raise exception 'Limited banner not found.';
    end if;
  end if;

  delete from public.banner_rates where banner_id = saved_banner_id;
  insert into public.banner_rates (banner_id, rarity, rate)
  select saved_banner_id, rate_entry.value->>'rarity', (rate_entry.value->>'rate')::numeric
    from jsonb_array_elements(p_rates) as rate_entry(value)
   where (rate_entry.value->>'rate')::numeric > 0;

  delete from public.banner_featured_cards where banner_id = saved_banner_id;
  insert into public.banner_featured_cards (banner_id, card_id, display_order)
  select saved_banner_id, selected.card_id, (selected.position - 1)::smallint
    from unnest(coalesce(p_featured_card_ids, '{}'::uuid[])) with ordinality
      as selected(card_id, position);

  delete from public.banner_pool_cards where banner_id = saved_banner_id;
  if p_pool_mode = 'selected' then
    insert into public.banner_pool_cards (banner_id, card_id)
    select saved_banner_id, selected.card_id
      from unnest(coalesce(p_pool_card_ids, '{}'::uuid[])) as selected(card_id);
  end if;

  if not exists (
    select 1 from public.banner_rates
     where banner_id = saved_banner_id and rate > 0
  ) then
    raise exception 'Configure at least one positive rarity rate.';
  end if;
  if exists (
    select 1
      from public.banner_rates rate
     where rate.banner_id = saved_banner_id
       and rate.rate > 0
       and not exists (
         select 1
           from public.cards card
          where card.is_active
            and card.rarity = rate.rarity
            and (
              p_pool_mode = 'dynamic'
              or exists (
                select 1
                  from public.banner_pool_cards pool
                 where pool.banner_id = saved_banner_id
                   and pool.card_id = card.id
              )
            )
       )
  ) then
    raise exception 'Every enabled rarity rate must have an eligible card in the banner pool.';
  end if;

  return saved_banner_id;
end;
$$;

revoke all on function public.pull_banner(uuid, text) from public, anon, authenticated;
grant execute on function public.pull_banner(uuid, text) to service_role;

revoke all on function public.pull_banner_batch(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.pull_banner_batch(uuid, text, integer) to service_role;

revoke all on function public.admin_save_permanent_banner(
  text, text, text, boolean, integer, integer, jsonb, jsonb
) from public, anon, authenticated;
grant execute on function public.admin_save_permanent_banner(
  text, text, text, boolean, integer, integer, jsonb, jsonb
) to service_role;

revoke all on function public.admin_save_limited_banner(
  uuid, text, text, text, text, text, boolean, timestamptz, timestamptz,
  integer, integer, jsonb, uuid[], uuid[], jsonb
) from public, anon, authenticated;
grant execute on function public.admin_save_limited_banner(
  uuid, text, text, text, text, text, boolean, timestamptz, timestamptz,
  integer, integer, jsonb, uuid[], uuid[], jsonb
) to service_role;

notify pgrst, 'reload schema';

commit;
