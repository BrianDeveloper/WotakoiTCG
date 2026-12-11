begin;

-- 1. Equipable profile items (titles now; avatar_frame / card_frame extensible later)
create table if not exists public.profile_items (
  id uuid primary key default gen_random_uuid(),
  item_type text not null check (item_type in ('title', 'avatar_frame', 'card_frame')),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  description text not null default '' check (char_length(description) <= 300),
  display_text text check (char_length(btrim(display_text)) between 1 and 60),
  image_url text,
  color text not null default '#7c3aed',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists profile_items_type_idx on public.profile_items (item_type) where is_active;

-- Items owned by each user
create table if not exists public.user_profile_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  item_id uuid not null references public.profile_items (id) on delete cascade,
  acquired_at timestamptz not null default now(),
  acquired_via text not null default 'earned' check (acquired_via in ('earned', 'admin_grant', 'event', 'gift')),
  unique (user_id, item_id)
);

create index if not exists user_profile_items_owner_idx on public.user_profile_items (user_id, acquired_at desc);

-- Currently equipped item per type per user (one equipped per item_type)
create table if not exists public.user_equipped_profile_items (
  user_id uuid not null references auth.users (id) on delete cascade,
  item_type text not null check (item_type in ('title', 'avatar_frame', 'card_frame')),
  item_id uuid not null references public.profile_items (id) on delete cascade,
  equipped_at timestamptz not null default now(),
  primary key (user_id, item_type)
);

-- 2. Franchise medals (admin-configurable per series)
create table if not exists public.franchise_medals (
  id uuid primary key default gen_random_uuid(),
  series_name text not null unique check (char_length(btrim(series_name)) between 1 and 120),
  center_image_url text,
  primary_color text not null default '#7c3aed',
  accent_color text not null default '#fbbf24',
  frame_style text not null default 'classic' check (frame_style in ('classic', 'ornate', 'modern')),
  unlockable_title_id uuid references public.profile_items (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. Franchise milestones (25%, 50%, 100%) with escalated rewards
create table if not exists public.franchise_milestones (
  id uuid primary key default gen_random_uuid(),
  franchise_id uuid not null references public.franchise_medals (id) on delete cascade,
  milestone_pct integer not null check (milestone_pct in (25, 50, 100)),
  reward_tickets integer not null default 0 check (reward_tickets >= 0),
  reward_coins bigint not null default 0 check (reward_coins >= 0),
  title_item_id uuid references public.profile_items (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (franchise_id, milestone_pct)
);

-- 4. Medals earned by user (100% completion of a franchise)
create table if not exists public.user_franchise_medals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  franchise_id uuid not null references public.franchise_medals (id) on delete cascade,
  medal_earned boolean not null default false,
  medal_earned_at timestamptz,
  unique (user_id, franchise_id)
);

create index if not exists user_franchise_medals_user_idx on public.user_franchise_medals (user_id);

-- 5. Milestone claims (prevents duplicate rewards across catalog changes)
create table if not exists public.user_franchise_milestone_claims (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  franchise_id uuid not null references public.franchise_medals (id) on delete cascade,
  milestone_pct integer not null check (milestone_pct in (25, 50, 100)),
  claimed_at timestamptz not null default now(),
  unique (user_id, franchise_id, milestone_pct)
);

create index if not exists user_franchise_milestone_claims_user_idx on public.user_franchise_milestone_claims (user_id);

-- RLS
alter table public.profile_items enable row level security;
alter table public.user_profile_items enable row level security;
alter table public.user_equipped_profile_items enable row level security;
alter table public.franchise_medals enable row level security;
alter table public.franchise_milestones enable row level security;
alter table public.user_franchise_medals enable row level security;
alter table public.user_franchise_milestone_claims enable row level security;

-- Profile items: public read, admin write
drop policy if exists "Anyone can read active profile items" on public.profile_items;
create policy "Anyone can read active profile items"
  on public.profile_items for select
  to authenticated
  using (is_active);

drop policy if exists "Admins manage profile items" on public.profile_items;
create policy "Admins manage profile items"
  on public.profile_items for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- User profile items: owners manage their own
drop policy if exists "Users manage their own profile items" on public.user_profile_items;
create policy "Users manage their own profile items"
  on public.user_profile_items for all
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Equipped profile items: owners manage their own
drop policy if exists "Users manage their own equipped items" on public.user_equipped_profile_items;
create policy "Users manage their own equipped items"
  on public.user_equipped_profile_items for all
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Franchise medals: public read, admin write
drop policy if exists "Anyone can read franchise medals" on public.franchise_medals;
create policy "Anyone can read franchise medals"
  on public.franchise_medals for select
  to authenticated
  using (true);

drop policy if exists "Admins manage franchise medals" on public.franchise_medals;
create policy "Admins manage franchise medals"
  on public.franchise_medals for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- Franchise milestones: public read, admin write
drop policy if exists "Anyone can read franchise milestones" on public.franchise_milestones;
create policy "Anyone can read franchise milestones"
  on public.franchise_milestones for select
  to authenticated
  using (true);

drop policy if exists "Admins manage franchise milestones" on public.franchise_milestones;
create policy "Admins manage franchise milestones"
  on public.franchise_milestones for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- User franchise medals: owners read their own, public read earned medals
drop policy if exists "Users read their own franchise medals" on public.user_franchise_medals;
create policy "Users read their own franchise medals"
  on public.user_franchise_medals for select
  to authenticated
  using (user_id = (select auth.uid()));

-- User milestone claims: owners read their own
drop policy if exists "Users read their own milestone claims" on public.user_franchise_milestone_claims;
create policy "Users read their own milestone claims"
  on public.user_franchise_milestone_claims for select
  to authenticated
  using (user_id = (select auth.uid()));

-- Grants
grant select, insert, update, delete on public.profile_items to authenticated;
grant select, insert, update, delete on public.user_profile_items to authenticated;
grant select, insert, update, delete on public.user_equipped_profile_items to authenticated;
grant select, insert, update, delete on public.franchise_medals to authenticated;
grant select, insert, update, delete on public.franchise_milestones to authenticated;
grant select, insert, update, delete on public.user_franchise_medals to authenticated;
grant select, insert, update, delete on public.user_franchise_milestone_claims to authenticated;
grant all on public.profile_items, public.user_profile_items, public.user_equipped_profile_items,
  public.franchise_medals, public.franchise_milestones, public.user_franchise_medals,
  public.user_franchise_milestone_claims to service_role;

-- Updated-at triggers
drop trigger if exists profile_items_set_updated_at on public.profile_items;
create trigger profile_items_set_updated_at
  before update on public.profile_items
  for each row execute function public.set_updated_at();

drop trigger if exists franchise_medals_set_updated_at on public.franchise_medals;
create trigger franchise_medals_set_updated_at
  before update on public.franchise_medals
  for each row execute function public.set_updated_at();

drop trigger if exists franchise_milestones_set_updated_at on public.franchise_milestones;
create trigger franchise_milestones_set_updated_at
  before update on public.franchise_milestones
  for each row execute function public.set_updated_at();

commit;
