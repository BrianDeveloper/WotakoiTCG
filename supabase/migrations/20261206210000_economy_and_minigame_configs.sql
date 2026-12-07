begin;

-- 1. Remove hardcoded 100-ticket wallet inventory cap and fixed 3-ticket pending cap
alter table public.wallets
  drop constraint if exists wallets_tickets_check;
alter table public.wallets
  add constraint wallets_tickets_check check (tickets >= 0);

alter table public.ticket_regeneration_state
  drop constraint if exists ticket_regeneration_state_pending_tickets_check;
alter table public.ticket_regeneration_state
  add constraint ticket_regeneration_state_pending_tickets_check check (pending_tickets >= 0);

-- 2. Global economy settings (singleton row id = 1)
create table if not exists public.economy_settings (
  id integer primary key default 1 check (id = 1),
  drop_daily_limit integer not null default 100 check (drop_daily_limit between 1 and 10000),
  drop_interval_minutes integer not null default 5 check (drop_interval_minutes between 1 and 1440),
  drop_max_pending integer not null default 3 check (drop_max_pending between 1 and 100),
  daily_gift_tickets integer not null default 10 check (daily_gift_tickets between 1 and 1000),
  updated_at timestamptz not null default now()
);

insert into public.economy_settings (
  id,
  drop_daily_limit,
  drop_interval_minutes,
  drop_max_pending,
  daily_gift_tickets
)
values (1, 100, 5, 3, 10)
on conflict (id) do nothing;

alter table public.economy_settings enable row level security;

drop policy if exists "Authenticated users can read economy settings" on public.economy_settings;
create policy "Authenticated users can read economy settings"
  on public.economy_settings
  for select
  to authenticated
  using (true);

-- 3. Minigame configs table (editable from Admin)
create table if not exists public.minigame_configs (
  game_code text primary key check (
    game_code in ('guess_character', 'silhouette_express', 'memory', 'series_trivia')
  ),
  title text not null check (char_length(btrim(title)) between 1 and 80),
  description text not null default '' check (char_length(description) <= 300),
  reward_type text not null default 'coins' check (reward_type in ('tickets', 'coins', 'both')),
  reward_tickets integer not null default 0 check (reward_tickets between 0 and 1000),
  reward_coins integer not null default 0 check (reward_coins between 0 and 100000),
  rounds_count integer not null default 1 check (rounds_count between 1 and 20),
  time_limit_seconds integer not null default 0 check (time_limit_seconds between 0 and 3600),
  attempts_limit integer not null default 5 check (attempts_limit between 1 and 15),
  pairs_count integer not null default 6 check (pairs_count between 2 and 12),
  is_active boolean not null default true,
  updated_at timestamptz not null default now(),
  constraint minigame_configs_reward_positive check (reward_tickets > 0 or reward_coins > 0)
);

insert into public.minigame_configs (
  game_code,
  title,
  description,
  reward_type,
  reward_tickets,
  reward_coins,
  rounds_count,
  time_limit_seconds,
  attempts_limit,
  pairs_count,
  is_active
)
values
  (
    'guess_character',
    'Adivina el personaje',
    'Descubre quién es con intentos y pistas progresivas antes de quedarte sin oportunidades.',
    'coins',
    0,
    120,
    1,
    0,
    5,
    6,
    true
  ),
  (
    'silhouette_express',
    'Silueta Express',
    'Reconoce al personaje por su versión en negativo en rondas rápidas diarias.',
    'coins',
    0,
    60,
    3,
    0,
    1,
    6,
    true
  ),
  (
    'memory',
    'Memorama',
    'Encuentra todas las parejas del tablero antes de que termine el tiempo. Menos movimientos = mayor premio.',
    'coins',
    0,
    50,
    1,
    180,
    1,
    6,
    true
  ),
  (
    'series_trivia',
    'Trivia de series',
    'Observa cada carta y elige a qué serie pertenece para ganar recompensas.',
    'coins',
    0,
    50,
    5,
    0,
    1,
    6,
    true
  )
on conflict (game_code) do nothing;

alter table public.minigame_configs enable row level security;

drop policy if exists "Authenticated users can read minigame configs" on public.minigame_configs;
create policy "Authenticated users can read minigame configs"
  on public.minigame_configs
  for select
  to authenticated
  using (true);

alter table public.minigame_daily_progress
  add column if not exists tickets_earned integer not null default 0 check (tickets_earned >= 0);

alter table public.minigame_sessions
  add column if not exists reward_tickets integer not null default 0 check (reward_tickets >= 0);

-- 4. Deterministic ticket regeneration & source-only daily limit
drop function if exists public.refresh_ticket_regeneration(uuid);

create or replace function public.refresh_ticket_regeneration(p_user_id uuid)
returns table (
  pending_tickets integer,
  seconds_to_next integer,
  max_pending integer,
  interval_minutes integer,
  daily_claimed integer,
  daily_limit integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  state_row public.ticket_regeneration_state%rowtype;
  settings_row public.economy_settings%rowtype;
  interval_secs integer;
  elapsed_seconds numeric;
  elapsed_ticks integer;
  new_pending integer;
  new_last_generated timestamptz;
  now_value timestamptz := now();
  utc_day date := (now_value at time zone 'utc')::date;
  claimed_today integer := 0;
begin
  select * into settings_row
    from public.economy_settings
   where id = 1;
  if not found then
    settings_row.drop_daily_limit := 100;
    settings_row.drop_interval_minutes := 5;
    settings_row.drop_max_pending := 3;
    settings_row.daily_gift_tickets := 10;
  end if;

  interval_secs := settings_row.drop_interval_minutes * 60;

  select * into state_row
    from public.ticket_regeneration_state
   where user_id = p_user_id
   for update;

  if not found then
    raise exception 'Ticket regeneration state does not exist.';
  end if;

  select coalesce(sum(claim.tickets_granted), 0)::integer
    into claimed_today
    from public.ticket_claims claim
   where claim.user_id = p_user_id
     and claim.claim_type = 'drop'
     and (claim.claimed_at at time zone 'utc')::date = utc_day;

  if state_row.pending_tickets >= settings_row.drop_max_pending then
    update public.ticket_regeneration_state
       set last_generated_at = now_value,
           updated_at = now_value
     where user_id = p_user_id;

    return query select
      state_row.pending_tickets,
      0,
      settings_row.drop_max_pending,
      settings_row.drop_interval_minutes,
      claimed_today,
      settings_row.drop_daily_limit;
    return;
  end if;

  elapsed_seconds := greatest(0, extract(epoch from (now_value - state_row.last_generated_at)));
  elapsed_ticks := floor(elapsed_seconds / interval_secs)::integer;

  if elapsed_ticks > 0 then
    new_pending := least(settings_row.drop_max_pending, state_row.pending_tickets + elapsed_ticks);
    new_last_generated := case
      when new_pending >= settings_row.drop_max_pending then now_value
      else state_row.last_generated_at + make_interval(secs => elapsed_ticks * interval_secs)
    end;

    update public.ticket_regeneration_state
       set pending_tickets = new_pending,
           last_generated_at = new_last_generated,
           updated_at = now_value
     where user_id = p_user_id;

    state_row.pending_tickets := new_pending;
    state_row.last_generated_at := new_last_generated;
  end if;

  return query
  select
    state_row.pending_tickets,
    case
      when state_row.pending_tickets >= settings_row.drop_max_pending then 0
      else greatest(
        0,
        ceil(interval_secs - extract(epoch from (now_value - state_row.last_generated_at)))::integer
      )
    end,
    settings_row.drop_max_pending,
    settings_row.drop_interval_minutes,
    claimed_today,
    settings_row.drop_daily_limit;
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
  settings_row public.economy_settings%rowtype;
  now_value timestamptz := now();
  utc_day date := (now_value at time zone 'utc')::date;
  claimed_today integer := 0;
  remaining_daily integer := 0;
  granted integer;
  new_pending integer;
  was_full boolean := false;
begin
  perform public.refresh_ticket_regeneration(p_user_id);

  select * into settings_row
    from public.economy_settings
   where id = 1;
  if not found then
    settings_row.drop_daily_limit := 100;
    settings_row.drop_interval_minutes := 5;
    settings_row.drop_max_pending := 3;
    settings_row.daily_gift_tickets := 10;
  end if;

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

  select coalesce(sum(claim.tickets_granted), 0)::integer
    into claimed_today
    from public.ticket_claims claim
   where claim.user_id = p_user_id
     and claim.claim_type = 'drop'
     and (claim.claimed_at at time zone 'utc')::date = utc_day;

  remaining_daily := greatest(0, settings_row.drop_daily_limit - claimed_today);
  if remaining_daily <= 0 then
    raise exception 'Has alcanzado el límite diario de recolección por recarga.' using errcode = 'P0001';
  end if;

  if state_row.pending_tickets <= 0 then
    raise exception 'No hay tickets listos para reclamar.' using errcode = 'P0001';
  end if;

  was_full := state_row.pending_tickets >= settings_row.drop_max_pending;
  granted := least(state_row.pending_tickets, remaining_daily);
  new_pending := state_row.pending_tickets - granted;

  update public.wallets
     set tickets = tickets + granted,
         updated_at = now_value
   where user_id = p_user_id;

  -- Keep partial progress timestamp unless the accumulator was paused at max capacity and is now resuming
  update public.ticket_regeneration_state
     set pending_tickets = new_pending,
         last_generated_at = case
           when was_full and new_pending < settings_row.drop_max_pending then now_value
           else state_row.last_generated_at
         end,
         updated_at = now_value
   where user_id = p_user_id;

  insert into public.ticket_claims (user_id, claim_type, tickets_granted)
  values (p_user_id, 'drop', granted);

  return granted;
end;
$$;

-- 5. Remove 100-ticket wallet cap from daily gift, daily quests, and advent calendar
create or replace function public.claim_daily_gift(p_user_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  wallet_row public.wallets%rowtype;
  settings_row public.economy_settings%rowtype;
  granted integer;
begin
  select * into settings_row
    from public.economy_settings
   where id = 1;
  if not found then
    settings_row.daily_gift_tickets := 10;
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
      from public.ticket_claims claim
     where claim.user_id = p_user_id
       and claim.claim_type = 'daily_gift'
       and claim.claimed_at > now() - interval '24 hours'
  ) then
    raise exception 'The daily gift is not ready yet.' using errcode = 'P0001';
  end if;

  granted := settings_row.daily_gift_tickets;

  update public.wallets
     set tickets = tickets + granted,
         updated_at = now()
   where user_id = p_user_id;

  insert into public.ticket_claims (user_id, claim_type, tickets_granted)
  values (p_user_id, 'daily_gift', granted);

  return granted;
end;
$$;

drop function if exists public.claim_daily_quest(uuid, uuid);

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
    raise exception 'Daily quest is not available.' using errcode = 'P0001';
  end if;

  perform public.ensure_user_daily_quests(p_user_id);
  select * into progress_row
    from public.user_daily_quests
   where user_id = p_user_id
     and quest_id = p_quest_id
     and quest_day = (now() at time zone 'utc')::date
   for update;
  if not found or progress_row.progress < quest_row.target or progress_row.is_claimed then
    raise exception 'Daily quest is not complete or was already claimed.' using errcode = 'P0001';
  end if;

  select * into wallet_row
    from public.wallets
   where user_id = p_user_id
   for update;
  if not found then
    raise exception 'Ticket wallet does not exist.';
  end if;

  tickets_granted := quest_row.reward_tickets;
  coins_granted := quest_row.reward_coins;

  update public.wallets
     set tickets = tickets + tickets_granted,
         coins = coins + coins_granted,
         updated_at = now()
   where user_id = p_user_id;

  update public.user_daily_quests
     set is_claimed = true,
         claimed_at = now()
   where user_id = p_user_id
     and quest_id = p_quest_id
     and quest_day = (now() at time zone 'utc')::date;

  return next;
end;
$$;

drop function if exists public.claim_advent_calendar_reward(uuid, integer);

create or replace function public.claim_advent_calendar_reward(p_user_id uuid, p_day integer)
returns table (
  event_year integer,
  day_of_month integer,
  tickets_granted integer,
  coins_granted integer,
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

-- 6. Dynamic minigame_configs in start_minigame_session and submit_minigame_answer
create or replace function public.start_minigame_session(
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
  config_row public.minigame_configs%rowtype;
  session_row public.minigame_sessions%rowtype;
  session_id uuid;
  game_plays integer := 0;
  session_expiry timestamptz;
begin
  if p_is_practice is distinct from false then
    raise exception 'Practice mode is not available.';
  end if;

  if p_user_id is null
    or p_game_code is null
    or p_game_code not in ('guess_character', 'silhouette_express', 'memory', 'series_trivia')
    or p_public_payload is null
    or p_solution is null
    or jsonb_typeof(p_public_payload) <> 'object'
    or jsonb_typeof(p_solution) <> 'object' then
    raise exception 'Invalid minigame session request.';
  end if;

  select * into config_row
    from public.minigame_configs
   where game_code = p_game_code;
  if not found or not config_row.is_active then
    raise exception 'Este minijuego no está disponible en este momento.' using errcode = 'P0001';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(
      p_user_id::text || ':minigame:' || p_game_code || ':' || current_day::text || ':false',
      0
    )
  );

  select * into session_row
    from public.minigame_sessions
   where user_id = p_user_id
     and game_code = p_game_code
     and play_day = current_day
     and is_practice = false
     and status = 'active'
   for update;
  if found then
    if session_row.expires_at <= now() then
      update public.minigame_sessions
         set status = 'expired',
             reward_coins = 0,
             reward_tickets = 0,
             completed_at = coalesce(completed_at, now()),
             updated_at = now()
       where id = session_row.id;

      if session_row.game_code = 'memory' or config_row.time_limit_seconds > 0 then
        insert into public.minigame_daily_progress (user_id, game_code, play_day)
        values (p_user_id, session_row.game_code, session_row.play_day)
        on conflict (user_id, game_code, play_day) do nothing;

        update public.minigame_daily_progress
           set plays = plays + 1,
               completed_at = coalesce(completed_at, now())
         where user_id = p_user_id
           and game_code = session_row.game_code
           and play_day = session_row.play_day;
      end if;
    else
      return jsonb_build_object(
        'sessionId', session_row.id,
        'publicState', session_row.public_payload,
        'state', session_row.state,
        'expiresAt', session_row.expires_at,
        'serverNow', now()
      );
    end if;
  end if;

  select coalesce(progress.plays, 0)
    into game_plays
    from public.minigame_daily_progress progress
   where progress.user_id = p_user_id
     and progress.game_code = p_game_code
     and progress.play_day = current_day;
  game_plays := coalesce(game_plays, 0);

  if game_plays > 0 then
    raise exception 'The daily reward for this minigame has been used.' using errcode = 'P0001';
  end if;

  session_expiry := case
    when config_row.time_limit_seconds > 0 then
      least(((current_day + 1)::timestamp at time zone 'UTC'), now() + make_interval(secs => config_row.time_limit_seconds))
    else
      ((current_day + 1)::timestamp at time zone 'UTC')
  end;

  insert into public.minigame_sessions (
    user_id, game_code, play_day, is_practice,
    public_payload, solution, state, expires_at
  )
  values (
    p_user_id, p_game_code, current_day, false,
    p_public_payload, p_solution, '{}'::jsonb, session_expiry
  )
  returning id into session_id;

  return jsonb_build_object(
    'sessionId', session_id,
    'publicState', p_public_payload,
    'state', '{}'::jsonb,
    'expiresAt', session_expiry,
    'serverNow', now()
  );
end;
$$;

create or replace function public.submit_minigame_answer(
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
  config_row public.minigame_configs%rowtype;
  current_day date := (now() at time zone 'utc')::date;
  answer_text text;
  expected_answer text;
  hint_text text;
  hints_array jsonb;
  guesses_array jsonb;
  current_round integer := 0;
  total_rounds integer := 1;
  current_attempt integer := 0;
  attempts_limit integer := 5;
  correct_count integer := 0;
  current_moves integer := 0;
  pairs_total integer := 6;
  reward_ratio numeric := 0;
  coins_awarded integer := 0;
  tickets_awarded integer := 0;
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
  is_timeout_request boolean := false;
  next_payload jsonb;
  new_state jsonb;
  score_coins integer := 0;
  score_tickets integer := 0;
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

  select * into config_row
    from public.minigame_configs
   where game_code = session_row.game_code;
  if not found then
    raise exception 'Minigame configuration is missing.';
  end if;

  is_timeout_request := (p_answer->>'timeout') = 'true';
  if is_timeout_request then
    if session_row.game_code <> 'memory' and config_row.time_limit_seconds <= 0 then
      raise exception 'Timeout action is not valid for this minigame.';
    end if;
    if session_row.expires_at > now() + interval '2 seconds' then
      raise exception 'Timer has not expired yet.';
    end if;
  end if;

  if session_row.play_day <> current_day or session_row.expires_at <= now() or is_timeout_request then
    current_moves := coalesce((session_row.state->>'moves')::integer, 0);
    update public.minigame_sessions
       set status = 'expired',
           reward_coins = 0,
           reward_tickets = 0,
           completed_at = coalesce(completed_at, now()),
           updated_at = now()
     where id = p_session_id;

    if (session_row.game_code = 'memory' or config_row.time_limit_seconds > 0) and session_row.play_day = current_day then
      insert into public.minigame_daily_progress (user_id, game_code, play_day)
      values (p_user_id, session_row.game_code, session_row.play_day)
      on conflict (user_id, game_code, play_day) do nothing;

      update public.minigame_daily_progress
         set plays = plays + 1,
             completed_at = coalesce(completed_at, now())
       where user_id = p_user_id
         and game_code = session_row.game_code
         and play_day = session_row.play_day;

      return jsonb_build_object(
        'complete', true,
        'failed', true,
        'timedOut', true,
        'coinsAwarded', 0,
        'ticketsAwarded', 0,
        'moves', current_moves,
        'practice', false,
        'dailyReward', false
      );
    end if;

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

    pairs_total := greatest(1, jsonb_array_length(board_payload) / 2);
    current_moves := coalesce((session_row.state->>'moves')::integer, 0);
    matched_indices := coalesce(session_row.state->'matched', '[]'::jsonb);
    matched_cards := coalesce(session_row.state->'matchedCards', '[]'::jsonb);
    if matched_indices @> jsonb_build_array(memory_index) then
      return jsonb_build_object(
        'complete', false, 'ignored', true, 'moves', current_moves, 'matchedIndices', matched_indices
      );
    end if;

    first_index := nullif(session_row.state->>'firstIndex', 'null')::integer;
    if first_index is null then
      new_state := jsonb_set(new_state, '{firstIndex}', to_jsonb(memory_index), true);
      new_state := jsonb_set(new_state, '{firstCard}', board_payload->memory_index->'card', true);
      new_state := jsonb_set(new_state, '{moves}', to_jsonb(current_moves), true);
      update public.minigame_sessions
         set state = new_state, updated_at = now()
       where id = p_session_id;
      return jsonb_build_object(
        'complete', false,
        'moves', current_moves,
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
        'moves', current_moves,
        'revealed', jsonb_build_array(jsonb_build_object(
          'index', memory_index,
          'card', session_row.state->'firstCard'
        )),
        'matchedIndices', matched_indices
      );
    end if;

    current_moves := current_moves + 1;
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
    new_state := jsonb_set(new_state, '{moves}', to_jsonb(current_moves), true);
    is_complete := jsonb_array_length(matched_indices) = jsonb_array_length(board_payload);

    if is_complete then
      reward_ratio := case
        when current_moves <= pairs_total + 2 then 1.0
        when current_moves <= pairs_total + 4 then 0.8
        when current_moves <= pairs_total + 7 then 0.6
        when current_moves <= pairs_total + 10 then 0.4
        else 0.25
      end;
    end if;

    next_payload := jsonb_build_object(
      'complete', is_complete,
      'correct', is_complete,
      'matched', cards_matched,
      'moves', current_moves,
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
      attempts_limit := greatest(1, coalesce((session_row.public_payload->>'attemptLimit')::integer, config_row.attempts_limit));
      current_attempt := coalesce((session_row.state->>'attempts')::integer, 0) + 1;
      hints_array := coalesce(session_row.state->'hints', '[]'::jsonb);
      guesses_array := coalesce(session_row.state->'guesses', '[]'::jsonb) || jsonb_build_array(answer_text);
      expected_answer := session_row.solution->>'answer';
      is_correct := lower(answer_text) = lower(btrim(expected_answer));
      is_complete := is_correct or current_attempt >= attempts_limit;
      correct_count := case when is_correct then 1 else 0 end;

      if is_correct then
        if attempts_limit <= 1 then
          reward_ratio := 1.0;
        else
          reward_ratio := greatest(0.3, 1.0 - ((current_attempt - 1)::numeric / attempts_limit::numeric) * 0.7);
        end if;
      elsif is_complete then
        reward_ratio := 0;
      else
        hint_text := case current_attempt
          when 1 then 'Pertenece a la serie: ' || coalesce(session_row.solution->>'seriesName', 'una serie del club')
          when 2 then 'Empieza con: ' || left(expected_answer, 1)
          when 3 then 'Tiene ' || char_length(expected_answer)::text || ' caracteres.'
          else 'Patrón: ' || left(expected_answer, 1)
            || repeat('·', greatest(char_length(expected_answer) - 2, 0))
            || right(expected_answer, 1)
        end;
        hints_array := hints_array || jsonb_build_array(hint_text);
      end if;

      new_state := jsonb_build_object(
        'attempts', current_attempt,
        'hints', hints_array,
        'guesses', guesses_array
      );
      next_payload := jsonb_build_object(
        'complete', is_complete,
        'correct', is_correct,
        'attempts', current_attempt,
        'hint', hint_text,
        'hints', hints_array,
        'guesses', guesses_array,
        'answer', case when is_complete then expected_answer else null end,
        'seriesName', case when is_complete then session_row.solution->>'seriesName' else null end
      );
    elsif session_row.game_code in ('silhouette_express', 'series_trivia') then
      current_round := coalesce((session_row.state->>'round')::integer, 0);
      total_rounds := greatest(1, jsonb_array_length(session_row.solution->'rounds'));
      correct_count := coalesce((session_row.state->>'correctCount')::integer, 0);
      if current_round < 0 or current_round >= total_rounds then
        raise exception 'Minigame round is unavailable.';
      end if;
      expected_answer := session_row.solution->'rounds'->current_round->>'answer';
      is_correct := lower(answer_text) = lower(btrim(expected_answer));
      if is_correct then
        correct_count := correct_count + 1;
      end if;

      reward_ratio := correct_count::numeric / total_rounds::numeric;
      score_coins := case
        when config_row.reward_type in ('coins', 'both') then round(config_row.reward_coins * reward_ratio)::integer
        else 0
      end;
      score_tickets := case
        when config_row.reward_type in ('tickets', 'both') then round(config_row.reward_tickets * reward_ratio)::integer
        else 0
      end;

      current_round := current_round + 1;
      is_complete := current_round >= total_rounds;
      new_state := jsonb_build_object('round', current_round, 'correctCount', correct_count);

      if not is_complete then
        next_payload := jsonb_build_object(
          'complete', false,
          'correct', is_correct,
          'answer', expected_answer,
          'score', score_coins,
          'scoreTickets', score_tickets,
          'round', current_round + 1,
          'challenge', session_row.public_payload->'rounds'->current_round
        );
      else
        next_payload := jsonb_build_object(
          'complete', true,
          'correct', is_correct,
          'answer', expected_answer,
          'score', score_coins,
          'scoreTickets', score_tickets,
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

  if reward_ratio > 0 then
    if config_row.reward_type in ('coins', 'both') and config_row.reward_coins > 0 then
      coins_awarded := greatest(1, round(config_row.reward_coins * reward_ratio)::integer);
    end if;
    if config_row.reward_type in ('tickets', 'both') and config_row.reward_tickets > 0 then
      tickets_awarded := greatest(1, round(config_row.reward_tickets * reward_ratio)::integer);
    end if;
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended(p_user_id::text || ':minigame-rewards:' || session_row.play_day::text, 0)
  );
  insert into public.minigame_daily_progress (user_id, game_code, play_day)
  values (p_user_id, session_row.game_code, session_row.play_day)
  on conflict (user_id, game_code, play_day) do nothing;

  perform 1
    from public.wallets wallet
   where wallet.user_id = p_user_id
   for update;
  if not found then
    raise exception 'Player wallet not found.';
  end if;

  update public.wallets
     set coins = coins + coins_awarded,
         tickets = tickets + tickets_awarded,
         updated_at = now()
   where user_id = p_user_id;

  update public.minigame_daily_progress
     set plays = plays + 1,
         coins_earned = coins_earned + coins_awarded,
         tickets_earned = tickets_earned + tickets_awarded,
         completed_at = now()
   where user_id = p_user_id
     and game_code = session_row.game_code
     and play_day = session_row.play_day;

  perform public.record_daily_quest_progress(p_user_id, 'minigame');

  update public.minigame_sessions
     set status = 'completed',
         state = new_state,
         reward_coins = coins_awarded,
         reward_tickets = tickets_awarded,
         completed_at = now(),
         updated_at = now()
   where id = p_session_id;

  return next_payload || jsonb_build_object(
    'complete', true,
    'coinsAwarded', coins_awarded,
    'ticketsAwarded', tickets_awarded,
    'practice', false,
    'dailyReward', true
  );
end;
$$;

revoke all on function public.refresh_ticket_regeneration(uuid) from public, anon, authenticated;
grant execute on function public.refresh_ticket_regeneration(uuid) to service_role;

revoke all on function public.claim_drop_tickets(uuid) from public, anon, authenticated;
grant execute on function public.claim_drop_tickets(uuid) to service_role;

revoke all on function public.claim_daily_gift(uuid) from public, anon, authenticated;
grant execute on function public.claim_daily_gift(uuid) to service_role;

revoke all on function public.claim_daily_quest(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_daily_quest(uuid, uuid) to service_role;

revoke all on function public.claim_advent_calendar_reward(uuid, integer) from public, anon, authenticated;
grant execute on function public.claim_advent_calendar_reward(uuid, integer) to service_role;

revoke all on function public.start_minigame_session(uuid, text, boolean, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.start_minigame_session(uuid, text, boolean, jsonb, jsonb) to service_role;

revoke all on function public.submit_minigame_answer(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.submit_minigame_answer(uuid, uuid, jsonb) to service_role;

commit;
