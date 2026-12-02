-- Wotakoi TCG baseline schema.
-- Apply only to a new/verified database. This file intentionally excludes
-- retired pack-opening and roleplay systems.

begin;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  handle text not null unique check (handle ~ '^[A-Za-z0-9_]{3,24}$'),
  display_name text not null check (char_length(display_name) between 1 and 48),
  about_me text not null default '' check (char_length(about_me) <= 500),
  avatar_url text,
  banner_url text,
  top_card_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.user_roles (
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('admin', 'moderator')),
  created_at timestamptz not null default now(),
  primary key (user_id, role)
);

create table public.cards (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  name text not null check (char_length(name) between 1 and 100),
  series_name text not null,
  description text not null default '',
  image_url text,
  rarity text not null check (rarity in ('common', 'rare', 'epic', 'legendary', 'mythic')),
  is_active boolean not null default true,
  is_untradeable boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles
  add constraint profiles_top_card_id_fkey
  foreign key (top_card_id) references public.cards (id) on delete set null;

create index cards_active_rarity_idx on public.cards (rarity) where is_active;
create index cards_series_name_idx on public.cards (series_name);

create table public.user_cards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  card_id uuid not null references public.cards (id) on delete restrict,
  acquired_via text not null check (
    acquired_via in ('banner', 'admin_grant', 'trade', 'market', 'event', 'gift')
  ),
  is_favorite boolean not null default false,
  acquired_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index user_cards_owner_idx on public.user_cards (user_id, acquired_at desc);
create index user_cards_card_idx on public.user_cards (card_id);

create table public.wallets (
  user_id uuid primary key references auth.users (id) on delete cascade,
  tickets integer not null default 0 check (tickets between 0 and 100),
  coins bigint not null default 0 check (coins >= 0),
  event_tokens integer not null default 0 check (event_tokens >= 0),
  updated_at timestamptz not null default now()
);

create table public.ticket_regeneration_state (
  user_id uuid primary key references auth.users (id) on delete cascade,
  pending_tickets integer not null default 0 check (pending_tickets between 0 and 3),
  last_generated_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.ticket_claims (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  claim_type text not null check (claim_type in ('drop', 'daily_gift')),
  claimed_at timestamptz not null default now(),
  claim_day date not null default ((now() at time zone 'utc')::date),
  tickets_granted integer not null check (tickets_granted > 0)
);

create unique index ticket_daily_gift_once_per_day_idx
  on public.ticket_claims (user_id, claim_day) where claim_type = 'daily_gift';
create index ticket_claims_user_recent_idx
  on public.ticket_claims (user_id, claimed_at desc);

create table public.advent_calendar_rewards (
  day_of_month integer primary key check (day_of_month between 1 and 31),
  reward_tickets integer not null default 0 check (reward_tickets >= 0),
  reward_coins bigint not null default 0 check (reward_coins >= 0),
  background_url text,
  check (reward_tickets > 0 or reward_coins > 0)
);

insert into public.advent_calendar_rewards (day_of_month, reward_tickets, reward_coins)
values
  (1, 10, 0), (2, 0, 30), (3, 0, 20), (4, 0, 40), (5, 5, 0),
  (6, 0, 30), (7, 0, 25), (8, 0, 40), (9, 5, 0), (10, 0, 75),
  (11, 0, 35), (12, 0, 50), (13, 5, 0), (14, 0, 60), (15, 10, 25),
  (16, 0, 50), (17, 0, 40), (18, 0, 75), (19, 5, 0), (20, 0, 100),
  (21, 0, 45), (22, 0, 60), (23, 5, 0), (24, 15, 100), (25, 15, 125),
  (26, 0, 50), (27, 0, 60), (28, 0, 75), (29, 5, 25), (30, 0, 100),
  (31, 20, 200);

create table public.advent_calendar_claims (
  user_id uuid not null references auth.users (id) on delete cascade,
  event_year integer not null,
  day_of_month integer not null references public.advent_calendar_rewards (day_of_month),
  reward_tickets integer not null check (reward_tickets >= 0),
  reward_coins bigint not null check (reward_coins >= 0),
  claimed_at timestamptz not null default now(),
  primary key (user_id, event_year, day_of_month),
  check (reward_tickets > 0 or reward_coins > 0)
);

create function public.guard_advent_calendar_reward()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.reward_tickets <> old.reward_tickets
    or new.reward_coins <> old.reward_coins
  then
    if exists (
      select 1
        from public.advent_calendar_claims claim
       where claim.event_year = extract(year from (now() at time zone 'UTC'))::integer
         and claim.day_of_month = old.day_of_month
    ) then
      raise exception 'Reward amounts cannot change after this day has been claimed.';
    end if;
  end if;
  return new;
end;
$$;

create trigger advent_calendar_rewards_guard_claimed
  before update on public.advent_calendar_rewards
  for each row execute function public.guard_advent_calendar_reward();

create table public.banners (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  name text not null,
  kind text not null check (kind in ('permanent', 'limited')),
  description text not null default '',
  background_url text,
  pool_mode text not null default 'dynamic' check (pool_mode in ('dynamic', 'selected')),
  is_active boolean not null default false,
  starts_at timestamptz,
  ends_at timestamptz,
  cost_tickets integer not null default 1 check (cost_tickets > 0),
  daily_pull_limit integer not null default 10 check (daily_pull_limit between 1 and 10),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or starts_at is null or ends_at > starts_at),
  check (kind <> 'permanent' or (starts_at is null and ends_at is null))
);

insert into public.banners (slug, name, kind, is_active, cost_tickets, daily_pull_limit)
values ('permanent', 'Banner Permanente', 'permanent', true, 1, 10)
on conflict (slug) do nothing;

create unique index banners_single_permanent_idx
  on public.banners (kind) where kind = 'permanent';
create index banners_active_limited_idx
  on public.banners (starts_at, ends_at) where kind = 'limited' and is_active;

create table public.banner_rates (
  banner_id uuid not null references public.banners (id) on delete cascade,
  rarity text not null check (rarity in ('common', 'rare', 'epic', 'legendary', 'mythic')),
  rate numeric(7, 6) not null check (rate >= 0 and rate <= 1),
  primary key (banner_id, rarity)
);

create table public.banner_featured_cards (
  banner_id uuid not null references public.banners (id) on delete cascade,
  card_id uuid not null references public.cards (id) on delete cascade,
  display_order smallint not null default 0,
  primary key (banner_id, card_id)
);

create table public.banner_pool_cards (
  banner_id uuid not null references public.banners (id) on delete cascade,
  card_id uuid not null references public.cards (id) on delete cascade,
  weight numeric(8, 4) not null default 1 check (weight > 0),
  primary key (banner_id, card_id)
);

create table public.banner_pulls (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  banner_id uuid not null references public.banners (id) on delete restrict,
  user_card_id uuid not null unique references public.user_cards (id) on delete restrict,
  pulled_at timestamptz not null default now(),
  pull_day date not null default ((now() at time zone 'utc')::date)
);

create index banner_pulls_user_day_idx on public.banner_pulls (user_id, pull_day);

create table public.daily_quests (
  id uuid primary key default gen_random_uuid(),
  quest_code text not null unique,
  title text not null,
  description text not null default '',
  event_type text not null check (
    event_type in ('daily_gift', 'ticket_drop', 'banner_pull', 'minigame')
  ),
  target integer not null check (target > 0),
  reward_tickets integer not null default 0 check (reward_tickets >= 0),
  reward_coins integer not null default 0 check (reward_coins >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  check (reward_tickets > 0 or reward_coins > 0)
);

insert into public.daily_quests (quest_code, title, description, event_type, target, reward_tickets, reward_coins)
values
  ('claim_daily_gift', 'Reclama tu regalo', 'Reclama el regalo diario de tickets.', 'daily_gift', 1, 2, 0),
  ('claim_ticket_drop', 'Recoge tickets', 'Reclama un bloque de tickets de recarga.', 'ticket_drop', 1, 1, 0),
  ('make_banner_pull', 'Una nueva carta', 'Realiza una tirada en cualquier banner.', 'banner_pull', 1, 0, 15);

create table public.user_daily_quests (
  user_id uuid not null references auth.users (id) on delete cascade,
  quest_id uuid not null references public.daily_quests (id) on delete cascade,
  quest_day date not null default ((now() at time zone 'utc')::date),
  progress integer not null default 0 check (progress >= 0),
  is_claimed boolean not null default false,
  completed_at timestamptz,
  claimed_at timestamptz,
  primary key (user_id, quest_id, quest_day)
);

create table public.minigame_daily_progress (
  user_id uuid not null references auth.users (id) on delete cascade,
  game_code text not null check (
    game_code in ('guess_character', 'silhouette_express', 'memory', 'series_trivia')
  ),
  play_day date not null default ((now() at time zone 'utc')::date),
  plays integer not null default 0 check (plays >= 0),
  coins_earned integer not null default 0 check (coins_earned >= 0),
  completed_at timestamptz,
  primary key (user_id, game_code, play_day)
);

create table public.minigame_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  game_code text not null check (
    game_code in ('guess_character', 'silhouette_express', 'memory', 'series_trivia')
  ),
  play_day date not null default ((now() at time zone 'utc')::date),
  is_practice boolean not null default false,
  status text not null default 'active' check (status in ('active', 'completed', 'expired')),
  public_payload jsonb not null,
  solution jsonb not null,
  state jsonb not null default '{}'::jsonb,
  reward_coins integer not null default 0 check (reward_coins >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null,
  completed_at timestamptz,
  check (not is_practice or game_code = 'guess_character')
);

create unique index minigame_sessions_one_active_idx
  on public.minigame_sessions (user_id, game_code, play_day, is_practice)
  where status = 'active';
create index minigame_sessions_user_day_idx
  on public.minigame_sessions (user_id, play_day desc);

create table public.friendships (
  user_low uuid not null references auth.users (id) on delete cascade,
  user_high uuid not null references auth.users (id) on delete cascade,
  requested_by uuid not null references auth.users (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_low, user_high),
  check (user_low < user_high),
  check (requested_by = user_low or requested_by = user_high)
);

create table public.market_listings (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references auth.users (id) on delete restrict,
  user_card_id uuid not null references public.user_cards (id) on delete restrict,
  price_coins bigint not null check (price_coins > 0),
  status text not null default 'active'
    check (status in ('active', 'sold', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index market_listings_active_idx
  on public.market_listings (created_at desc) where status = 'active';
create unique index market_listings_one_active_card_idx
  on public.market_listings (user_card_id) where status = 'active';

create table public.market_auctions (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references auth.users (id) on delete restrict,
  user_card_id uuid not null references public.user_cards (id) on delete restrict,
  starting_price bigint not null check (starting_price > 0),
  current_bid bigint not null check (current_bid >= 0),
  buyout_price bigint,
  highest_bidder_id uuid references auth.users (id) on delete set null,
  ends_at timestamptz not null,
  status text not null default 'active'
    check (status in ('active', 'completed', 'cancelled', 'expired')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (buyout_price is null or buyout_price >= starting_price),
  check (current_bid = 0 or current_bid >= starting_price),
  check (ends_at > created_at)
);

create index market_auctions_active_idx
  on public.market_auctions (ends_at) where status = 'active';
create unique index market_auctions_one_active_card_idx
  on public.market_auctions (user_card_id) where status = 'active';

create table public.auction_bids (
  id uuid primary key default gen_random_uuid(),
  auction_id uuid not null references public.market_auctions (id) on delete cascade,
  bidder_id uuid not null references auth.users (id) on delete restrict,
  amount bigint not null check (amount > 0),
  created_at timestamptz not null default now()
);

create index auction_bids_auction_recent_idx
  on public.auction_bids (auction_id, created_at desc);

create table public.trade_offers (
  id uuid primary key default gen_random_uuid(),
  proposer_id uuid not null references auth.users (id) on delete restrict,
  recipient_id uuid not null references auth.users (id) on delete restrict,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'declined', 'cancelled', 'expired')),
  expires_at timestamptz not null default (now() + interval '48 hours'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (proposer_id <> recipient_id)
);

create index trade_offers_participants_idx
  on public.trade_offers (proposer_id, recipient_id, created_at desc);

create table public.trade_items (
  trade_id uuid not null references public.trade_offers (id) on delete cascade,
  owner_id uuid not null references auth.users (id) on delete restrict,
  user_card_id uuid not null references public.user_cards (id) on delete restrict,
  primary key (trade_id, user_card_id)
);

create index trade_items_inventory_idx on public.trade_items (user_card_id);

create table public.card_gifts (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references auth.users (id) on delete restrict,
  recipient_id uuid not null references auth.users (id) on delete restrict,
  user_card_id uuid not null references public.user_cards (id) on delete restrict,
  status text not null default 'pending'
    check (status in ('pending', 'completed', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (sender_id <> recipient_id)
);

create index card_gifts_participants_idx
  on public.card_gifts (sender_id, recipient_id, created_at desc);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  display_name_value text;
  handle_value text;
begin
  display_name_value := coalesce(
    nullif(new.raw_user_meta_data ->> 'global_name', ''),
    nullif(new.raw_user_meta_data ->> 'full_name', ''),
    nullif(new.raw_user_meta_data ->> 'name', ''),
    'Coleccionista'
  );
  handle_value := left(coalesce(
    nullif(regexp_replace(coalesce(new.raw_user_meta_data ->> 'user_name', ''), '[^A-Za-z0-9_]', '', 'g'), ''),
    'player'
  ), 12) || '_' || substr(replace(new.id::text, '-', ''), 1, 8);

  insert into public.profiles (id, handle, display_name)
  values (new.id, handle_value, left(display_name_value, 48))
  on conflict (id) do nothing;
  insert into public.wallets (user_id)
  values (new.id)
  on conflict (user_id) do nothing;
  insert into public.ticket_regeneration_state (user_id)
  values (new.id)
  on conflict (user_id) do nothing;
  return new;
end;
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles
    where user_id = (select auth.uid()) and role = 'admin'
  );
$$;

create or replace function public.guard_tradeable_card()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  inventory_id_value uuid;
  owner_id_value uuid;
  actual_owner_id uuid;
  untradeable_value boolean;
begin
  if tg_table_name = 'trade_items' then
    inventory_id_value := new.user_card_id;
    owner_id_value := new.owner_id;
  elsif tg_table_name = 'card_gifts' then
    inventory_id_value := new.user_card_id;
    owner_id_value := new.sender_id;
  else
    inventory_id_value := new.user_card_id;
    owner_id_value := new.seller_id;
  end if;

  select uc.user_id, c.is_untradeable
    into actual_owner_id, untradeable_value
    from public.user_cards uc
    join public.cards c on c.id = uc.card_id
   where uc.id = inventory_id_value;

  if not found then
    raise exception 'Inventory card does not exist.';
  end if;
  if actual_owner_id <> owner_id_value then
    raise exception 'Inventory card is not owned by the listing user.';
  end if;
  if untradeable_value then
    raise exception 'This card is marked as untradeable.';
  end if;
  return new;
end;
$$;

create or replace function public.cancel_untradeable_card_offers()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.is_untradeable and not old.is_untradeable then
    update public.wallets wallet
       set coins = wallet.coins + auction.current_bid,
           updated_at = now()
      from public.market_auctions auction
      join public.user_cards inventory on inventory.id = auction.user_card_id
     where inventory.card_id = new.id
       and auction.status = 'active'
       and auction.highest_bidder_id = wallet.user_id
       and auction.current_bid > 0;

    update public.market_listings ml
       set status = 'cancelled', updated_at = now()
      from public.user_cards uc
     where ml.user_card_id = uc.id
       and uc.card_id = new.id
       and ml.status = 'active';

    update public.market_auctions ma
       set status = 'cancelled', updated_at = now()
      from public.user_cards uc
     where ma.user_card_id = uc.id
       and uc.card_id = new.id
       and ma.status = 'active';

    update public.trade_offers offer
       set status = 'cancelled', updated_at = now()
     where offer.status = 'pending'
       and exists (
         select 1
           from public.trade_items item
           join public.user_cards uc on uc.id = item.user_card_id
          where item.trade_id = offer.id
            and uc.card_id = new.id
       );

    update public.card_gifts gift
       set status = 'cancelled', updated_at = now()
      from public.user_cards uc
     where gift.user_card_id = uc.id
       and uc.card_id = new.id
       and gift.status = 'pending';
  end if;
  return new;
end;
$$;

create or replace function public.record_daily_quest_progress(
  p_user_id uuid,
  p_event_type text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.user_daily_quests (user_id, quest_id, quest_day)
  select p_user_id, quest.id, (now() at time zone 'utc')::date
    from public.daily_quests quest
   where quest.is_active and quest.event_type = p_event_type
  on conflict do nothing;

  update public.user_daily_quests progress
     set progress = least(quest.target, progress.progress + 1),
         completed_at = case
           when progress.progress + 1 >= quest.target then now()
           else progress.completed_at
         end
    from public.daily_quests quest
   where progress.quest_id = quest.id
     and progress.user_id = p_user_id
     and progress.quest_day = (now() at time zone 'utc')::date
     and quest.is_active
     and quest.event_type = p_event_type
     and progress.progress < quest.target
     and not progress.is_claimed;
end;
$$;

create or replace function public.record_ticket_claim_quest_progress()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.record_daily_quest_progress(
    new.user_id,
    case new.claim_type when 'drop' then 'ticket_drop' else new.claim_type end
  );
  return new;
end;
$$;

create or replace function public.record_banner_pull_quest_progress()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.record_daily_quest_progress(new.user_id, 'banner_pull');
  return new;
end;
$$;

create or replace function public.ensure_user_daily_quests(p_user_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.user_daily_quests (user_id, quest_id, quest_day)
  select p_user_id, quest.id, (now() at time zone 'utc')::date
    from public.daily_quests quest
   where quest.is_active
  on conflict do nothing;
$$;

create or replace function public.refresh_ticket_regeneration(p_user_id uuid)
returns table (pending_tickets integer, seconds_to_next integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  state_row public.ticket_regeneration_state%rowtype;
  elapsed_ticks integer;
  new_pending integer;
  now_value timestamptz := now();
begin
  select * into state_row
    from public.ticket_regeneration_state
   where user_id = p_user_id
   for update;

  if not found then
    raise exception 'Ticket regeneration state does not exist.';
  end if;

  if state_row.pending_tickets >= 3 then
    update public.ticket_regeneration_state
       set last_generated_at = now_value
     where user_id = p_user_id;
    return query select 3, 0;
    return;
  end if;

  elapsed_ticks := floor(extract(epoch from (now_value - state_row.last_generated_at)) / 300)::integer;
  if elapsed_ticks > 0 then
    new_pending := least(3, state_row.pending_tickets + elapsed_ticks);
    update public.ticket_regeneration_state
       set pending_tickets = new_pending,
           last_generated_at = case
             when new_pending >= 3 then now_value
             else state_row.last_generated_at + make_interval(secs => elapsed_ticks * 300)
           end,
           updated_at = now_value
     where user_id = p_user_id;
    state_row.pending_tickets := new_pending;
    state_row.last_generated_at := case
      when new_pending >= 3 then now_value
      else state_row.last_generated_at + make_interval(secs => elapsed_ticks * 300)
    end;
  end if;

  return query
  select state_row.pending_tickets,
         case
           when state_row.pending_tickets >= 3 then 0
           else greatest(
             0,
             ceil(300 - extract(epoch from (now_value - state_row.last_generated_at)))::integer
           )
         end;
end;
$$;

create or replace function public.claim_drop_tickets(p_user_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  state_row public.ticket_regeneration_state%rowtype;
  wallet_row public.wallets%rowtype;
  granted integer;
begin
  perform public.refresh_ticket_regeneration(p_user_id);

  select * into state_row
    from public.ticket_regeneration_state
   where user_id = p_user_id
   for update;
  select * into wallet_row
    from public.wallets
   where user_id = p_user_id
   for update;

  if not found then
    raise exception 'Ticket wallet does not exist.';
  end if;

  granted := least(state_row.pending_tickets, 100 - wallet_row.tickets);
  if granted <= 0 then
    raise exception 'No drop tickets are ready or the ticket wallet is full.';
  end if;

  update public.wallets
     set tickets = tickets + granted, updated_at = now()
   where user_id = p_user_id;
  update public.ticket_regeneration_state
     set pending_tickets = pending_tickets - granted,
         last_generated_at = now(),
         updated_at = now()
   where user_id = p_user_id;
  insert into public.ticket_claims (user_id, claim_type, tickets_granted)
  values (p_user_id, 'drop', granted);

  return granted;
end;
$$;

create or replace function public.claim_daily_gift(p_user_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  wallet_row public.wallets%rowtype;
  granted integer;
begin
  select * into wallet_row
    from public.wallets
   where user_id = p_user_id
   for update;
  if not found then
    raise exception 'Ticket wallet does not exist.';
  end if;

  if exists (
    select 1
      from public.ticket_claims claim
     where claim.user_id = p_user_id
       and claim.claim_type = 'daily_gift'
       and claim.claimed_at > now() - interval '24 hours'
  ) then
    raise exception 'The daily gift is not ready yet.';
  end if;

  granted := least(10, 100 - wallet_row.tickets);
  if granted <= 0 then
    raise exception 'The ticket wallet is full.';
  end if;

  update public.wallets
     set tickets = tickets + granted, updated_at = now()
   where user_id = p_user_id;
  insert into public.ticket_claims (user_id, claim_type, tickets_granted)
  values (p_user_id, 'daily_gift', granted);
  return granted;
end;
$$;

create or replace function public.claim_advent_calendar_reward(
  p_user_id uuid,
  p_day integer
)
returns table (
  event_year integer,
  day_of_month integer,
  tickets_granted integer,
  coins_granted bigint,
  claimed_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  today_utc date := (now() at time zone 'UTC')::date;
  year_value integer;
  reward_row public.advent_calendar_rewards%rowtype;
  wallet_row public.wallets%rowtype;
  claim_time timestamptz;
begin
  if extract(month from today_utc) <> 12 then
    raise exception 'The advent calendar is only available in December.';
  end if;
  if p_day < 1 or p_day > extract(day from today_utc) then
    raise exception 'This advent calendar day is not available yet.';
  end if;

  year_value := extract(year from today_utc)::integer;
  select * into reward_row
    from public.advent_calendar_rewards reward
   where reward.day_of_month = p_day
   for share;
  if not found then
    raise exception 'This advent calendar reward is not configured.';
  end if;

  select * into wallet_row
    from public.wallets wallet
   where wallet.user_id = p_user_id
   for update;
  if not found then
    raise exception 'Ticket wallet does not exist.';
  end if;

  if exists (
    select 1
      from public.advent_calendar_claims claim
     where claim.user_id = p_user_id
       and claim.event_year = year_value
       and claim.day_of_month = p_day
  ) then
    raise exception 'This advent calendar reward was already claimed.';
  end if;
  if wallet_row.tickets + reward_row.reward_tickets > 100 then
    raise exception 'Free up ticket space before claiming this reward.';
  end if;

  claim_time := now();
  update public.wallets
     set tickets = tickets + reward_row.reward_tickets,
         coins = coins + reward_row.reward_coins,
         updated_at = claim_time
   where user_id = p_user_id;
  insert into public.advent_calendar_claims (
    user_id,
    event_year,
    day_of_month,
    reward_tickets,
    reward_coins,
    claimed_at
  )
  values (
    p_user_id,
    year_value,
    p_day,
    reward_row.reward_tickets,
    reward_row.reward_coins,
    claim_time
  );

  return query
    select
      year_value,
      p_day,
      reward_row.reward_tickets,
      reward_row.reward_coins,
      claim_time;
end;
$$;

create or replace function public.claim_daily_quest(p_user_id uuid, p_quest_id uuid)
returns table (tickets_granted integer, coins_granted bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  quest_row public.daily_quests%rowtype;
  progress_row public.user_daily_quests%rowtype;
  wallet_row public.wallets%rowtype;
begin
  select * into quest_row
    from public.daily_quests
   where id = p_quest_id and is_active;
  if not found then
    raise exception 'Daily quest is not available.';
  end if;

  perform public.ensure_user_daily_quests(p_user_id);
  select * into progress_row
    from public.user_daily_quests
   where user_id = p_user_id
     and quest_id = p_quest_id
     and quest_day = (now() at time zone 'utc')::date
   for update;
  if not found or progress_row.progress < quest_row.target or progress_row.is_claimed then
    raise exception 'Daily quest is not complete or was already claimed.';
  end if;

  select * into wallet_row
    from public.wallets
   where user_id = p_user_id
   for update;
  if not found then
    raise exception 'Ticket wallet does not exist.';
  end if;

  tickets_granted := least(quest_row.reward_tickets, 100 - wallet_row.tickets);
  coins_granted := quest_row.reward_coins;
  update public.wallets
     set tickets = tickets + tickets_granted,
         coins = coins + coins_granted,
         updated_at = now()
   where user_id = p_user_id;
  update public.user_daily_quests
     set is_claimed = true, claimed_at = now()
   where user_id = p_user_id
     and quest_id = p_quest_id
     and quest_day = (now() at time zone 'utc')::date;
  return next;
end;
$$;

create function public.sample_minigame_cards(p_count integer)
returns table (id uuid, name text, series_name text, image_url text, rarity text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_count < 1 or p_count > 100 then
    raise exception 'Invalid minigame card sample size.';
  end if;
  return query
    select card.id, card.name, card.series_name, card.image_url, card.rarity
      from public.cards card
     where card.is_active and card.image_url is not null
     order by random()
     limit p_count;
end;
$$;

create function public.start_minigame_session(
  p_user_id uuid,
  p_game_code text,
  p_is_practice boolean,
  p_public_payload jsonb,
  p_solution jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_day date := (now() at time zone 'utc')::date;
  session_row public.minigame_sessions%rowtype;
  session_id uuid;
  game_cap integer;
  game_coins integer := 0;
  game_plays integer := 0;
  total_coins integer := 0;
  session_expiry timestamptz;
begin
  if p_user_id is null
    or p_game_code is null
    or p_game_code not in ('guess_character', 'silhouette_express', 'memory', 'series_trivia')
    or p_is_practice is null
    or (p_is_practice and p_game_code <> 'guess_character')
    or p_public_payload is null
    or p_solution is null
    or jsonb_typeof(p_public_payload) <> 'object'
    or jsonb_typeof(p_solution) <> 'object' then
    raise exception 'Invalid minigame session request.';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(
      p_user_id::text || ':minigame:' || p_game_code || ':' || current_day::text || ':' || p_is_practice::text,
      0
    )
  );

  select * into session_row
    from public.minigame_sessions
   where user_id = p_user_id
     and game_code = p_game_code
     and play_day = current_day
     and is_practice = p_is_practice
     and status = 'active'
   for update;
  if found then
    if session_row.expires_at <= now() then
      update public.minigame_sessions
         set status = 'expired', updated_at = now()
       where id = session_row.id;
    else
      return jsonb_build_object(
        'sessionId', session_row.id,
        'publicState', session_row.public_payload,
        'state', session_row.state,
        'isPractice', session_row.is_practice
      );
    end if;
  end if;

  if not p_is_practice then
    select coalesce(progress.coins_earned, 0), coalesce(progress.plays, 0)
      into game_coins, game_plays
      from public.minigame_daily_progress progress
     where progress.user_id = p_user_id
       and progress.game_code = p_game_code
       and progress.play_day = current_day;
    game_coins := coalesce(game_coins, 0);
    game_plays := coalesce(game_plays, 0);

    game_cap := case p_game_code
      when 'guess_character' then 120
      when 'silhouette_express' then 60
      when 'memory' then 60
      else 50
    end;
    if (p_game_code in ('guess_character', 'memory') and game_plays > 0)
      or game_coins >= game_cap then
      raise exception 'The daily reward for this minigame has been used.';
    end if;

    select coalesce(sum(progress.coins_earned), 0)
      into total_coins
      from public.minigame_daily_progress progress
     where progress.user_id = p_user_id
       and progress.play_day = current_day;
    if total_coins >= 300 then
      raise exception 'The daily minigame coin limit has been reached.';
    end if;
  end if;

  session_expiry := ((current_day + 1)::timestamp at time zone 'UTC');
  insert into public.minigame_sessions (
    user_id, game_code, play_day, is_practice,
    public_payload, solution, state, expires_at
  )
  values (
    p_user_id, p_game_code, current_day, p_is_practice,
    p_public_payload, p_solution, '{}'::jsonb, session_expiry
  )
  returning id into session_id;

  return jsonb_build_object(
    'sessionId', session_id,
    'publicState', p_public_payload,
    'state', '{}'::jsonb,
    'isPractice', p_is_practice
  );
end;
$$;

create function public.submit_minigame_answer(
  p_user_id uuid,
  p_session_id uuid,
  p_answer jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  session_row public.minigame_sessions%rowtype;
  current_day date := (now() at time zone 'utc')::date;
  answer_text text;
  expected_answer text;
  hint_text text;
  current_round integer := 0;
  current_attempt integer := 0;
  correct_count integer := 0;
  reward_cap integer;
  base_reward integer := 0;
  coins_awarded integer := 0;
  game_coins integer := 0;
  total_coins integer := 0;
  memory_index integer;
  first_index integer;
  matched_indices jsonb;
  matched_cards jsonb;
  board_payload jsonb;
  first_card jsonb;
  second_card jsonb;
  cards_matched boolean;
  is_correct boolean := false;
  is_complete boolean := false;
  next_payload jsonb;
  new_state jsonb;
begin
  if p_user_id is null or p_session_id is null or p_answer is null
    or jsonb_typeof(p_answer) <> 'object' then
    raise exception 'Invalid minigame answer.';
  end if;

  select * into session_row
    from public.minigame_sessions
   where id = p_session_id
   for update;
  if not found or session_row.user_id <> p_user_id then
    raise exception 'Minigame session not found.';
  end if;
  if session_row.status <> 'active' then
    raise exception 'Minigame session is no longer active.';
  end if;
  if session_row.play_day <> current_day or session_row.expires_at <= now() then
    update public.minigame_sessions
       set status = 'expired', updated_at = now()
     where id = p_session_id;
    return jsonb_build_object('error', 'Minigame session expired.');
  end if;

  new_state := session_row.state;
  if session_row.game_code = 'memory' then
    if coalesce(p_answer->>'index', '') !~ '^[0-9]{1,2}$' then
      raise exception 'Invalid memory card selection.';
    end if;
    memory_index := (p_answer->>'index')::integer;
    board_payload := session_row.solution->'board';
    if memory_index < 0 or memory_index >= jsonb_array_length(board_payload) then
      raise exception 'Memory card selection is out of range.';
    end if;

    matched_indices := coalesce(session_row.state->'matched', '[]'::jsonb);
    matched_cards := coalesce(session_row.state->'matchedCards', '[]'::jsonb);
    if matched_indices @> jsonb_build_array(memory_index) then
      return jsonb_build_object(
        'complete', false, 'ignored', true, 'matchedIndices', matched_indices
      );
    end if;
    first_index := nullif(session_row.state->>'firstIndex', 'null')::integer;
    if first_index is null then
      new_state := jsonb_set(new_state, '{firstIndex}', to_jsonb(memory_index), true);
      new_state := jsonb_set(new_state, '{firstCard}', board_payload->memory_index->'card', true);
      update public.minigame_sessions
         set state = new_state, updated_at = now()
       where id = p_session_id;
      return jsonb_build_object(
        'complete', false,
        'revealed', jsonb_build_array(jsonb_build_object(
          'index', memory_index,
          'card', board_payload->memory_index->'card'
        )),
        'matchedIndices', matched_indices
      );
    end if;
    if first_index = memory_index then
      return jsonb_build_object(
        'complete', false,
        'ignored', true,
        'revealed', jsonb_build_array(jsonb_build_object(
          'index', memory_index,
          'card', session_row.state->'firstCard'
        )),
        'matchedIndices', matched_indices
      );
    end if;

    first_card := board_payload->first_index;
    second_card := board_payload->memory_index;
    cards_matched := first_card->>'pairKey' = second_card->>'pairKey';
    if cards_matched then
      matched_indices := matched_indices || jsonb_build_array(first_index, memory_index);
      matched_cards := matched_cards || jsonb_build_array(
        jsonb_build_object('index', first_index, 'card', first_card->'card'),
        jsonb_build_object('index', memory_index, 'card', second_card->'card')
      );
    end if;
    new_state := jsonb_set(new_state, '{firstIndex}', 'null'::jsonb, true);
    new_state := jsonb_set(new_state, '{matched}', matched_indices, true);
    new_state := jsonb_set(new_state, '{matchedCards}', matched_cards, true);
    new_state := jsonb_set(new_state, '{firstCard}', 'null'::jsonb, true);
    is_complete := jsonb_array_length(matched_indices) = jsonb_array_length(board_payload);
    if is_complete then
      base_reward := 60;
    end if;
    next_payload := jsonb_build_object(
      'complete', is_complete,
      'matched', cards_matched,
      'revealed', jsonb_build_array(
        jsonb_build_object('index', first_index, 'card', first_card->'card'),
        jsonb_build_object('index', memory_index, 'card', second_card->'card')
      ),
      'matchedIndices', matched_indices
    );
  else
    answer_text := nullif(btrim(p_answer->>'answer'), '');
    if answer_text is null or char_length(answer_text) > 100 then
      raise exception 'A valid answer is required.';
    end if;

    if session_row.game_code = 'guess_character' then
      current_attempt := coalesce((session_row.state->>'attempts')::integer, 0) + 1;
      expected_answer := session_row.solution->>'answer';
      is_correct := lower(answer_text) = lower(btrim(expected_answer));
      is_complete := is_correct or current_attempt >= 5;
      correct_count := case when is_correct then 1 else 0 end;
      if is_correct then
        base_reward := case current_attempt
          when 1 then 120 when 2 then 90 when 3 then 70 when 4 then 50 else 35
        end;
      elsif is_complete then
        base_reward := 15;
      else
        hint_text := case current_attempt
          when 1 then 'Pertenece a la serie: ' || coalesce(session_row.solution->>'seriesName', 'una serie del club')
          when 2 then 'Empieza con: ' || left(expected_answer, 1)
          when 3 then 'Tiene ' || char_length(expected_answer)::text || ' caracteres.'
          else 'Patrón: ' || left(expected_answer, 1)
            || repeat('·', greatest(char_length(expected_answer) - 2, 0))
            || right(expected_answer, 1)
        end;
      end if;
      new_state := jsonb_build_object('attempts', current_attempt);
      next_payload := jsonb_build_object(
        'complete', is_complete,
        'correct', is_correct,
        'attempts', current_attempt,
        'hint', hint_text,
        'answer', case when is_complete then expected_answer else null end
      );
    elsif session_row.game_code in ('silhouette_express', 'series_trivia') then
      current_round := coalesce((session_row.state->>'round')::integer, 0);
      correct_count := coalesce((session_row.state->>'correctCount')::integer, 0);
      if current_round < 0 or current_round >= jsonb_array_length(session_row.solution->'rounds') then
        raise exception 'Minigame round is unavailable.';
      end if;
      expected_answer := session_row.solution->'rounds'->current_round->>'answer';
      is_correct := lower(answer_text) = lower(btrim(expected_answer));
      if is_correct then
        correct_count := correct_count + 1;
      end if;
      base_reward := case session_row.game_code
        when 'silhouette_express' then correct_count * 20
        else correct_count * 10
      end;
      current_round := current_round + 1;
      is_complete := current_round >= jsonb_array_length(session_row.solution->'rounds');
      new_state := jsonb_build_object('round', current_round, 'correctCount', correct_count);
      if not is_complete then
        next_payload := jsonb_build_object(
          'complete', false,
          'correct', is_correct,
          'answer', expected_answer,
          'score', base_reward,
          'round', current_round + 1,
          'challenge', session_row.public_payload->'rounds'->current_round
        );
      else
        next_payload := jsonb_build_object(
          'complete', true,
          'correct', is_correct,
          'answer', expected_answer,
          'score', base_reward,
          'round', current_round
        );
      end if;
    else
      raise exception 'Unsupported minigame.';
    end if;
  end if;

  if not is_complete then
    update public.minigame_sessions
       set state = new_state, updated_at = now()
     where id = p_session_id;
    if session_row.game_code = 'guess_character' and hint_text is not null then
      next_payload := next_payload || jsonb_build_object('hint', hint_text);
    end if;
    return next_payload;
  end if;

  if not session_row.is_practice then
    perform pg_advisory_xact_lock(
      hashtextextended(p_user_id::text || ':minigame-rewards:' || session_row.play_day::text, 0)
    );
    insert into public.minigame_daily_progress (user_id, game_code, play_day)
    values (p_user_id, session_row.game_code, session_row.play_day)
    on conflict (user_id, game_code, play_day) do nothing;
    select progress.coins_earned
      into game_coins
      from public.minigame_daily_progress progress
     where progress.user_id = p_user_id
       and progress.game_code = session_row.game_code
       and progress.play_day = session_row.play_day
     for update;
    select coalesce(sum(progress.coins_earned), 0)
      into total_coins
      from public.minigame_daily_progress progress
     where progress.user_id = p_user_id
       and progress.play_day = session_row.play_day;
    reward_cap := case session_row.game_code
      when 'guess_character' then 120
      when 'silhouette_express' then 60
      when 'memory' then 60
      else 50
    end;
    coins_awarded := greatest(
      0,
      least(base_reward, reward_cap - game_coins, 300 - total_coins)
    );
    perform 1
      from public.wallets wallet
     where wallet.user_id = p_user_id
     for update;
    if not found then
      raise exception 'Player wallet not found.';
    end if;
    update public.wallets
       set coins = coins + coins_awarded, updated_at = now()
     where user_id = p_user_id;
    update public.minigame_daily_progress
       set plays = plays + 1,
           coins_earned = coins_earned + coins_awarded,
           completed_at = now()
     where user_id = p_user_id
       and game_code = session_row.game_code
       and play_day = session_row.play_day;
    perform public.record_daily_quest_progress(p_user_id, 'minigame');
  end if;

  update public.minigame_sessions
     set status = 'completed',
         state = new_state,
         reward_coins = coins_awarded,
         completed_at = now(),
         updated_at = now()
   where id = p_session_id;
  return next_payload || jsonb_build_object(
    'complete', true,
    'coinsAwarded', coins_awarded,
    'practice', session_row.is_practice,
    'dailyReward', not session_row.is_practice
  );
end;
$$;

create or replace function public.pull_banner(p_user_id uuid, p_banner_slug text)
returns table (
  pull_id uuid,
  inventory_id uuid,
  card_id uuid,
  card_name text,
  card_rarity text,
  card_image_url text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  banner_row public.banners%rowtype;
  wallet_row public.wallets%rowtype;
  selected_rarity text;
  selected_card_id uuid;
  selected_card public.cards%rowtype;
  rate_total numeric;
  rate_draw numeric;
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
    raise exception 'Banner is not active.';
  end if;

  select * into wallet_row
    from public.wallets
   where user_id = p_user_id
   for update;
  if not found then
    raise exception 'Ticket wallet does not exist.';
  end if;

  if wallet_row.tickets < banner_row.cost_tickets then
    raise exception 'Not enough tickets.';
  end if;

  select coalesce(sum(rate.rate), 0) into rate_total
    from public.banner_rates rate
   where rate.banner_id = banner_row.id;
  if rate_total <= 0 then
    raise exception 'Banner rarity rates are not configured.';
  end if;

  rate_draw := random() * rate_total;
  select chosen.rarity into selected_rarity
    from (
      select rate.rarity,
             sum(rate.rate) over (order by rate.rarity) as cumulative_rate
        from public.banner_rates rate
       where rate.banner_id = banner_row.id
    ) chosen
   where chosen.cumulative_rate > rate_draw
   order by chosen.cumulative_rate
   limit 1;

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
    raise exception 'No active cards match the selected banner rarity.';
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
  card_image_url text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  pull_number integer;
begin
  if p_count is null or p_count < 1 or p_count > 10 then
    raise exception 'Banner pull quantity must be between 1 and 10.';
  end if;

  for pull_number in 1..p_count loop
    return query
      select pulled.pull_id,
             pulled.inventory_id,
             pulled.card_id,
             pulled.card_name,
             pulled.card_rarity,
             pulled.card_image_url
        from public.pull_banner(p_user_id, p_banner_slug) as pulled;
  end loop;
end;
$$;

create function public.admin_save_limited_banner(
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
  p_pool_card_ids uuid[]
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  saved_banner_id uuid;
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

  if p_banner_id is null then
    insert into public.banners (
      slug, name, kind, description, background_url, pool_mode, is_active,
      starts_at, ends_at, cost_tickets, daily_pull_limit
    )
    values (
      p_slug, p_name, 'limited', p_description, p_background_url, p_pool_mode, p_is_active,
      p_starts_at, p_ends_at, p_cost_tickets, p_daily_pull_limit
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
           daily_pull_limit = p_daily_pull_limit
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

create function public.admin_save_permanent_banner_rates(p_rates jsonb)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  permanent_banner_id uuid;
begin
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

  select id into permanent_banner_id
    from public.banners
   where kind = 'permanent';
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
end;
$$;

create function public.admin_save_permanent_banner(
  p_name text,
  p_description text,
  p_background_url text,
  p_is_active boolean,
  p_cost_tickets integer,
  p_daily_pull_limit integer,
  p_rates jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  permanent_banner_id uuid;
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

  update public.banners
     set name = btrim(p_name),
         description = p_description,
         background_url = nullif(btrim(coalesce(p_background_url, '')), ''),
         is_active = p_is_active,
         cost_tickets = p_cost_tickets,
         daily_pull_limit = p_daily_pull_limit,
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

create function public.create_market_listing(
  p_seller_id uuid,
  p_user_card_id uuid,
  p_price_coins bigint
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  listing_id uuid;
  card_owner_id uuid;
  card_untradeable boolean;
begin
  if p_price_coins <= 0 then
    raise exception 'Listing price must be greater than zero.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user_card_id::text, 0));

  select inventory.user_id, card.is_untradeable
    into card_owner_id, card_untradeable
    from public.user_cards inventory
    join public.cards card on card.id = inventory.card_id
   where inventory.id = p_user_card_id
   for update of inventory, card;
  if card_owner_id is null or card_owner_id <> p_seller_id then
    raise exception 'You do not own this card.';
  end if;
  if card_untradeable then
    raise exception 'This card is marked as untradeable.';
  end if;
  if exists (
    select 1
      from public.market_auctions
     where user_card_id = p_user_card_id and status = 'active'
  ) then
    raise exception 'This card is already in an active auction.';
  end if;
  if exists (
    select 1
      from public.trade_items item
      join public.trade_offers offer on offer.id = item.trade_id
     where item.user_card_id = p_user_card_id and offer.status = 'pending'
  ) or exists (
    select 1 from public.card_gifts gift
     where gift.user_card_id = p_user_card_id and gift.status = 'pending'
  ) then
    raise exception 'This card is reserved in a pending trade or gift.';
  end if;

  insert into public.market_listings (seller_id, user_card_id, price_coins)
  values (p_seller_id, p_user_card_id, p_price_coins)
  returning id into listing_id;
  return listing_id;
end;
$$;

create function public.cancel_market_listing(p_seller_id uuid, p_listing_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  changed_rows integer;
begin
  update public.market_listings
     set status = 'cancelled', updated_at = now()
   where id = p_listing_id and seller_id = p_seller_id and status = 'active';
  get diagnostics changed_rows = row_count;
  return changed_rows = 1;
end;
$$;

create function public.buy_market_listing(p_buyer_id uuid, p_listing_id uuid)
returns table (listing_id uuid, coins_paid bigint, card_id uuid)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  listing_row public.market_listings%rowtype;
  buyer_coins bigint;
  card_catalog_id uuid;
  card_untradeable boolean;
begin
  select * into listing_row
    from public.market_listings
   where id = p_listing_id
   for update;
  if not found or listing_row.status <> 'active' then
    raise exception 'Listing is no longer available.';
  end if;
  if listing_row.seller_id = p_buyer_id then
    raise exception 'You cannot buy your own listing.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(listing_row.user_card_id::text, 0));
  perform 1
    from public.wallets
   where user_id in (p_buyer_id, listing_row.seller_id)
   order by user_id
   for update;
  if (
    select count(*)
      from public.wallets
     where user_id in (p_buyer_id, listing_row.seller_id)
  ) <> 2 then
    raise exception 'A participant wallet could not be found.';
  end if;

  select wallet.coins into buyer_coins
    from public.wallets wallet
   where wallet.user_id = p_buyer_id;
  if buyer_coins is null then
    raise exception 'Buyer wallet not found.';
  end if;
  if buyer_coins < listing_row.price_coins then
    raise exception 'Not enough coins.';
  end if;

  select card.id, card.is_untradeable
    into card_catalog_id, card_untradeable
    from public.user_cards inventory
    join public.cards card on card.id = inventory.card_id
   where inventory.id = listing_row.user_card_id
     and inventory.user_id = listing_row.seller_id
   for update of inventory, card;
  if card_catalog_id is null then
    raise exception 'Listed card is no longer owned by the seller.';
  end if;
  if card_untradeable then
    raise exception 'This card is marked as untradeable.';
  end if;

  update public.wallets
     set coins = coins - listing_row.price_coins, updated_at = now()
   where user_id = p_buyer_id;
  update public.wallets
     set coins = coins + listing_row.price_coins, updated_at = now()
   where user_id = listing_row.seller_id;
  update public.user_cards
     set user_id = p_buyer_id, acquired_via = 'market'
   where id = listing_row.user_card_id and user_id = listing_row.seller_id;
  update public.market_listings
     set status = 'sold', updated_at = now()
   where id = p_listing_id;

  listing_id := p_listing_id;
  coins_paid := listing_row.price_coins;
  card_id := card_catalog_id;
  return next;
end;
$$;

create function public.create_market_auction(
  p_seller_id uuid,
  p_user_card_id uuid,
  p_starting_price bigint,
  p_buyout_price bigint,
  p_duration_seconds integer
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  auction_id uuid;
  card_owner_id uuid;
  card_untradeable boolean;
begin
  if p_seller_id is null or p_user_card_id is null or p_starting_price is null
    or p_duration_seconds is null or p_starting_price <= 0
    or (p_buyout_price is not null and p_buyout_price < p_starting_price)
    or p_duration_seconds not between 3600 and 604800 then
    raise exception 'Auction values are invalid.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user_card_id::text, 0));
  select inventory.user_id, card.is_untradeable
    into card_owner_id, card_untradeable
    from public.user_cards inventory
    join public.cards card on card.id = inventory.card_id
   where inventory.id = p_user_card_id
   for update of inventory, card;
  if card_owner_id is null or card_owner_id <> p_seller_id then
    raise exception 'You do not own this card.';
  end if;
  if card_untradeable then
    raise exception 'This card is marked as untradeable.';
  end if;
  if exists (
    select 1 from public.market_listings
     where user_card_id = p_user_card_id and status = 'active'
  ) or exists (
    select 1 from public.trade_items item
      join public.trade_offers offer on offer.id = item.trade_id
     where item.user_card_id = p_user_card_id and offer.status = 'pending'
  ) or exists (
    select 1 from public.card_gifts gift
     where gift.user_card_id = p_user_card_id and gift.status = 'pending'
  ) then
    raise exception 'This card is already reserved in another offer.';
  end if;

  insert into public.market_auctions (
    seller_id, user_card_id, starting_price, current_bid, buyout_price, ends_at
  )
  values (
    p_seller_id, p_user_card_id, p_starting_price, 0, p_buyout_price,
    now() + make_interval(secs => p_duration_seconds)
  )
  returning id into auction_id;
  return auction_id;
end;
$$;

create function public.finalize_market_auction(p_auction_id uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  auction_row public.market_auctions%rowtype;
  inventory_id_value uuid;
  card_owner_id uuid;
  card_id_value uuid;
  card_untradeable boolean;
begin
  select user_card_id into inventory_id_value
    from public.market_auctions
   where id = p_auction_id;
  if not found then
    raise exception 'Auction not found.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(inventory_id_value::text, 0));
  select inventory.user_id, card.id, card.is_untradeable
    into card_owner_id, card_id_value, card_untradeable
    from public.user_cards inventory
    join public.cards card on card.id = inventory.card_id
   where inventory.id = inventory_id_value
   for update of inventory, card;

  select * into auction_row
    from public.market_auctions
   where id = p_auction_id
   for update;
  if not found then
    raise exception 'Auction not found.';
  end if;
  if auction_row.status <> 'active' then
    return auction_row.status;
  end if;
  if auction_row.ends_at > now()
    and not (
      auction_row.buyout_price is not null
      and auction_row.current_bid >= auction_row.buyout_price
    ) then
    raise exception 'Auction is still active.';
  end if;
  if auction_row.highest_bidder_id is null then
    update public.market_auctions
       set status = 'expired', updated_at = now()
     where id = p_auction_id;
    return 'expired';
  end if;

  if card_id_value is null or card_owner_id <> auction_row.seller_id then
    raise exception 'Auction card is no longer owned by the seller.';
  end if;
  if card_untradeable then
    update public.wallets
       set coins = coins + auction_row.current_bid, updated_at = now()
     where user_id = auction_row.highest_bidder_id;
    update public.market_auctions
       set status = 'cancelled', updated_at = now()
     where id = p_auction_id;
    return 'cancelled';
  end if;

  update public.wallets
     set coins = coins + auction_row.current_bid, updated_at = now()
   where user_id = auction_row.seller_id;
  if not found then
    raise exception 'Seller wallet not found.';
  end if;
  update public.user_cards
     set user_id = auction_row.highest_bidder_id
   where id = auction_row.user_card_id and user_id = auction_row.seller_id;
  update public.market_auctions
     set status = 'completed', updated_at = now()
   where id = p_auction_id;
  return 'completed';
end;
$$;

create function public.place_market_auction_bid(
  p_bidder_id uuid,
  p_auction_id uuid,
  p_amount bigint
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  auction_row public.market_auctions%rowtype;
  bidder_coins bigint;
  required_coins bigint;
  inventory_id_value uuid;
  card_owner_id uuid;
  card_untradeable boolean;
begin
  if p_bidder_id is null or p_auction_id is null or p_amount is null or p_amount <= 0 then
    raise exception 'Bid must be greater than zero.';
  end if;
  select user_card_id into inventory_id_value
    from public.market_auctions
   where id = p_auction_id;
  if not found then
    raise exception 'Auction is not active.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(inventory_id_value::text, 0));
  select inventory.user_id, card.is_untradeable
    into card_owner_id, card_untradeable
    from public.user_cards inventory
    join public.cards card on card.id = inventory.card_id
   where inventory.id = inventory_id_value
   for update of inventory, card;

  select * into auction_row
    from public.market_auctions
   where id = p_auction_id
   for update;
  if not found or auction_row.status <> 'active' then
    raise exception 'Auction is not active.';
  end if;
  if card_owner_id is null or card_owner_id <> auction_row.seller_id then
    raise exception 'Auction card is no longer owned by the seller.';
  end if;
  if card_untradeable then
    raise exception 'This card is marked as untradeable.';
  end if;
  if auction_row.ends_at <= now() then
    return public.finalize_market_auction(p_auction_id);
  end if;
  if auction_row.seller_id = p_bidder_id then
    raise exception 'You cannot bid on your own auction.';
  end if;
  if p_amount < greatest(auction_row.starting_price, auction_row.current_bid + 1) then
    raise exception 'Bid must exceed the current price.';
  end if;
  if auction_row.buyout_price is not null and p_amount > auction_row.buyout_price then
    raise exception 'Bid cannot exceed the buyout price.';
  end if;

  required_coins := case
    when auction_row.highest_bidder_id = p_bidder_id
      then p_amount - auction_row.current_bid
    else p_amount
  end;
  perform 1
    from public.wallets
   where user_id in (p_bidder_id, auction_row.highest_bidder_id)
   order by user_id
   for update;
  select coins into bidder_coins
    from public.wallets
   where user_id = p_bidder_id;
  if bidder_coins is null then
    raise exception 'Bidder wallet not found.';
  end if;
  if bidder_coins < required_coins then
    raise exception 'Not enough coins to place this bid.';
  end if;

  if auction_row.highest_bidder_id is not null
    and auction_row.highest_bidder_id <> p_bidder_id then
    update public.wallets
       set coins = coins + auction_row.current_bid, updated_at = now()
     where user_id = auction_row.highest_bidder_id;
  end if;
  update public.wallets
     set coins = coins - required_coins, updated_at = now()
   where user_id = p_bidder_id;
  insert into public.auction_bids (auction_id, bidder_id, amount)
  values (p_auction_id, p_bidder_id, p_amount);
  update public.market_auctions
     set current_bid = p_amount,
         highest_bidder_id = p_bidder_id,
         updated_at = now()
   where id = p_auction_id;

  if auction_row.buyout_price is not null and p_amount = auction_row.buyout_price then
    return public.finalize_market_auction(p_auction_id);
  end if;
  return 'active';
end;
$$;

create function public.cancel_market_auction(p_seller_id uuid, p_auction_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  auction_row public.market_auctions%rowtype;
begin
  select * into auction_row
    from public.market_auctions
   where id = p_auction_id and seller_id = p_seller_id
   for update;
  if not found or auction_row.status <> 'active' then
    return false;
  end if;
  if auction_row.highest_bidder_id is not null then
    raise exception 'An auction with bids cannot be cancelled.';
  end if;
  update public.market_auctions
     set status = 'cancelled', updated_at = now()
   where id = p_auction_id;
  return true;
end;
$$;

create function public.finalize_expired_market_auctions()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  auction_record record;
  finalized_count integer := 0;
begin
  for auction_record in
    select id
      from public.market_auctions
     where status = 'active' and ends_at <= now()
     order by ends_at
  loop
    perform public.finalize_market_auction(auction_record.id);
    finalized_count := finalized_count + 1;
  end loop;
  return finalized_count;
end;
$$;

create function public.request_friendship(p_user_id uuid, p_target_handle text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  target_id uuid;
  low_id uuid;
  high_id uuid;
  existing public.friendships%rowtype;
begin
  select id into target_id
    from public.profiles
   where handle = p_target_handle;
  if target_id is null or target_id = p_user_id then
    raise exception 'User not found or invalid.';
  end if;
  low_id := least(p_user_id, target_id);
  high_id := greatest(p_user_id, target_id);

  select * into existing
    from public.friendships
   where user_low = low_id and user_high = high_id
   for update;
  if found then
    if existing.status = 'accepted' then return 'accepted'; end if;
    if existing.requested_by = target_id then
      update public.friendships
         set status = 'accepted', updated_at = now()
       where user_low = low_id and user_high = high_id;
      return 'accepted';
    end if;
    raise exception 'Friend request already sent.';
  end if;

  insert into public.friendships (user_low, user_high, requested_by)
  values (low_id, high_id, p_user_id);
  return 'pending';
end;
$$;

create function public.respond_friend_request(
  p_user_id uuid,
  p_other_id uuid,
  p_accept boolean
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  low_id uuid := least(p_user_id, p_other_id);
  high_id uuid := greatest(p_user_id, p_other_id);
begin
  if p_user_id = p_other_id then return false; end if;
  if p_accept then
    update public.friendships
       set status = 'accepted', updated_at = now()
     where user_low = low_id and user_high = high_id
       and status = 'pending' and requested_by = p_other_id;
  else
    delete from public.friendships
     where user_low = low_id and user_high = high_id
       and status = 'pending' and requested_by = p_other_id;
  end if;
  return found;
end;
$$;

create function public.remove_friendship(p_user_id uuid, p_other_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  low_id uuid := least(p_user_id, p_other_id);
  high_id uuid := greatest(p_user_id, p_other_id);
begin
  if p_user_id = p_other_id then return false; end if;
  delete from public.friendships
   where user_low = low_id and user_high = high_id and status = 'accepted';
  return found;
end;
$$;

create function public.create_trade_offer(
  p_proposer_id uuid,
  p_recipient_id uuid,
  p_offer_card_ids uuid[],
  p_request_card_ids uuid[]
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  offer_id uuid;
  item_id uuid;
  expected_owner uuid;
  actual_owner uuid;
  card_untradeable boolean;
begin
  if p_proposer_id is null or p_recipient_id is null or p_proposer_id = p_recipient_id
    or coalesce(cardinality(p_offer_card_ids), 0) = 0
    or coalesce(cardinality(p_request_card_ids), 0) = 0 then
    raise exception 'Trade must include both participants and at least one card each.';
  end if;
  if not exists (
    select 1
      from public.friendships
     where status = 'accepted'
       and user_low = least(p_proposer_id, p_recipient_id)
       and user_high = greatest(p_proposer_id, p_recipient_id)
  ) then
    raise exception 'Trades are available between accepted friends only.';
  end if;
  if cardinality(p_offer_card_ids) <> (
    select count(distinct items.item_id) from unnest(p_offer_card_ids) as items(item_id)
  ) or cardinality(p_request_card_ids) <> (
    select count(distinct items.item_id) from unnest(p_request_card_ids) as items(item_id)
  ) then
    raise exception 'Trade card selections cannot contain duplicates.';
  end if;
  if exists (
    select 1
      from unnest(p_offer_card_ids) as offered(item_id)
      join unnest(p_request_card_ids) as requested(item_id) using (item_id)
  ) then
    raise exception 'A card cannot be offered and requested in the same trade.';
  end if;

  for item_id in
    select selected.item_id
      from (
        select unnest(p_offer_card_ids) as item_id
        union
        select unnest(p_request_card_ids) as item_id
      ) selected
     order by selected.item_id
  loop
    perform pg_advisory_xact_lock(hashtextextended(item_id::text, 0));
  end loop;

  for item_id, expected_owner in
    select selected.item_id, selected.owner_id
      from (
        select unnest(p_offer_card_ids) as item_id, p_proposer_id as owner_id
        union all
        select unnest(p_request_card_ids) as item_id, p_recipient_id as owner_id
      ) selected
     order by selected.item_id
  loop
    select inventory.user_id, card.is_untradeable
      into actual_owner, card_untradeable
      from public.user_cards inventory
      join public.cards card on card.id = inventory.card_id
     where inventory.id = item_id
     for update of inventory, card;
    if actual_owner is null or actual_owner <> expected_owner then
      raise exception 'A selected card is not owned by its trade participant.';
    end if;
    if card_untradeable then
      raise exception 'Intransferible cards cannot be traded.';
    end if;
    if exists (
      select 1 from public.market_listings
       where user_card_id = item_id and status = 'active'
    ) or exists (
      select 1 from public.market_auctions
       where user_card_id = item_id and status = 'active'
    ) or exists (
      select 1 from public.trade_items item
        join public.trade_offers offer on offer.id = item.trade_id
       where item.user_card_id = item_id and offer.status = 'pending'
    ) or exists (
      select 1 from public.card_gifts gift
       where gift.user_card_id = item_id and gift.status = 'pending'
    ) then
      raise exception 'A selected card is already reserved in another offer.';
    end if;
  end loop;

  insert into public.trade_offers (proposer_id, recipient_id)
  values (p_proposer_id, p_recipient_id)
  returning id into offer_id;
  insert into public.trade_items (trade_id, owner_id, user_card_id)
  select offer_id, p_proposer_id, selected.item_id
    from unnest(p_offer_card_ids) as selected(item_id);
  insert into public.trade_items (trade_id, owner_id, user_card_id)
  select offer_id, p_recipient_id, selected.item_id
    from unnest(p_request_card_ids) as selected(item_id);
  return offer_id;
end;
$$;

create function public.respond_trade_offer(
  p_user_id uuid,
  p_offer_id uuid,
  p_action text
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  offer_row public.trade_offers%rowtype;
  item_id uuid;
  item_count integer;
begin
  select * into offer_row
    from public.trade_offers
   where id = p_offer_id;
  if not found or offer_row.status <> 'pending' then
    raise exception 'Trade offer is no longer pending.';
  end if;
  if p_action not in ('accept', 'decline', 'cancel') then
    raise exception 'Invalid trade action.';
  end if;
  if (p_action in ('accept', 'decline') and p_user_id <> offer_row.recipient_id)
    or (p_action = 'cancel' and p_user_id <> offer_row.proposer_id) then
    raise exception 'You cannot respond to this trade offer.';
  end if;

  if p_action = 'accept' then
    for item_id in
      select user_card_id from public.trade_items
       where trade_id = p_offer_id
       order by user_card_id
    loop
      perform pg_advisory_xact_lock(hashtextextended(item_id::text, 0));
    end loop;
  end if;

  select * into offer_row
    from public.trade_offers
   where id = p_offer_id
   for update;
  if not found or offer_row.status <> 'pending' then
    raise exception 'Trade offer is no longer pending.';
  end if;
  if offer_row.expires_at <= now() then
    update public.trade_offers
       set status = 'expired', updated_at = now()
     where id = p_offer_id;
    return 'expired';
  end if;

  if p_action in ('decline', 'cancel') then
    update public.trade_offers
       set status = case p_action when 'decline' then 'declined' else 'cancelled' end,
           updated_at = now()
     where id = p_offer_id;
    return p_action;
  end if;

  select count(*) into item_count
    from public.trade_items item
    join public.user_cards inventory on inventory.id = item.user_card_id
    join public.cards card on card.id = inventory.card_id
   where item.trade_id = p_offer_id
     and inventory.user_id = item.owner_id
     and not card.is_untradeable;
  if item_count <> (
    select count(*) from public.trade_items where trade_id = p_offer_id
  ) then
    raise exception 'A trade card is no longer owned or has become untradeable.';
  end if;

  update public.user_cards inventory
     set user_id = case item.owner_id
       when offer_row.proposer_id then offer_row.recipient_id
       else offer_row.proposer_id
     end,
         acquired_via = 'trade'
    from public.trade_items item
   where item.trade_id = p_offer_id and inventory.id = item.user_card_id;
  update public.trade_offers
     set status = 'accepted', updated_at = now()
   where id = p_offer_id;
  return 'accepted';
end;
$$;

create function public.send_card_gift(
  p_sender_id uuid,
  p_recipient_id uuid,
  p_user_card_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  gift_id uuid;
  card_owner_id uuid;
  card_untradeable boolean;
begin
  if p_sender_id is null or p_recipient_id is null or p_sender_id = p_recipient_id then
    raise exception 'Gift recipient is invalid.';
  end if;
  if not exists (
    select 1
      from public.friendships
     where status = 'accepted'
       and user_low = least(p_sender_id, p_recipient_id)
       and user_high = greatest(p_sender_id, p_recipient_id)
  ) then
    raise exception 'Gifts are available between accepted friends only.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user_card_id::text, 0));
  select inventory.user_id, card.is_untradeable
    into card_owner_id, card_untradeable
    from public.user_cards inventory
    join public.cards card on card.id = inventory.card_id
   where inventory.id = p_user_card_id
   for update of inventory, card;
  if card_owner_id is null or card_owner_id <> p_sender_id then
    raise exception 'You do not own this card.';
  end if;
  if card_untradeable then
    raise exception 'Intransferible cards cannot be gifted.';
  end if;
  if exists (
    select 1 from public.market_listings
     where user_card_id = p_user_card_id and status = 'active'
  ) or exists (
    select 1 from public.market_auctions
     where user_card_id = p_user_card_id and status = 'active'
  ) or exists (
    select 1 from public.trade_items item
      join public.trade_offers offer on offer.id = item.trade_id
     where item.user_card_id = p_user_card_id and offer.status = 'pending'
  ) then
    raise exception 'This card is reserved in another offer.';
  end if;

  insert into public.card_gifts (sender_id, recipient_id, user_card_id, status)
  values (p_sender_id, p_recipient_id, p_user_card_id, 'completed')
  returning id into gift_id;
  update public.user_cards
     set user_id = p_recipient_id, acquired_via = 'gift'
   where id = p_user_card_id and user_id = p_sender_id;
  return gift_id;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create trigger ticket_claims_record_quest_progress
  after insert on public.ticket_claims
  for each row execute function public.record_ticket_claim_quest_progress();

create trigger banner_pulls_record_quest_progress
  after insert on public.banner_pulls
  for each row execute function public.record_banner_pull_quest_progress();

create trigger cards_cancel_untradeable_offers
  after update of is_untradeable on public.cards
  for each row execute function public.cancel_untradeable_card_offers();

create trigger market_listings_guard_tradeable_card
  before insert or update of user_card_id, seller_id on public.market_listings
  for each row execute function public.guard_tradeable_card();

create trigger market_auctions_guard_tradeable_card
  before insert or update of user_card_id, seller_id on public.market_auctions
  for each row execute function public.guard_tradeable_card();

create trigger trade_items_guard_tradeable_card
  before insert or update of user_card_id, owner_id on public.trade_items
  for each row execute function public.guard_tradeable_card();

create trigger card_gifts_guard_tradeable_card
  before insert or update of user_card_id, sender_id on public.card_gifts
  for each row execute function public.guard_tradeable_card();

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'profiles', 'wallets', 'ticket_regeneration_state', 'banners', 'market_listings',
    'market_auctions', 'trade_offers', 'friendships', 'card_gifts'
  ]
  loop
    execute format(
      'create trigger %I before update on public.%I for each row execute function public.set_updated_at()',
      table_name || '_set_updated_at',
      table_name
    );
  end loop;
end;
$$;

alter table public.profiles enable row level security;
alter table public.user_roles enable row level security;
alter table public.cards enable row level security;
alter table public.user_cards enable row level security;
alter table public.wallets enable row level security;
alter table public.ticket_regeneration_state enable row level security;
alter table public.ticket_claims enable row level security;
alter table public.advent_calendar_rewards enable row level security;
alter table public.advent_calendar_claims enable row level security;
alter table public.banners enable row level security;
alter table public.banner_rates enable row level security;
alter table public.banner_featured_cards enable row level security;
alter table public.banner_pool_cards enable row level security;
alter table public.banner_pulls enable row level security;
alter table public.daily_quests enable row level security;
alter table public.user_daily_quests enable row level security;
alter table public.minigame_daily_progress enable row level security;
alter table public.minigame_sessions enable row level security;
alter table public.friendships enable row level security;
alter table public.market_listings enable row level security;
alter table public.market_auctions enable row level security;
alter table public.auction_bids enable row level security;
alter table public.trade_offers enable row level security;
alter table public.trade_items enable row level security;
alter table public.card_gifts enable row level security;

create policy "Profiles are visible to their owner"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()));

create policy "Profiles can be updated by their owner"
  on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

revoke update on public.profiles from authenticated;
grant update (display_name, about_me, avatar_url, banner_url, top_card_id)
  on public.profiles to authenticated;

create policy "Users can read their own roles"
  on public.user_roles for select to authenticated
  using (user_id = (select auth.uid()));

create policy "Active cards are publicly readable"
  on public.cards for select to anon, authenticated
  using (is_active or (select public.is_admin()));

create policy "Admins can manage cards"
  on public.cards for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy "Users can read their collection"
  on public.user_cards for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

create policy "Users can read their wallet"
  on public.wallets for select to authenticated
  using (user_id = (select auth.uid()));

create policy "Users can read their ticket claims"
  on public.ticket_claims for select to authenticated
  using (user_id = (select auth.uid()));

create policy "Active banners are publicly readable"
  on public.banners for select to anon, authenticated
  using (is_active or (select public.is_admin()));

create policy "Admins can manage banners"
  on public.banners for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy "Rates for active banners are readable"
  on public.banner_rates for select to anon, authenticated
  using (
    exists (
      select 1 from public.banners b
      where b.id = banner_id and (b.is_active or (select public.is_admin()))
    )
  );

create policy "Admins can manage banner rates"
  on public.banner_rates for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy "Featured cards for active banners are readable"
  on public.banner_featured_cards for select to anon, authenticated
  using (
    exists (
      select 1 from public.banners b
      where b.id = banner_id and (b.is_active or (select public.is_admin()))
    )
  );

create policy "Admins can manage featured cards"
  on public.banner_featured_cards for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy "Pool cards for active banners are readable"
  on public.banner_pool_cards for select to anon, authenticated
  using (
    exists (
      select 1 from public.banners b
      where b.id = banner_id and (b.is_active or (select public.is_admin()))
    )
  );

create policy "Admins can manage banner pools"
  on public.banner_pool_cards for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy "Users can read their banner pulls"
  on public.banner_pulls for select to authenticated
  using (user_id = (select auth.uid()));

create policy "Active quests are publicly readable"
  on public.daily_quests for select to anon, authenticated
  using (is_active or (select public.is_admin()));

create policy "Admins can manage quests"
  on public.daily_quests for all to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy "Users can read their quest progress"
  on public.user_daily_quests for select to authenticated
  using (user_id = (select auth.uid()));

create policy "Users can read their minigame progress"
  on public.minigame_daily_progress for select to authenticated
  using (user_id = (select auth.uid()));

create policy "Friends can read their friendship"
  on public.friendships for select to authenticated
  using (
    user_low = (select auth.uid())
    or user_high = (select auth.uid())
  );

create policy "Active listings are publicly readable"
  on public.market_listings for select to anon, authenticated
  using (status = 'active' or seller_id = (select auth.uid()));

create policy "Active auctions are publicly readable"
  on public.market_auctions for select to anon, authenticated
  using (status = 'active' or seller_id = (select auth.uid()));

create policy "Bids are visible to participants"
  on public.auction_bids for select to authenticated
  using (
    bidder_id = (select auth.uid())
    or exists (
      select 1 from public.market_auctions a
      where a.id = auction_id and a.seller_id = (select auth.uid())
    )
  );

create policy "Trade offers are visible to participants"
  on public.trade_offers for select to authenticated
  using (
    proposer_id = (select auth.uid())
    or recipient_id = (select auth.uid())
  );

create policy "Trade items are visible to trade participants"
  on public.trade_items for select to authenticated
  using (
    owner_id = (select auth.uid())
    or exists (
      select 1
      from public.trade_offers offer
      where offer.id = trade_id
        and (offer.proposer_id = (select auth.uid()) or offer.recipient_id = (select auth.uid()))
    )
  );

create policy "Gifts are visible to their participants"
  on public.card_gifts for select to authenticated
  using (
    sender_id = (select auth.uid())
    or recipient_id = (select auth.uid())
  );

grant usage on schema public to anon, authenticated;
grant select on public.cards, public.banners, public.banner_rates,
  public.banner_featured_cards, public.banner_pool_cards, public.daily_quests,
  public.market_listings, public.market_auctions to anon, authenticated;
grant select on public.profiles, public.user_roles, public.user_cards,
  public.wallets, public.ticket_claims, public.banner_pulls,
  public.user_daily_quests, public.minigame_daily_progress,
  public.friendships, public.auction_bids, public.trade_offers,
  public.trade_items, public.card_gifts to authenticated;
grant select, insert, update on public.advent_calendar_rewards to service_role;
grant select on public.advent_calendar_claims to service_role;
grant update (display_name, about_me, avatar_url, banner_url, top_card_id)
  on public.profiles to authenticated;
grant execute on function public.is_admin() to anon, authenticated;

revoke all on function public.record_daily_quest_progress(uuid, text) from public, anon, authenticated;
revoke all on function public.record_ticket_claim_quest_progress() from public, anon, authenticated;
revoke all on function public.record_banner_pull_quest_progress() from public, anon, authenticated;
revoke all on function public.ensure_user_daily_quests(uuid) from public, anon, authenticated;
revoke all on function public.refresh_ticket_regeneration(uuid) from public, anon, authenticated;
revoke all on function public.claim_drop_tickets(uuid) from public, anon, authenticated;
revoke all on function public.claim_daily_gift(uuid) from public, anon, authenticated;
revoke all on function public.claim_advent_calendar_reward(uuid, integer)
  from public, anon, authenticated;
revoke all on function public.guard_advent_calendar_reward()
  from public, anon, authenticated;
revoke all on function public.claim_daily_quest(uuid, uuid) from public, anon, authenticated;
revoke all on function public.sample_minigame_cards(integer) from public, anon, authenticated;
revoke all on function public.start_minigame_session(uuid, text, boolean, jsonb, jsonb)
  from public, anon, authenticated;
revoke all on function public.submit_minigame_answer(uuid, uuid, jsonb)
  from public, anon, authenticated;
revoke all on function public.pull_banner(uuid, text) from public, anon, authenticated;
revoke all on function public.pull_banner_batch(uuid, text, integer)
  from public, anon, authenticated;
revoke all on function public.admin_save_limited_banner(
  uuid, text, text, text, text, text, boolean, timestamptz, timestamptz,
  integer, integer, jsonb, uuid[], uuid[]
) from public, anon, authenticated;
revoke all on function public.admin_save_permanent_banner_rates(jsonb)
  from public, anon, authenticated;
revoke all on function public.admin_save_permanent_banner(
  text, text, text, boolean, integer, integer, jsonb
) from public, anon, authenticated;
revoke all on function public.create_market_listing(uuid, uuid, bigint)
  from public, anon, authenticated;
revoke all on function public.cancel_market_listing(uuid, uuid)
  from public, anon, authenticated;
revoke all on function public.buy_market_listing(uuid, uuid)
  from public, anon, authenticated;
revoke all on function public.create_market_auction(uuid, uuid, bigint, bigint, integer)
  from public, anon, authenticated;
revoke all on function public.finalize_market_auction(uuid)
  from public, anon, authenticated;
revoke all on function public.place_market_auction_bid(uuid, uuid, bigint)
  from public, anon, authenticated;
revoke all on function public.cancel_market_auction(uuid, uuid)
  from public, anon, authenticated;
revoke all on function public.finalize_expired_market_auctions()
  from public, anon, authenticated;
revoke all on function public.request_friendship(uuid, text)
  from public, anon, authenticated;
revoke all on function public.respond_friend_request(uuid, uuid, boolean)
  from public, anon, authenticated;
revoke all on function public.remove_friendship(uuid, uuid)
  from public, anon, authenticated;
revoke all on function public.create_trade_offer(uuid, uuid, uuid[], uuid[])
  from public, anon, authenticated;
revoke all on function public.respond_trade_offer(uuid, uuid, text)
  from public, anon, authenticated;
revoke all on function public.send_card_gift(uuid, uuid, uuid)
  from public, anon, authenticated;

grant execute on function public.ensure_user_daily_quests(uuid) to service_role;
grant execute on function public.refresh_ticket_regeneration(uuid) to service_role;
grant execute on function public.claim_drop_tickets(uuid) to service_role;
grant execute on function public.claim_daily_gift(uuid) to service_role;
grant execute on function public.claim_advent_calendar_reward(uuid, integer) to service_role;
grant execute on function public.claim_daily_quest(uuid, uuid) to service_role;
grant execute on function public.sample_minigame_cards(integer) to service_role;
grant execute on function public.start_minigame_session(uuid, text, boolean, jsonb, jsonb)
  to service_role;
grant execute on function public.submit_minigame_answer(uuid, uuid, jsonb)
  to service_role;
grant execute on function public.pull_banner(uuid, text) to service_role;
grant execute on function public.pull_banner_batch(uuid, text, integer) to service_role;
grant execute on function public.admin_save_limited_banner(
  uuid, text, text, text, text, text, boolean, timestamptz, timestamptz,
  integer, integer, jsonb, uuid[], uuid[]
) to service_role;
grant execute on function public.admin_save_permanent_banner_rates(jsonb)
  to service_role;
grant execute on function public.admin_save_permanent_banner(
  text, text, text, boolean, integer, integer, jsonb
) to service_role;
grant execute on function public.create_market_listing(uuid, uuid, bigint)
  to service_role;
grant execute on function public.cancel_market_listing(uuid, uuid)
  to service_role;
grant execute on function public.buy_market_listing(uuid, uuid)
  to service_role;
grant execute on function public.create_market_auction(uuid, uuid, bigint, bigint, integer)
  to service_role;
grant execute on function public.finalize_market_auction(uuid)
  to service_role;
grant execute on function public.place_market_auction_bid(uuid, uuid, bigint)
  to service_role;
grant execute on function public.cancel_market_auction(uuid, uuid)
  to service_role;
grant execute on function public.finalize_expired_market_auctions()
  to service_role;
grant execute on function public.request_friendship(uuid, text)
  to service_role;
grant execute on function public.respond_friend_request(uuid, uuid, boolean)
  to service_role;
grant execute on function public.remove_friendship(uuid, uuid)
  to service_role;
grant execute on function public.create_trade_offer(uuid, uuid, uuid[], uuid[])
  to service_role;
grant execute on function public.respond_trade_offer(uuid, uuid, text)
  to service_role;
grant execute on function public.send_card_gift(uuid, uuid, uuid)
  to service_role;

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'profile-media',
  'profile-media',
  true,
  5242880,
  array['image/gif', 'image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set
  name = excluded.name,
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "Users can upload their own profile images"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'profile-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "Users can delete their own profile images"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'profile-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'advent-calendar-media',
  'advent-calendar-media',
  true,
  5242880,
  array['image/gif', 'image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set
  name = excluded.name,
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "Admins can upload advent calendar backgrounds"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'advent-calendar-media'
    and (select public.is_admin())
  );

create policy "Admins can view advent calendar backgrounds"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'advent-calendar-media'
    and (select public.is_admin())
  );

create policy "Admins can delete advent calendar backgrounds"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'advent-calendar-media'
    and (select public.is_admin())
  );

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'banner-media',
  'banner-media',
  true,
  5242880,
  array['image/gif', 'image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set
  name = excluded.name,
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "Admins can upload banner backgrounds"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'banner-media'
    and (select public.is_admin())
  );

create policy "Admins can view banner backgrounds"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'banner-media'
    and (select public.is_admin())
  );

create policy "Admins can delete banner backgrounds"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'banner-media'
    and (select public.is_admin())
  );

commit;
