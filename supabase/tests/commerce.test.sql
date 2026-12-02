create extension if not exists pgtap with schema extensions;

begin;

select extensions.plan(17);

insert into auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values
  ('00000000-0000-0000-0000-000000000101', 'authenticated', 'authenticated', 'commerce-a@example.invalid', '', now(), '{}'::jsonb, '{"user_name":"commerce_a"}'::jsonb, now(), now()),
  ('00000000-0000-0000-0000-000000000102', 'authenticated', 'authenticated', 'commerce-b@example.invalid', '', now(), '{}'::jsonb, '{"user_name":"commerce_b"}'::jsonb, now(), now()),
  ('00000000-0000-0000-0000-000000000103', 'authenticated', 'authenticated', 'commerce-c@example.invalid', '', now(), '{}'::jsonb, '{"user_name":"commerce_c"}'::jsonb, now(), now());

insert into public.friendships (user_low, user_high, requested_by, status)
values (
  '00000000-0000-0000-0000-000000000101',
  '00000000-0000-0000-0000-000000000102',
  '00000000-0000-0000-0000-000000000101',
  'accepted'
);

insert into public.cards (id, slug, name, series_name, rarity, is_untradeable)
values
  ('00000000-0000-0000-0000-000000000201', 'commerce-trade-a', 'Trade A', 'Test Series', 'common', false),
  ('00000000-0000-0000-0000-000000000202', 'commerce-trade-b', 'Trade B', 'Test Series', 'rare', false),
  ('00000000-0000-0000-0000-000000000203', 'commerce-locked', 'Locked', 'Test Series', 'epic', true),
  ('00000000-0000-0000-0000-000000000204', 'commerce-market', 'Market', 'Test Series', 'legendary', false),
  ('00000000-0000-0000-0000-000000000205', 'commerce-gift', 'Gift', 'Test Series', 'rare', false),
  ('00000000-0000-0000-0000-000000000206', 'commerce-unfriend', 'Unfriend', 'Test Series', 'common', false);

insert into public.user_cards (id, user_id, card_id, acquired_via)
values
  ('00000000-0000-0000-0000-000000000301', '00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-000000000201', 'admin_grant'),
  ('00000000-0000-0000-0000-000000000302', '00000000-0000-0000-0000-000000000102', '00000000-0000-0000-0000-000000000202', 'admin_grant'),
  ('00000000-0000-0000-0000-000000000303', '00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-000000000203', 'admin_grant'),
  ('00000000-0000-0000-0000-000000000304', '00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-000000000204', 'admin_grant'),
  ('00000000-0000-0000-0000-000000000305', '00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-000000000205', 'admin_grant'),
  ('00000000-0000-0000-0000-000000000306', '00000000-0000-0000-0000-000000000101', '00000000-0000-0000-0000-000000000206', 'admin_grant');

update public.wallets
   set coins = 100
 where user_id = '00000000-0000-0000-0000-000000000102';

create temporary table commerce_test_state (
  key text primary key,
  value uuid not null
);

select extensions.lives_ok(
  $$insert into commerce_test_state values (
    'trade_id',
    public.create_trade_offer(
      '00000000-0000-0000-0000-000000000101',
      '00000000-0000-0000-0000-000000000102',
      array['00000000-0000-0000-0000-000000000301']::uuid[],
      array['00000000-0000-0000-0000-000000000302']::uuid[]
    )
  )$$,
  'accepted friends can create a trade offer'
);

select extensions.lives_ok(
  $$select public.respond_trade_offer(
    '00000000-0000-0000-0000-000000000102',
    (select value from commerce_test_state where key = 'trade_id'),
    'accept'
  )$$,
  'the recipient can accept the trade'
);
select extensions.is(
  (select status from public.trade_offers where id = (select value from commerce_test_state where key = 'trade_id')),
  'accepted',
  'the offer is marked accepted'
);
select extensions.is(
  (select user_id from public.user_cards where id = '00000000-0000-0000-0000-000000000301'),
  '00000000-0000-0000-0000-000000000102'::uuid,
  'the offered card moves to the recipient'
);
select extensions.is(
  (select user_id from public.user_cards where id = '00000000-0000-0000-0000-000000000302'),
  '00000000-0000-0000-0000-000000000101'::uuid,
  'the requested card moves to the proposer'
);

select extensions.throws_ok(
  $$select public.create_trade_offer(
    '00000000-0000-0000-0000-000000000101',
    '00000000-0000-0000-0000-000000000103',
    array['00000000-0000-0000-0000-000000000305']::uuid[],
    array['00000000-0000-0000-0000-000000000306']::uuid[]
  )$$,
  'P0001',
  'Trades are available between accepted friends only.',
  'trade offers require an accepted friendship'
);
select extensions.throws_ok(
  $$select public.create_trade_offer(
    '00000000-0000-0000-0000-000000000101',
    '00000000-0000-0000-0000-000000000102',
    array['00000000-0000-0000-0000-000000000303']::uuid[],
    array['00000000-0000-0000-0000-000000000301']::uuid[]
  )$$,
  'P0001',
  'Intransferible cards cannot be traded.',
  'untradeable cards cannot be traded'
);

select extensions.lives_ok(
  $$insert into commerce_test_state values (
    'gift_id',
    public.send_card_gift(
      '00000000-0000-0000-0000-000000000101',
      '00000000-0000-0000-0000-000000000102',
      '00000000-0000-0000-0000-000000000305'
    )
  )$$,
  'accepted friends can send a gift'
);
select extensions.is(
  (select user_id from public.user_cards where id = '00000000-0000-0000-0000-000000000305'),
  '00000000-0000-0000-0000-000000000102'::uuid,
  'gifted card moves to the recipient'
);
select extensions.throws_ok(
  $$select public.send_card_gift(
    '00000000-0000-0000-0000-000000000101',
    '00000000-0000-0000-0000-000000000103',
    '00000000-0000-0000-0000-000000000306'
  )$$,
  'P0001',
  'Gifts are available between accepted friends only.',
  'gifts require an accepted friendship'
);
select extensions.throws_ok(
  $$select public.send_card_gift(
    '00000000-0000-0000-0000-000000000101',
    '00000000-0000-0000-0000-000000000102',
    '00000000-0000-0000-0000-000000000303'
  )$$,
  'P0001',
  'Intransferible cards cannot be gifted.',
  'untradeable cards cannot be gifted'
);

select extensions.lives_ok(
  $$insert into commerce_test_state values (
    'listing_id',
    public.create_market_listing(
      '00000000-0000-0000-0000-000000000101',
      '00000000-0000-0000-0000-000000000304',
      25
    )
  )$$,
  'a player can list an owned tradeable card'
);
select extensions.lives_ok(
  $$select * from public.buy_market_listing(
    '00000000-0000-0000-0000-000000000102',
    (select value from commerce_test_state where key = 'listing_id')
  )$$,
  'a different player can buy the listing'
);
select extensions.is(
  (select user_id from public.user_cards where id = '00000000-0000-0000-0000-000000000304'),
  '00000000-0000-0000-0000-000000000102'::uuid,
  'market purchase transfers card ownership'
);
select extensions.is(
  (select coins from public.wallets where user_id = '00000000-0000-0000-0000-000000000102'),
  75::bigint,
  'market purchase debits the buyer'
);
select extensions.is(
  (select coins from public.wallets where user_id = '00000000-0000-0000-0000-000000000101'),
  25::bigint,
  'market purchase credits the seller'
);
select extensions.throws_ok(
  $$select public.create_market_listing(
    '00000000-0000-0000-0000-000000000101',
    '00000000-0000-0000-0000-000000000303',
    10
  )$$,
  'P0001',
  'This card is marked as untradeable.',
  'untradeable cards cannot be listed'
);

select * from extensions.finish();
rollback;
