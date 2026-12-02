begin;

drop function if exists public.sample_minigame_cards(integer);

create or replace function public.sample_minigame_cards(
  p_count integer,
  p_game_code text default null,
  p_daily boolean default false
)
returns table (id uuid, name text, series_name text, image_url text, rarity text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_day date := (now() at time zone 'utc')::date;
  yesterday date := current_day - 1;
  yesterday_ids uuid[] := '{}'::uuid[];
begin
  if p_count < 1 or p_count > 100 then
    raise exception 'Invalid minigame card sample size.';
  end if;

  if p_daily and p_game_code = 'series_trivia' then
    select coalesce(array_agg(top5.id), '{}'::uuid[])
      into yesterday_ids
      from (
        select prev.id
          from (
            select distinct on (lower(btrim(card.series_name)))
                   card.id,
                   btrim(card.series_name) as clean_series
              from public.cards card
             where card.is_active
               and card.image_url is not null
               and btrim(card.series_name) <> ''
             order by lower(btrim(card.series_name)),
                      md5(card.id::text || ':' || yesterday::text || ':series_trivia')
          ) prev
         order by md5(lower(prev.clean_series) || ':' || yesterday::text || ':series_trivia')
         limit 5
      ) top5;

    return query
      select picked.id, picked.name, picked.series_name, picked.image_url, picked.rarity
        from (
          select distinct on (lower(btrim(card.series_name)))
                 card.id,
                 card.name,
                 card.series_name,
                 card.image_url,
                 card.rarity,
                 btrim(card.series_name) as clean_series
            from public.cards card
           where card.is_active
             and card.image_url is not null
             and btrim(card.series_name) <> ''
           order by lower(btrim(card.series_name)),
                    case when card.id = any(yesterday_ids) then 1 else 0 end,
                    md5(card.id::text || ':' || current_day::text || ':series_trivia')
        ) picked
       order by md5(lower(picked.clean_series) || ':' || current_day::text || ':series_trivia')
       limit p_count;
    return;
  end if;

  if p_daily and p_game_code is not null then
    select coalesce(array_agg(prev.id), '{}'::uuid[])
      into yesterday_ids
      from (
        select card.id
          from public.cards card
         where card.is_active
           and card.image_url is not null
         order by md5(card.id::text || ':' || yesterday::text || ':' || p_game_code)
         limit p_count
      ) prev;

    return query
      select card.id, card.name, card.series_name, card.image_url, card.rarity
        from public.cards card
       where card.is_active
         and card.image_url is not null
       order by case when card.id = any(yesterday_ids) then 1 else 0 end,
                md5(card.id::text || ':' || current_day::text || ':' || p_game_code)
       limit p_count;
    return;
  end if;

  return query
    select card.id, card.name, card.series_name, card.image_url, card.rarity
      from public.cards card
     where card.is_active and card.image_url is not null
     order by random()
     limit p_count;
end;
$$;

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
         set status = 'expired',
             reward_coins = 0,
             completed_at = coalesce(completed_at, now()),
             updated_at = now()
       where id = session_row.id;

      if not session_row.is_practice and session_row.game_code = 'memory' then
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
        'isPractice', session_row.is_practice,
        'expiresAt', session_row.expires_at,
        'serverNow', now()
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
    p_user_id, p_game_code, current_day, p_is_practice,
    p_public_payload, p_solution, '{}'::jsonb, session_expiry
  )
  returning id into session_id;

  return jsonb_build_object(
    'sessionId', session_id,
    'publicState', p_public_payload,
    'state', '{}'::jsonb,
    'isPractice', p_is_practice,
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
  current_day date := (now() at time zone 'utc')::date;
  answer_text text;
  expected_answer text;
  hint_text text;
  hints_array jsonb;
  guesses_array jsonb;
  current_round integer := 0;
  current_attempt integer := 0;
  correct_count integer := 0;
  current_moves integer := 0;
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
  is_timeout_request boolean := false;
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

  is_timeout_request := (p_answer->>'timeout') = 'true';
  if is_timeout_request then
    if session_row.game_code <> 'memory' then
      raise exception 'Timeout action is only valid for memory.';
    end if;
    if session_row.expires_at > now() + interval '2 seconds' then
      raise exception 'Memory timer has not expired yet.';
    end if;
  end if;

  if session_row.play_day <> current_day or session_row.expires_at <= now() or is_timeout_request then
    current_moves := coalesce((session_row.state->>'moves')::integer, 0);
    update public.minigame_sessions
       set status = 'expired',
           reward_coins = 0,
           completed_at = coalesce(completed_at, now()),
           updated_at = now()
     where id = p_session_id;

    if session_row.game_code = 'memory' and session_row.play_day = current_day then
      if not session_row.is_practice then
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
      return jsonb_build_object(
        'complete', true,
        'failed', true,
        'timedOut', true,
        'coinsAwarded', 0,
        'moves', current_moves,
        'practice', session_row.is_practice,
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
      base_reward := case
        when current_moves <= 8 then 50
        when current_moves <= 10 then 40
        when current_moves <= 13 then 30
        when current_moves <= 16 then 20
        else 10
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
      current_attempt := coalesce((session_row.state->>'attempts')::integer, 0) + 1;
      hints_array := coalesce(session_row.state->'hints', '[]'::jsonb);
      guesses_array := coalesce(session_row.state->'guesses', '[]'::jsonb) || jsonb_build_array(answer_text);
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
      when 'memory' then 50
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

revoke all on function public.sample_minigame_cards(integer, text, boolean) from public, anon, authenticated;
grant execute on function public.sample_minigame_cards(integer, text, boolean) to service_role;

revoke all on function public.start_minigame_session(uuid, text, boolean, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.start_minigame_session(uuid, text, boolean, jsonb, jsonb) to service_role;

revoke all on function public.submit_minigame_answer(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.submit_minigame_answer(uuid, uuid, jsonb) to service_role;

update public.minigame_sessions
   set status = 'expired',
       updated_at = now()
 where status = 'active'
   and (
     (game_code = 'memory' and expires_at > created_at + interval '3 minutes 5 seconds')
     or (
       game_code = 'guess_character'
       and not (solution ? 'imageUrl')
     )
     or (
       game_code in ('silhouette_express', 'series_trivia')
       and not (coalesce(solution->'rounds'->0, '{}'::jsonb) ? 'imageUrl')
     )
   );

commit;
