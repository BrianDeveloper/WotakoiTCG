begin;

drop trigger if exists advent_calendar_rewards_guard_claimed on public.advent_calendar_rewards;

update public.market_listings
   set status = 'cancelled',
       updated_at = now()
 where status = 'active';

commit;
