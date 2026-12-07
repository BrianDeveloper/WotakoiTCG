begin;

drop function if exists public.claim_advent_calendar_reward(uuid, integer);

create or replace function public.claim_advent_calendar_reward(p_user_id uuid, p_day integer)
returns table (
  event_year integer,
  day_of_month integer,
  tickets_granted integer,
  coins_granted bigint,
  claimed_at timestamptz
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  now_utc timestamptz := now() at time zone 'UTC';
  year_value integer := extract(year from now_utc)::integer;
  month_value integer := extract(month from now_utc)::integer;
  day_value integer := extract(day from now_utc)::integer;
  reward_row public.advent_calendar_rewards%rowtype;
  wallet_row public.wallets%rowtype;
  claim_time timestamptz;
begin
  if month_value <> 12 then
    raise exception 'The advent calendar is only available in December.' using errcode = 'P0001';
  end if;
  if p_day < 1 or p_day > 31 or p_day > day_value then
    raise exception 'This advent calendar day is not available yet.' using errcode = 'P0001';
  end if;

  select * into reward_row
    from public.advent_calendar_rewards
   where public.advent_calendar_rewards.day_of_month = p_day;
  if not found then
    raise exception 'Advent calendar reward configuration is missing.';
  end if;

  select * into wallet_row
    from public.wallets
   where user_id = p_user_id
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
    raise exception 'This advent calendar reward was already claimed.' using errcode = 'P0001';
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

revoke all on function public.claim_advent_calendar_reward(uuid, integer) from public, anon, authenticated;
grant execute on function public.claim_advent_calendar_reward(uuid, integer) to service_role;

notify pgrst, 'reload schema';

commit;
