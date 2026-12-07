begin;

-- 1. Add configurable retention days to economy_settings
alter table public.economy_settings
  add column if not exists pull_history_retention_days integer not null default 30
  check (pull_history_retention_days between 1 and 365);

-- 2. Pull history table
create table if not exists public.pull_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  banner_id uuid references public.banners (id) on delete set null,
  banner_name text not null,
  pull_count integer not null check (pull_count >= 1),
  tickets_spent integer not null check (tickets_spent >= 0),
  rarity_counts jsonb not null default '{}'::jsonb,
  cards_snapshot jsonb not null default '[]'::jsonb,
  source text not null default 'site',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists idx_pull_history_user_created
  on public.pull_history (user_id, created_at desc);

alter table public.pull_history enable row level security;

drop policy if exists "Users can read their own unexpired pull history" on public.pull_history;
create policy "Users can read their own unexpired pull history"
  on public.pull_history
  for select
  to authenticated
  using (auth.uid() = user_id and expires_at > now());

-- 3. Update pull_banner_batch to persist pull_history snapshot & purge expired rows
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
        'pityTriggered', pulled_rec.pity_triggered
      )
    );

    pull_id := pulled_rec.pull_id;
    inventory_id := pulled_rec.inventory_id;
    card_id := pulled_rec.card_id;
    card_name := pulled_rec.card_name;
    card_rarity := pulled_rec.card_rarity;
    card_image_url := pulled_rec.card_image_url;
    pity_triggered := pulled_rec.pity_triggered;
    ssr_counter := pulled_rec.ssr_counter;
    ur_counter := pulled_rec.ur_counter;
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

revoke all on function public.pull_banner_batch(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.pull_banner_batch(uuid, text, integer) to service_role;

notify pgrst, 'reload schema';

commit;
