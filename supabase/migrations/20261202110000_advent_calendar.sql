begin;

create table public.advent_calendar_rewards (
  day_of_month integer primary key check (day_of_month between 1 and 31),
  reward_tickets integer not null default 0 check (reward_tickets >= 0),
  reward_coins bigint not null default 0 check (reward_coins >= 0),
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

alter table public.advent_calendar_rewards enable row level security;
alter table public.advent_calendar_claims enable row level security;
grant select, insert, update on public.advent_calendar_rewards to service_role;
grant select on public.advent_calendar_claims to service_role;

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

revoke all on function public.claim_advent_calendar_reward(uuid, integer)
  from public, anon, authenticated;
revoke all on function public.guard_advent_calendar_reward()
  from public, anon, authenticated;
grant execute on function public.claim_advent_calendar_reward(uuid, integer) to service_role;

commit;
