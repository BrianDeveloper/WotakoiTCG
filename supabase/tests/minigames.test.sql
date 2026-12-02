create extension if not exists pgtap with schema extensions;

begin;

select extensions.plan(33);

insert into auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values
  ('00000000-0000-0000-0000-000000000401', 'authenticated', 'authenticated', 'minigame-a@example.invalid', '', now(), '{}'::jsonb, '{"user_name":"minigame_a"}'::jsonb, now(), now()),
  ('00000000-0000-0000-0000-000000000402', 'authenticated', 'authenticated', 'minigame-b@example.invalid', '', now(), '{}'::jsonb, '{"user_name":"minigame_b"}'::jsonb, now(), now());

insert into public.cards (id, slug, name, series_name, rarity, image_url)
values
  ('00000000-0000-0000-0000-000000000501', 'minigame-card-a', 'Character A', 'Series A', 'common', 'https://example.invalid/a.webp'),
  ('00000000-0000-0000-0000-000000000502', 'minigame-card-b', 'Character B', 'Series B', 'rare', 'https://example.invalid/b.webp'),
  ('00000000-0000-0000-0000-000000000503', 'minigame-card-c', 'Character C', 'Series C', 'epic', 'https://example.invalid/c.webp'),
  ('00000000-0000-0000-0000-000000000504', 'minigame-card-d', 'Character D', 'Series D', 'legendary', 'https://example.invalid/d.webp'),
  ('00000000-0000-0000-0000-000000000505', 'minigame-card-e', 'Character E', 'Series E', 'mythic', 'https://example.invalid/e.webp');

create temporary table minigame_test_state (
  key text primary key,
  value jsonb not null
);

select extensions.is(
  (select count(*) from public.sample_minigame_cards(5)),
  5::bigint,
  'only active cards with images are sampled for games'
);

select extensions.lives_ok(
  $$insert into minigame_test_state values (
    'guess',
    public.start_minigame_session(
      '00000000-0000-0000-0000-000000000401',
      'guess_character',
      false,
      '{"imageUrl":"https://example.invalid/a.webp","attemptLimit":5}'::jsonb,
      '{"answer":"Character A","seriesName":"Series A"}'::jsonb
    )
  )$$,
  'the daily guess challenge starts'
);
select extensions.lives_ok(
  $$insert into minigame_test_state values (
    'guess_wrong',
    public.submit_minigame_answer(
      '00000000-0000-0000-0000-000000000401',
      ((select value from minigame_test_state where key = 'guess')->>'sessionId')::uuid,
      '{"answer":"Wrong"}'::jsonb
    )
  )$$,
  'a wrong guess is recorded'
);
select extensions.is(
  ((select value from minigame_test_state where key = 'guess_wrong')->>'complete')::boolean,
  false,
  'the challenge remains active after the first wrong guess'
);
select extensions.is(
  (select value->>'hint' from minigame_test_state where key = 'guess_wrong'),
  'Pertenece a la serie: Series A',
  'the first progressive hint reveals the series'
);
select extensions.lives_ok(
  $$insert into minigame_test_state values (
    'guess_correct',
    public.submit_minigame_answer(
      '00000000-0000-0000-0000-000000000401',
      ((select value from minigame_test_state where key = 'guess')->>'sessionId')::uuid,
      '{"answer":"Character A"}'::jsonb
    )
  )$$,
  'a correct guess completes the challenge'
);
select extensions.is(
  ((select value from minigame_test_state where key = 'guess_correct')->>'complete')::boolean,
  true,
  'a correct guess completes the daily challenge'
);
select extensions.is(
  ((select value from minigame_test_state where key = 'guess_correct')->>'coinsAwarded')::integer,
  90,
  'the second-attempt reward is 90 coins'
);
select extensions.throws_ok(
  $$select public.start_minigame_session(
    '00000000-0000-0000-0000-000000000401',
    'guess_character',
    false,
    '{"imageUrl":"https://example.invalid/b.webp","attemptLimit":5}'::jsonb,
    '{"answer":"Character B","seriesName":"Series B"}'::jsonb
  )$$,
  'P0001',
  'The daily reward for this minigame has been used.',
  'the daily guess reward cannot be replayed'
);
select extensions.throws_ok(
  $$select public.start_minigame_session(
    '00000000-0000-0000-0000-000000000401',
    'guess_character',
    true,
    '{"imageUrl":"https://example.invalid/b.webp","attemptLimit":5}'::jsonb,
    '{"answer":"Character B","seriesName":"Series B"}'::jsonb
  )$$,
  'P0001',
  'Practice mode is not available.',
  'practice mode is disabled'
);

select extensions.lives_ok(
  $$insert into minigame_test_state values (
    'silhouette',
    public.start_minigame_session(
      '00000000-0000-0000-0000-000000000401',
      'silhouette_express',
      false,
      '{"rounds":[{"imageUrl":"https://example.invalid/a.webp"},{"imageUrl":"https://example.invalid/b.webp"},{"imageUrl":"https://example.invalid/c.webp"}]}'::jsonb,
      '{"rounds":[{"answer":"Character A"},{"answer":"Character B"},{"answer":"Character C"}]}'::jsonb
    )
  )$$,
  'Silhouette Express starts with three rounds'
);
select extensions.lives_ok(
  $$insert into minigame_test_state values (
    'silhouette_1',
    public.submit_minigame_answer(
      '00000000-0000-0000-0000-000000000401',
      ((select value from minigame_test_state where key = 'silhouette')->>'sessionId')::uuid,
      '{"answer":"Character A"}'::jsonb
    )
  )$$,
  'the first silhouette answer is checked'
);
select extensions.lives_ok(
  $$insert into minigame_test_state values (
    'silhouette_2',
    public.submit_minigame_answer(
      '00000000-0000-0000-0000-000000000401',
      ((select value from minigame_test_state where key = 'silhouette')->>'sessionId')::uuid,
      '{"answer":"Wrong"}'::jsonb
    )
  )$$,
  'the second silhouette answer is checked'
);
select extensions.lives_ok(
  $$insert into minigame_test_state values (
    'silhouette_3',
    public.submit_minigame_answer(
      '00000000-0000-0000-0000-000000000401',
      ((select value from minigame_test_state where key = 'silhouette')->>'sessionId')::uuid,
      '{"answer":"Character C"}'::jsonb
    )
  )$$,
  'the third silhouette answer completes the game'
);
select extensions.is(
  ((select value from minigame_test_state where key = 'silhouette_3')->>'coinsAwarded')::integer,
  40,
  'Silhouette Express awards 20 coins per correct answer'
);
select extensions.throws_ok(
  $$select public.start_minigame_session(
    '00000000-0000-0000-0000-000000000401',
    'silhouette_express',
    false,
    '{"rounds":[{"round":1}]}'::jsonb,
    '{"rounds":[{"answer":"Character A"}]}'::jsonb
  )$$,
  'P0001',
  'The daily reward for this minigame has been used.',
  'Silhouette Express can only be played once per day'
);

select extensions.lives_ok(
  $$insert into minigame_test_state values (
    'memory',
    public.start_minigame_session(
      '00000000-0000-0000-0000-000000000401',
      'memory',
      false,
      '{"cardCount":12}'::jsonb,
      jsonb_build_object(
        'board',
        (
          select jsonb_agg(
            jsonb_build_object(
              'pairKey', pairs.pair_no::text,
              'card', jsonb_build_object(
                'id', pairs.pair_no::text,
                'name', 'Memory ' || pairs.pair_no::text,
                'seriesName', 'Memory Series',
                'imageUrl', 'https://example.invalid/memory.webp',
                'rarity', 'common'
              )
            )
            order by pairs.pair_no, copies.copy_no
          )
          from generate_series(1, 6) as pairs(pair_no)
          cross join generate_series(0, 1) as copies(copy_no)
        )
      )
    )
  )$$,
  'Memory starts with a server-stored board'
);
select extensions.lives_ok(
  $$insert into minigame_test_state values (
    'memory_first',
    public.submit_minigame_answer(
      '00000000-0000-0000-0000-000000000401',
      ((select value from minigame_test_state where key = 'memory')->>'sessionId')::uuid,
      '{"index":0}'::jsonb
    )
  )$$,
  'Memory reveals a card only after its index is selected'
);
select extensions.is(
  (select value->'revealed'->0->'card'->>'name' from minigame_test_state where key = 'memory_first'),
  'Memory 1',
  'the server reveals the selected card face'
);
select extensions.lives_ok(
  $$insert into minigame_test_state values (
    'memory_pair',
    public.submit_minigame_answer(
      '00000000-0000-0000-0000-000000000401',
      ((select value from minigame_test_state where key = 'memory')->>'sessionId')::uuid,
      '{"index":1}'::jsonb
    )
  )$$,
  'Memory checks the selected pair'
);
select extensions.is(
  ((select value from minigame_test_state where key = 'memory_pair')->>'matched')::boolean,
  true,
  'matching card positions are verified by the server'
);
select extensions.lives_ok(
  $test$
  do $body$
  declare
    pair_no integer;
    result jsonb;
    session_id uuid := ((select value from minigame_test_state where key = 'memory')->>'sessionId')::uuid;
  begin
    for pair_no in 2..6 loop
      perform public.submit_minigame_answer(
        '00000000-0000-0000-0000-000000000401',
        session_id,
        jsonb_build_object('index', (pair_no - 1) * 2)
      );
      result := public.submit_minigame_answer(
        '00000000-0000-0000-0000-000000000401',
        session_id,
        jsonb_build_object('index', (pair_no - 1) * 2 + 1)
      );
    end loop;
    insert into minigame_test_state values ('memory_complete', result);
  end
  $body$;
  $test$,
  'Memory only completes after all six pairs are found'
);
select extensions.is(
  ((select value from minigame_test_state where key = 'memory_complete')->>'coinsAwarded')::integer,
  50,
  'Memory awards 50 coins once the board is complete in 6 moves'
);
select extensions.throws_ok(
  $$select public.start_minigame_session(
    '00000000-0000-0000-0000-000000000401',
    'memory',
    false,
    '{"cardCount":12}'::jsonb,
    '{"board":[]}'::jsonb
  )$$,
  'P0001',
  'The daily reward for this minigame has been used.',
  'Memory can only award once per day'
);

select extensions.lives_ok(
  $$insert into minigame_test_state values (
    'trivia',
    public.start_minigame_session(
      '00000000-0000-0000-0000-000000000401',
      'series_trivia',
      false,
      '{"rounds":[{"question":"Q1","choices":["Series A","Series B","Series C","Series D"]},{"question":"Q2","choices":["Series A","Series B","Series C","Series D"]},{"question":"Q3","choices":["Series A","Series B","Series C","Series D"]},{"question":"Q4","choices":["Series A","Series B","Series C","Series D"]},{"question":"Q5","choices":["Series A","Series B","Series C","Series D"]}]}'::jsonb,
      '{"rounds":[{"answer":"Series A"},{"answer":"Series B"},{"answer":"Series C"},{"answer":"Series D"},{"answer":"Series A"}]}'::jsonb
    )
  )$$,
  'series trivia starts a five-question session'
);
select extensions.lives_ok(
  $test$
  do $body$
  declare
    round_no integer;
    result jsonb;
    session_id uuid := ((select value from minigame_test_state where key = 'trivia')->>'sessionId')::uuid;
    answer_text text;
  begin
    for round_no in 1..5 loop
      answer_text := case round_no
        when 1 then 'Series A'
        when 2 then 'Series B'
        when 3 then 'Series C'
        when 4 then 'Series D'
        else 'Series A'
      end;
      result := public.submit_minigame_answer(
        '00000000-0000-0000-0000-000000000401',
        session_id,
        jsonb_build_object('answer', answer_text)
      );
    end loop;
    insert into minigame_test_state values ('trivia_complete', result);
  end
  $body$;
  $test$,
  'all trivia answers are checked server-side'
);
select extensions.is(
  ((select value from minigame_test_state where key = 'trivia_complete')->>'coinsAwarded')::integer,
  50,
  'Trivia awards 10 coins per correct answer'
);
select extensions.throws_ok(
  $$select public.start_minigame_session(
    '00000000-0000-0000-0000-000000000401',
    'series_trivia',
    false,
    '{"rounds":[{"question":"Q1","choices":["Series A","Series B","Series C","Series D"]}]}'::jsonb,
    '{"rounds":[{"answer":"Series A"}]}'::jsonb
  )$$,
  'P0001',
  'The daily reward for this minigame has been used.',
  'Trivia can only be played once per day'
);
select extensions.is(
  (select coins from public.wallets where user_id = '00000000-0000-0000-0000-000000000401'),
  230::bigint,
  'all earned minigame rewards settle in the wallet'
);

select extensions.lives_ok(
  $$insert into minigame_test_state values (
    'consolation',
    public.start_minigame_session(
      '00000000-0000-0000-0000-000000000402',
      'guess_character',
      false,
      '{"imageUrl":"https://example.invalid/e.webp","attemptLimit":5}'::jsonb,
      '{"answer":"Character E","seriesName":"Series E"}'::jsonb
    )
  )$$,
  'a second player can start an independent daily challenge'
);
select extensions.lives_ok(
  $test$
  do $body$
  declare
    attempt_no integer;
    result jsonb;
    session_id uuid := ((select value from minigame_test_state where key = 'consolation')->>'sessionId')::uuid;
  begin
    for attempt_no in 1..5 loop
      result := public.submit_minigame_answer(
        '00000000-0000-0000-0000-000000000402',
        session_id,
        jsonb_build_object('answer', 'Incorrect ' || attempt_no::text)
      );
    end loop;
    insert into minigame_test_state values ('consolation_result', result);
  end
  $body$;
  $test$,
  'five failed guesses finish the challenge'
);
select extensions.is(
  ((select value from minigame_test_state where key = 'consolation_result')->>'coinsAwarded')::integer,
  15,
  'the fifth failed guess grants 15 consolation coins'
);
select extensions.is(
  (select coins from public.wallets where user_id = '00000000-0000-0000-0000-000000000402'),
  15::bigint,
  'the consolation reward reaches the player wallet'
);

select * from extensions.finish();
rollback;
