begin;

alter table public.economy_settings
  add column if not exists notification_retention_days integer not null default 30
  check (notification_retention_days between 1 and 365);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  event_type text not null check (
    event_type in (
      'friend_request',
      'friend_accepted',
      'friend_declined',
      'trade_offer',
      'trade_accepted',
      'trade_declined',
      'trade_cancelled',
      'trade_expired',
      'gift_received',
      'auction_bid',
      'auction_outbid',
      'auction_won',
      'auction_sold',
      'auction_expired',
      'auction_cancelled',
      'system'
    )
  ),
  title text not null check (char_length(btrim(title)) between 1 and 140),
  body text not null default '' check (char_length(body) <= 500),
  href text,
  actor_id uuid references auth.users (id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  check (actor_id is null or actor_id <> user_id)
);

create index if not exists notifications_user_created_idx
  on public.notifications (user_id, created_at desc);

create index if not exists notifications_user_unread_idx
  on public.notifications (user_id)
  where read_at is null;

create index if not exists notifications_expires_idx
  on public.notifications (expires_at);

alter table public.notifications enable row level security;

drop policy if exists "Users can read their own notifications" on public.notifications;
create policy "Users can read their own notifications"
  on public.notifications
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    and expires_at > now()
  );

drop policy if exists "Users can mark their own notifications read" on public.notifications;
create policy "Users can mark their own notifications read"
  on public.notifications
  for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on public.notifications from public, anon, authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant all on public.notifications to service_role;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1
        from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'notifications'
    ) then
      alter publication supabase_realtime add table public.notifications;
    end if;
  end if;
end;
$$;

create or replace function public.create_notification(
  p_user_id uuid,
  p_event_type text,
  p_title text,
  p_body text default '',
  p_href text default null,
  p_actor_id uuid default null,
  p_metadata jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  notification_id uuid;
  retention_days integer := 30;
  actor_handle text;
begin
  if p_user_id is null then
    return null;
  end if;
  if p_actor_id is not null and p_actor_id = p_user_id then
    return null;
  end if;

  select coalesce(econ.notification_retention_days, 30)
    into retention_days
    from public.economy_settings econ
   where econ.id = 1;
  retention_days := greatest(1, least(365, coalesce(retention_days, 30)));

  if p_actor_id is not null then
    select profile.handle
      into actor_handle
      from public.profiles profile
     where profile.id = p_actor_id;
  end if;

  insert into public.notifications (
    user_id,
    event_type,
    title,
    body,
    href,
    actor_id,
    metadata,
    expires_at
  )
  values (
    p_user_id,
    p_event_type,
    p_title,
    coalesce(p_body, ''),
    p_href,
    p_actor_id,
    coalesce(p_metadata, '{}'::jsonb)
      || case
           when actor_handle is null then '{}'::jsonb
           else jsonb_build_object('actorHandle', actor_handle)
         end,
    now() + make_interval(days => retention_days)
  )
  returning id into notification_id;

  return notification_id;
exception
  when others then
    raise warning 'create_notification failed for user % type %: %',
      p_user_id, p_event_type, sqlerrm;
    return null;
end;
$$;

revoke all on function public.create_notification(uuid, text, text, text, text, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.create_notification(uuid, text, text, text, text, uuid, jsonb)
  to service_role;

create or replace function public.request_friendship(p_user_id uuid, p_target_handle text)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  target_id uuid;
  low_id uuid;
  high_id uuid;
  actor_handle text;
  existing public.friendships%rowtype;
begin
  select id into target_id
    from public.profiles
   where handle = p_target_handle;
  if target_id is null or target_id = p_user_id then
    raise exception 'User not found or invalid.';
  end if;
  low_id := least(p_user_id, target_id);
  high_id := greatest(p_user_id, target_id);

  select handle into actor_handle
    from public.profiles
   where id = p_user_id;

  select * into existing
    from public.friendships
   where user_low = low_id and user_high = high_id
   for update;
  if found then
    if existing.status = 'accepted' then return 'accepted'; end if;
    if existing.requested_by = target_id then
      update public.friendships
         set status = 'accepted', updated_at = now()
       where user_low = low_id and user_high = high_id;
      perform public.create_notification(
        target_id,
        'friend_accepted',
        'Solicitud aceptada',
        format('%s aceptó tu solicitud de amistad.', coalesce('@' || actor_handle, 'Un coleccionista')),
        '/social',
        p_user_id,
        jsonb_build_object('actorHandle', actor_handle)
      );
      return 'accepted';
    end if;
    raise exception 'Friend request already sent.';
  end if;

  insert into public.friendships (user_low, user_high, requested_by)
  values (low_id, high_id, p_user_id);
  perform public.create_notification(
    target_id,
    'friend_request',
    'Nueva solicitud de amistad',
    format('%s quiere ser tu amigo.', coalesce('@' || actor_handle, 'Un coleccionista')),
    '/social',
    p_user_id,
    jsonb_build_object('actorHandle', actor_handle)
  );
  return 'pending';
end;
$$;

create or replace function public.respond_friend_request(
  p_user_id uuid,
  p_other_id uuid,
  p_accept boolean
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  low_id uuid := least(p_user_id, p_other_id);
  high_id uuid := greatest(p_user_id, p_other_id);
  actor_handle text;
  changed boolean;
begin
  if p_user_id = p_other_id then return false; end if;

  select handle into actor_handle
    from public.profiles
   where id = p_user_id;

  if p_accept then
    update public.friendships
       set status = 'accepted', updated_at = now()
     where user_low = low_id and user_high = high_id
       and status = 'pending' and requested_by = p_other_id;
  else
    delete from public.friendships
     where user_low = low_id and user_high = high_id
       and status = 'pending' and requested_by = p_other_id;
  end if;
  changed := found;

  if changed then
    if p_accept then
      perform public.create_notification(
        p_other_id,
        'friend_accepted',
        'Solicitud aceptada',
        format('%s aceptó tu solicitud de amistad.', coalesce('@' || actor_handle, 'Un coleccionista')),
        '/social',
        p_user_id,
        jsonb_build_object('actorHandle', actor_handle)
      );
    else
      perform public.create_notification(
        p_other_id,
        'friend_declined',
        'Solicitud rechazada',
        format('%s rechazó tu solicitud de amistad.', coalesce('@' || actor_handle, 'Un coleccionista')),
        '/social',
        p_user_id,
        jsonb_build_object('actorHandle', actor_handle)
      );
    end if;
  end if;

  return changed;
end;
$$;

create or replace function public.create_trade_offer(
  p_proposer_id uuid,
  p_recipient_id uuid,
  p_offer_card_ids uuid[],
  p_request_card_ids uuid[]
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  offer_id uuid;
  item_id uuid;
  expected_owner uuid;
  actual_owner uuid;
  card_untradeable boolean;
  actor_handle text;
begin
  if p_proposer_id is null or p_recipient_id is null or p_proposer_id = p_recipient_id
    or coalesce(cardinality(p_offer_card_ids), 0) = 0
    or coalesce(cardinality(p_request_card_ids), 0) = 0 then
    raise exception 'Trade must include both participants and at least one card each.';
  end if;
  if not exists (
    select 1
      from public.friendships
     where status = 'accepted'
       and user_low = least(p_proposer_id, p_recipient_id)
       and user_high = greatest(p_proposer_id, p_recipient_id)
  ) then
    raise exception 'Trades are available between accepted friends only.';
  end if;
  if cardinality(p_offer_card_ids) <> (
    select count(distinct items.item_id) from unnest(p_offer_card_ids) as items(item_id)
  ) or cardinality(p_request_card_ids) <> (
    select count(distinct items.item_id) from unnest(p_request_card_ids) as items(item_id)
  ) then
    raise exception 'Trade card selections cannot contain duplicates.';
  end if;
  if exists (
    select 1
      from unnest(p_offer_card_ids) as offered(item_id)
      join unnest(p_request_card_ids) as requested(item_id) using (item_id)
  ) then
    raise exception 'A card cannot be offered and requested in the same trade.';
  end if;

  for item_id in
    select selected.item_id
      from (
        select unnest(p_offer_card_ids) as item_id
        union
        select unnest(p_request_card_ids) as item_id
      ) selected
     order by selected.item_id
  loop
    perform pg_advisory_xact_lock(hashtextextended(item_id::text, 0));
  end loop;

  for item_id, expected_owner in
    select selected.item_id, selected.owner_id
      from (
        select unnest(p_offer_card_ids) as item_id, p_proposer_id as owner_id
        union all
        select unnest(p_request_card_ids) as item_id, p_recipient_id as owner_id
      ) selected
     order by selected.item_id
  loop
    select inventory.user_id, card.is_untradeable
      into actual_owner, card_untradeable
      from public.user_cards inventory
      join public.cards card on card.id = inventory.card_id
     where inventory.id = item_id
     for update of inventory, card;
    if actual_owner is null or actual_owner <> expected_owner then
      raise exception 'A selected card is not owned by its trade participant.';
    end if;
    if card_untradeable then
      raise exception 'Intransferible cards cannot be traded.';
    end if;
    if exists (
      select 1 from public.market_listings
       where user_card_id = item_id and status = 'active'
    ) or exists (
      select 1 from public.market_auctions
       where user_card_id = item_id and status = 'active'
    ) or exists (
      select 1 from public.trade_items item
        join public.trade_offers offer on offer.id = item.trade_id
       where item.user_card_id = item_id and offer.status = 'pending'
    ) or exists (
      select 1 from public.card_gifts gift
       where gift.user_card_id = item_id and gift.status = 'pending'
    ) then
      raise exception 'A selected card is already reserved in another offer.';
    end if;
  end loop;

  insert into public.trade_offers (proposer_id, recipient_id)
  values (p_proposer_id, p_recipient_id)
  returning id into offer_id;
  insert into public.trade_items (trade_id, owner_id, user_card_id)
  select offer_id, p_proposer_id, selected.item_id
    from unnest(p_offer_card_ids) as selected(item_id);
  insert into public.trade_items (trade_id, owner_id, user_card_id)
  select offer_id, p_recipient_id, selected.item_id
    from unnest(p_request_card_ids) as selected(item_id);

  select handle into actor_handle
    from public.profiles
   where id = p_proposer_id;
  perform public.create_notification(
    p_recipient_id,
    'trade_offer',
    'Nueva propuesta de intercambio',
    format('%s te envió una propuesta de intercambio.', coalesce('@' || actor_handle, 'Un coleccionista')),
    '/social',
    p_proposer_id,
    jsonb_build_object(
      'tradeId', offer_id,
      'offeredCards', cardinality(p_offer_card_ids),
      'requestedCards', cardinality(p_request_card_ids),
      'actorHandle', actor_handle
    )
  );

  return offer_id;
end;
$$;

create or replace function public.respond_trade_offer(
  p_user_id uuid,
  p_offer_id uuid,
  p_action text
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  offer_row public.trade_offers%rowtype;
  item_id uuid;
  item_count integer;
  actor_handle text;
  counterpart_id uuid;
begin
  select * into offer_row
    from public.trade_offers
   where id = p_offer_id;
  if not found or offer_row.status <> 'pending' then
    raise exception 'Trade offer is no longer pending.';
  end if;
  if p_action not in ('accept', 'decline', 'cancel') then
    raise exception 'Invalid trade action.';
  end if;
  if (p_action in ('accept', 'decline') and p_user_id <> offer_row.recipient_id)
    or (p_action = 'cancel' and p_user_id <> offer_row.proposer_id) then
    raise exception 'You cannot respond to this trade offer.';
  end if;

  select handle into actor_handle
    from public.profiles
   where id = p_user_id;

  if p_action = 'accept' then
    for item_id in
      select user_card_id from public.trade_items
       where trade_id = p_offer_id
       order by user_card_id
    loop
      perform pg_advisory_xact_lock(hashtextextended(item_id::text, 0));
    end loop;
  end if;

  select * into offer_row
    from public.trade_offers
   where id = p_offer_id
   for update;
  if not found or offer_row.status <> 'pending' then
    raise exception 'Trade offer is no longer pending.';
  end if;
  if offer_row.expires_at <= now() then
    update public.trade_offers
       set status = 'expired', updated_at = now()
     where id = p_offer_id;
    counterpart_id := case
      when p_user_id = offer_row.proposer_id then offer_row.recipient_id
      else offer_row.proposer_id
    end;
    perform public.create_notification(
      counterpart_id,
      'trade_expired',
      'Intercambio expirado',
      'La propuesta de intercambio expiró sin respuesta.',
      '/social',
      null,
      jsonb_build_object('tradeId', p_offer_id, 'actorHandle', actor_handle)
    );
    return 'expired';
  end if;

  if p_action in ('decline', 'cancel') then
    update public.trade_offers
       set status = case p_action when 'decline' then 'declined' else 'cancelled' end,
           updated_at = now()
     where id = p_offer_id;
    counterpart_id := case
      when p_user_id = offer_row.proposer_id then offer_row.recipient_id
      else offer_row.proposer_id
    end;
    perform public.create_notification(
      counterpart_id,
      case p_action when 'decline' then 'trade_declined' else 'trade_cancelled' end,
      case p_action when 'decline' then 'Intercambio rechazado' else 'Intercambio cancelado' end,
      case
        when p_action = 'decline'
          then format('%s rechazó tu propuesta de intercambio.', coalesce('@' || actor_handle, 'Un coleccionista'))
        else format('%s canceló la propuesta de intercambio.', coalesce('@' || actor_handle, 'Un coleccionista'))
      end,
      '/social',
      p_user_id,
      jsonb_build_object('tradeId', p_offer_id, 'actorHandle', actor_handle)
    );
    return p_action;
  end if;

  select count(*) into item_count
    from public.trade_items item
    join public.user_cards inventory on inventory.id = item.user_card_id
    join public.cards card on card.id = inventory.card_id
   where item.trade_id = p_offer_id
     and inventory.user_id = item.owner_id
     and not card.is_untradeable;
  if item_count <> (
    select count(*) from public.trade_items where trade_id = p_offer_id
  ) then
    raise exception 'A trade card is no longer owned or has become untradeable.';
  end if;

  update public.user_cards inventory
     set user_id = case item.owner_id
       when offer_row.proposer_id then offer_row.recipient_id
       else offer_row.proposer_id
     end,
         acquired_via = 'trade'
    from public.trade_items item
   where item.trade_id = p_offer_id and inventory.id = item.user_card_id;
  update public.trade_offers
     set status = 'accepted', updated_at = now()
   where id = p_offer_id;

  perform public.create_notification(
    offer_row.proposer_id,
    'trade_accepted',
    'Intercambio aceptado',
    format('%s aceptó tu propuesta de intercambio.', coalesce('@' || actor_handle, 'Un coleccionista')),
    '/social',
    p_user_id,
    jsonb_build_object('tradeId', p_offer_id, 'actorHandle', actor_handle)
  );
  return 'accepted';
end;
$$;

create or replace function public.send_card_gift(
  p_sender_id uuid,
  p_recipient_id uuid,
  p_user_card_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  gift_id uuid;
  card_owner_id uuid;
  card_untradeable boolean;
  card_name text;
  actor_handle text;
begin
  if p_sender_id is null or p_recipient_id is null or p_sender_id = p_recipient_id then
    raise exception 'Gift recipient is invalid.';
  end if;
  if not exists (
    select 1
      from public.friendships
     where status = 'accepted'
       and user_low = least(p_sender_id, p_recipient_id)
       and user_high = greatest(p_sender_id, p_recipient_id)
  ) then
    raise exception 'Gifts are available between accepted friends only.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user_card_id::text, 0));
  select inventory.user_id, card.name, card.is_untradeable
    into card_owner_id, card_name, card_untradeable
    from public.user_cards inventory
    join public.cards card on card.id = inventory.card_id
   where inventory.id = p_user_card_id
   for update of inventory, card;
  if card_owner_id is null or card_owner_id <> p_sender_id then
    raise exception 'You do not own this card.';
  end if;
  if card_untradeable then
    raise exception 'Intransferible cards cannot be gifted.';
  end if;
  if exists (
    select 1 from public.market_listings
     where user_card_id = p_user_card_id and status = 'active'
  ) or exists (
    select 1 from public.market_auctions
     where user_card_id = p_user_card_id and status = 'active'
  ) or exists (
    select 1 from public.trade_items item
      join public.trade_offers offer on offer.id = item.trade_id
     where item.user_card_id = p_user_card_id and offer.status = 'pending'
  ) then
    raise exception 'This card is reserved in another offer.';
  end if;

  insert into public.card_gifts (sender_id, recipient_id, user_card_id, status)
  values (p_sender_id, p_recipient_id, p_user_card_id, 'completed')
  returning id into gift_id;
  update public.user_cards
     set user_id = p_recipient_id, acquired_via = 'gift'
   where id = p_user_card_id and user_id = p_sender_id;

  select handle into actor_handle
    from public.profiles
   where id = p_sender_id;
  perform public.create_notification(
    p_recipient_id,
    'gift_received',
    'Recibiste un regalo',
    format('%s te envió %s.', coalesce('@' || actor_handle, 'Un coleccionista'), card_name),
    '/social',
    p_sender_id,
    jsonb_build_object(
      'giftId', gift_id,
      'userCardId', p_user_card_id,
      'cardName', card_name,
      'actorHandle', actor_handle
    )
  );

  return gift_id;
end;
$$;

create or replace function public.place_market_auction_bid(
  p_bidder_id uuid,
  p_auction_id uuid,
  p_amount bigint
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  auction_row public.market_auctions%rowtype;
  bidder_coins bigint;
  required_coins bigint;
  inventory_id_value uuid;
  card_owner_id uuid;
  card_untradeable boolean;
  card_name text;
  actor_handle text;
  previous_bidder_id uuid;
  is_buyout boolean := false;
begin
  if p_bidder_id is null or p_auction_id is null or p_amount is null or p_amount <= 0 then
    raise exception 'Bid must be greater than zero.';
  end if;
  select user_card_id into inventory_id_value
    from public.market_auctions
   where id = p_auction_id;
  if not found then
    raise exception 'Auction is not active.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(inventory_id_value::text, 0));
  select inventory.user_id, card.name, card.is_untradeable
    into card_owner_id, card_name, card_untradeable
    from public.user_cards inventory
    join public.cards card on card.id = inventory.card_id
   where inventory.id = inventory_id_value
   for update of inventory, card;

  select * into auction_row
    from public.market_auctions
   where id = p_auction_id
   for update;
  if not found or auction_row.status <> 'active' then
    raise exception 'Auction is not active.';
  end if;
  if card_owner_id is null or card_owner_id <> auction_row.seller_id then
    raise exception 'Auction card is no longer owned by the seller.';
  end if;
  if card_untradeable then
    raise exception 'This card is marked as untradeable.';
  end if;
  if auction_row.ends_at <= now() then
    return public.finalize_market_auction(p_auction_id);
  end if;
  if auction_row.seller_id = p_bidder_id then
    raise exception 'You cannot bid on your own auction.';
  end if;
  if p_amount < greatest(auction_row.starting_price, auction_row.current_bid + 1) then
    raise exception 'Bid must exceed the current price.';
  end if;
  if auction_row.buyout_price is not null and p_amount > auction_row.buyout_price then
    raise exception 'Bid cannot exceed the buyout price.';
  end if;

  previous_bidder_id := auction_row.highest_bidder_id;
  is_buyout := auction_row.buyout_price is not null
    and p_amount = auction_row.buyout_price;
  required_coins := case
    when auction_row.highest_bidder_id = p_bidder_id
      then p_amount - auction_row.current_bid
    else p_amount
  end;
  perform 1
    from public.wallets
   where user_id in (p_bidder_id, auction_row.highest_bidder_id)
   order by user_id
   for update;
  select coins into bidder_coins
    from public.wallets
   where user_id = p_bidder_id;
  if bidder_coins is null then
    raise exception 'Bidder wallet not found.';
  end if;
  if bidder_coins < required_coins then
    raise exception 'Not enough coins to place this bid.';
  end if;

  if auction_row.highest_bidder_id is not null
    and auction_row.highest_bidder_id <> p_bidder_id then
    update public.wallets
       set coins = coins + auction_row.current_bid, updated_at = now()
     where user_id = auction_row.highest_bidder_id;
  end if;
  update public.wallets
     set coins = coins - required_coins, updated_at = now()
   where user_id = p_bidder_id;
  insert into public.auction_bids (auction_id, bidder_id, amount)
  values (p_auction_id, p_bidder_id, p_amount);
  update public.market_auctions
     set current_bid = p_amount,
         highest_bidder_id = p_bidder_id,
         updated_at = now()
   where id = p_auction_id;

  select handle into actor_handle
    from public.profiles
   where id = p_bidder_id;

  if previous_bidder_id is not null and previous_bidder_id <> p_bidder_id then
    perform public.create_notification(
      previous_bidder_id,
      'auction_outbid',
      'Te superaron en una subasta',
      format('Tu puja por %s ya no es la más alta.', card_name),
      '/market',
      p_bidder_id,
      jsonb_build_object(
        'auctionId', p_auction_id,
        'amount', p_amount,
        'cardName', card_name,
        'actorHandle', actor_handle
      )
    );
  end if;

  if not is_buyout then
    perform public.create_notification(
      auction_row.seller_id,
      'auction_bid',
      'Nueva puja en tu subasta',
      format('%s pujó %s monedas por %s.',
        coalesce('@' || actor_handle, 'Un coleccionista'),
        p_amount,
        card_name),
      '/market',
      p_bidder_id,
      jsonb_build_object(
        'auctionId', p_auction_id,
        'amount', p_amount,
        'cardName', card_name,
        'actorHandle', actor_handle
      )
    );
  end if;

  if is_buyout then
    return public.finalize_market_auction(p_auction_id);
  end if;
  return 'active';
end;
$$;

create or replace function public.finalize_market_auction(p_auction_id uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  auction_row public.market_auctions%rowtype;
  inventory_id_value uuid;
  card_owner_id uuid;
  card_id_value uuid;
  card_untradeable boolean;
  card_name text;
begin
  select user_card_id into inventory_id_value
    from public.market_auctions
   where id = p_auction_id;
  if not found then
    raise exception 'Auction not found.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(inventory_id_value::text, 0));
  select inventory.user_id, card.id, card.name, card.is_untradeable
    into card_owner_id, card_id_value, card_name, card_untradeable
    from public.user_cards inventory
    join public.cards card on card.id = inventory.card_id
   where inventory.id = inventory_id_value
   for update of inventory, card;

  select * into auction_row
    from public.market_auctions
   where id = p_auction_id
   for update;
  if not found then
    raise exception 'Auction not found.';
  end if;
  if auction_row.status <> 'active' then
    return auction_row.status;
  end if;
  if auction_row.ends_at > now()
    and not (
      auction_row.buyout_price is not null
      and auction_row.current_bid >= auction_row.buyout_price
    ) then
    raise exception 'Auction is still active.';
  end if;
  if auction_row.highest_bidder_id is null then
    update public.market_auctions
       set status = 'expired', updated_at = now()
     where id = p_auction_id;
    perform public.create_notification(
      auction_row.seller_id,
      'auction_expired',
      'Subasta finalizada',
      format('Tu subasta por %s terminó sin pujas.', card_name),
      '/market',
      null,
      jsonb_build_object('auctionId', p_auction_id, 'cardName', card_name)
    );
    return 'expired';
  end if;

  if card_id_value is null or card_owner_id <> auction_row.seller_id then
    raise exception 'Auction card is no longer owned by the seller.';
  end if;
  if card_untradeable then
    update public.wallets
       set coins = coins + auction_row.current_bid, updated_at = now()
     where user_id = auction_row.highest_bidder_id;
    update public.market_auctions
       set status = 'cancelled', updated_at = now()
     where id = p_auction_id;
    perform public.create_notification(
      auction_row.highest_bidder_id,
      'auction_cancelled',
      'Subasta cancelada',
      format('La subasta por %s fue cancelada y tus monedas fueron devueltas.', card_name),
      '/market',
      null,
      jsonb_build_object('auctionId', p_auction_id, 'cardName', card_name)
    );
    perform public.create_notification(
      auction_row.seller_id,
      'auction_cancelled',
      'Subasta cancelada',
      format('No se pudo entregar %s; la subasta fue cancelada.', card_name),
      '/market',
      null,
      jsonb_build_object('auctionId', p_auction_id, 'cardName', card_name)
    );
    return 'cancelled';
  end if;

  update public.wallets
     set coins = coins + auction_row.current_bid, updated_at = now()
   where user_id = auction_row.seller_id;
  if not found then
    raise exception 'Seller wallet not found.';
  end if;
  update public.user_cards
     set user_id = auction_row.highest_bidder_id
   where id = auction_row.user_card_id and user_id = auction_row.seller_id;
  update public.market_auctions
     set status = 'completed', updated_at = now()
   where id = p_auction_id;

  perform public.create_notification(
    auction_row.highest_bidder_id,
    'auction_won',
    'Ganaste la subasta',
    format('Ganaste %s por %s monedas.', card_name, auction_row.current_bid),
    '/market',
    null,
    jsonb_build_object(
      'auctionId', p_auction_id,
      'amount', auction_row.current_bid,
      'cardName', card_name
    )
  );
  perform public.create_notification(
    auction_row.seller_id,
    'auction_sold',
    'Vendiste una carta',
    format('Vendiste %s por %s monedas.', card_name, auction_row.current_bid),
    '/market',
    null,
    jsonb_build_object(
      'auctionId', p_auction_id,
      'amount', auction_row.current_bid,
      'cardName', card_name
    )
  );

  return 'completed';
end;
$$;

notify pgrst, 'reload schema';

commit;
