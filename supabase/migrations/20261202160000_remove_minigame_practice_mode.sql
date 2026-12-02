begin;

update public.minigame_sessions
   set status = 'expired',
       updated_at = now()
 where status = 'active'
   and is_practice = true;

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
  session_row public.minigame_sessions%rowtype;
  session_id uuid;
  game_cap integer;
  game_coins integer := 0;
  game_plays integer := 0;
  total_coins integer := 0;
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
             completed_at = coalesce(completed_at, now()),
             updated_at = now()
       where id = session_row.id;

      if session_row.game_code = 'memory' then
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
    when 'memory' then 50
    else 50
  end;
  if game_plays > 0 or game_coins >= game_cap then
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

  session_expiry := case p_game_code
    when 'memory' then least(((current_day + 1)::timestamp at time zone 'UTC'), now() + interval '3 minutes')
    else ((current_day + 1)::timestamp at time zone 'UTC')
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

revoke all on function public.start_minigame_session(uuid, text, boolean, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.start_minigame_session(uuid, text, boolean, jsonb, jsonb) to service_role;

commit;
