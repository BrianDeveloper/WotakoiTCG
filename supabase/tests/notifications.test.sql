create extension if not exists pgtap with schema extensions;

begin;

select extensions.plan(24);

insert into auth.users (
  id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values
  ('00000000-0000-0000-0000-000000000401', 'authenticated', 'authenticated', 'notif-a@example.invalid', '', now(), '{}'::jsonb, '{"user_name":"notif_a"}'::jsonb, now(), now()),
  ('00000000-0000-0000-0000-000000000402', 'authenticated', 'authenticated', 'notif-b@example.invalid', '', now(), '{}'::jsonb, '{"user_name":"notif_b"}'::jsonb, now(), now()),
  ('00000000-0000-0000-0000-000000000403', 'authenticated', 'authenticated', 'notif-c@example.invalid', '', now(), '{}'::jsonb, '{"user_name":"notif_c"}'::jsonb, now(), now());

update public.economy_settings
   set notification_retention_days = 7
 where id = 1;

select extensions.is(
  (select notification_retention_days from public.economy_settings where id = 1),
  7,
  'notification retention is configurable'
);

select extensions.lives_ok(
  $$select public.create_notification(
    '00000000-0000-0000-0000-000000000401',
    'system',
    'Sistema',
    'Prueba',
    '/',
    null,
    '{}'::jsonb
  )$$,
  'the notification helper inserts a row'
);
select extensions.is(
  (
    select count(*)::integer
      from public.notifications
     where user_id = '00000000-0000-0000-0000-000000000401'
       and event_type = 'system'
  ),
  1,
  'the inserted notification is stored'
);
select extensions.is(
  (
    select expires_at::date
      from public.notifications
     where user_id = '00000000-0000-0000-0000-000000000401'
       and event_type = 'system'
     order by created_at desc
     limit 1
  ),
  (now() + interval '7 days')::date,
  'the helper applies the configured retention'
);
select extensions.is(
  public.create_notification(
    '00000000-0000-0000-0000-000000000401',
    'system',
    'Propia',
    '',
    null,
    '00000000-0000-0000-0000-000000000401'
  ),
  null::uuid,
  'the helper skips notifications for the actor'
);

select extensions.is(
  public.request_friendship(
    '00000000-0000-0000-0000-000000000401',
    'notif_b_00000000'
  ),
  'pending',
  'a friend request is created'
);
select extensions.is(
  (
    select count(*)::integer
      from public.notifications
     where user_id = '00000000-0000-0000-0000-000000000402'
       and event_type = 'friend_request'
  ),
  1,
  'the friend request notifies the recipient'
);
select extensions.is(
  (
    select actor_id
      from public.notifications
     where user_id = '00000000-0000-0000-0000-000000000402'
       and event_type = 'friend_request'
  ),
  '00000000-0000-0000-0000-000000000401'::uuid,
  'the friend request records the actor'
);
select extensions.is(
  (
    select metadata ->> 'actorHandle'
      from public.notifications
     where user_id = '00000000-0000-0000-0000-000000000402'
       and event_type = 'friend_request'
  ),
  'notif_a_00000000',
  'the friend request stores the actor handle'
);
select extensions.is(
  public.respond_friend_request(
    '00000000-0000-0000-0000-000000000402',
    '00000000-0000-0000-0000-000000000401',
    true
  ),
  true,
  'the friend request can be accepted'
);
select extensions.is(
  (
    select actor_id
      from public.notifications
     where user_id = '00000000-0000-0000-0000-000000000401'
       and event_type = 'friend_accepted'
  ),
  '00000000-0000-0000-0000-000000000402'::uuid,
  'friendship acceptance notifies the requester'
);

insert into public.cards (id, slug, name, series_name, rarity, is_untradeable)
values
  ('00000000-0000-0000-0000-000000000501', 'notif-gift', 'Gift Card', 'Test Series', 'rare', false),
  ('00000000-0000-0000-0000-000000000502', 'notif-trade-a', 'Trade A', 'Test Series', 'rare', false),
  ('00000000-0000-0000-0000-000000000503', 'notif-trade-b', 'Trade B', 'Test Series', 'rare', false),
  ('00000000-0000-0000-0000-000000000504', 'notif-auction', 'Auction Card', 'Test Series', 'epic', false);

insert into public.user_cards (id, user_id, card_id, acquired_via)
values
  ('00000000-0000-0000-0000-000000000601', '00000000-0000-0000-0000-000000000401', '00000000-0000-0000-0000-000000000501', 'admin_grant'),
  ('00000000-0000-0000-0000-000000000602', '00000000-0000-0000-0000-000000000401', '00000000-0000-0000-0000-000000000502', 'admin_grant'),
  ('00000000-0000-0000-0000-000000000603', '00000000-0000-0000-0000-000000000402', '00000000-0000-0000-0000-000000000503', 'admin_grant'),
  ('00000000-0000-0000-0000-000000000604', '00000000-0000-0000-0000-000000000401', '00000000-0000-0000-0000-000000000504', 'admin_grant');

select extensions.ok(
  public.send_card_gift(
    '00000000-0000-0000-0000-000000000401',
    '00000000-0000-0000-0000-000000000402',
    '00000000-0000-0000-0000-000000000601'
  ) is not null,
  'a gift is created'
);
select extensions.is(
  (
    select count(*)::integer
      from public.notifications
     where user_id = '00000000-0000-0000-0000-000000000402'
       and event_type = 'gift_received'
  ),
  1,
  'the gift notifies the recipient'
);
select extensions.is(
  (
    select metadata ->> 'cardName'
      from public.notifications
     where user_id = '00000000-0000-0000-0000-000000000402'
       and event_type = 'gift_received'
  ),
  'Gift Card',
  'the gift notification includes the card name'
);

select extensions.ok(
  public.create_trade_offer(
    '00000000-0000-0000-0000-000000000401',
    '00000000-0000-0000-0000-000000000402',
    array['00000000-0000-0000-0000-000000000602']::uuid[],
    array['00000000-0000-0000-0000-000000000603']::uuid[]
  ) is not null,
  'a trade offer is created'
);
select extensions.is(
  (
    select count(*)::integer
      from public.notifications
     where user_id = '00000000-0000-0000-0000-000000000402'
       and event_type = 'trade_offer'
  ),
  1,
  'the trade offer notifies the recipient'
);
select extensions.is(
  public.respond_trade_offer(
    '00000000-0000-0000-0000-000000000402',
    (
      select id
        from public.trade_offers
       where proposer_id = '00000000-0000-0000-0000-000000000401'
         and recipient_id = '00000000-0000-0000-0000-000000000402'
       order by created_at desc
       limit 1
    ),
    'accept'
  ),
  'accepted',
  'the trade offer can be accepted'
);
select extensions.is(
  (
    select count(*)::integer
      from public.notifications
     where user_id = '00000000-0000-0000-0000-000000000401'
       and event_type = 'trade_accepted'
  ),
  1,
  'trade acceptance notifies the proposer'
);

update public.wallets
   set coins = 100
 where user_id in (
   '00000000-0000-0000-0000-000000000402',
   '00000000-0000-0000-0000-000000000403'
 );

select extensions.ok(
  public.create_market_auction(
    '00000000-0000-0000-0000-000000000401',
    '00000000-0000-0000-0000-000000000604',
    10,
    null::bigint,
    3600
  ) is not null,
  'an auction is created'
);
select extensions.is(
  public.place_market_auction_bid(
    '00000000-0000-0000-0000-000000000402',
    (
      select id
        from public.market_auctions
       where user_card_id = '00000000-0000-0000-0000-000000000604'
       limit 1
    ),
    10
  ),
  'active',
  'a bid is placed'
);
select extensions.is(
  (
    select count(*)::integer
      from public.notifications
     where user_id = '00000000-0000-0000-0000-000000000401'
       and event_type = 'auction_bid'
  ),
  1,
  'the bid notifies the seller'
);
select extensions.is(
  public.place_market_auction_bid(
    '00000000-0000-0000-0000-000000000403',
    (
      select id
        from public.market_auctions
       where user_card_id = '00000000-0000-0000-0000-000000000604'
       limit 1
    ),
    20
  ),
  'active',
  'another bid is placed'
);
select extensions.is(
  (
    select count(*)::integer
      from public.notifications
     where user_id = '00000000-0000-0000-0000-000000000402'
       and event_type = 'auction_outbid'
  ),
  1,
  'the previous leader is notified about being outbid'
);
select extensions.is(
  (
    select actor_id
      from public.notifications
     where user_id = '00000000-0000-0000-0000-000000000402'
       and event_type = 'auction_outbid'
  ),
  '00000000-0000-0000-0000-000000000403'::uuid,
  'the outbid notification records the new bidder'
);

select * from extensions.finish();
rollback;
