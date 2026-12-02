begin;

create or replace function public.pull_banner(p_user_id uuid, p_banner_slug text)
returns table (
  pull_id uuid,
  inventory_id uuid,
  card_id uuid,
  card_name text,
  card_rarity text,
  card_image_url text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  banner_row public.banners%rowtype;
  wallet_row public.wallets%rowtype;
  selected_rarity text;
  selected_card_id uuid;
  selected_card public.cards%rowtype;
  rate_total numeric;
  rate_draw numeric;
  pool_total numeric;
  pool_draw numeric;
  new_inventory_id uuid;
  new_pull_id uuid;
begin
  select * into banner_row
    from public.banners banner
   where banner.slug = p_banner_slug
     and banner.is_active
     and (banner.starts_at is null or banner.starts_at <= now())
     and (banner.ends_at is null or banner.ends_at > now())
   for update;
  if not found then
    raise exception 'Banner is not active.';
  end if;

  select * into wallet_row
    from public.wallets
   where user_id = p_user_id
   for update;
  if not found then
    raise exception 'Ticket wallet does not exist.';
  end if;

  if wallet_row.tickets < banner_row.cost_tickets then
    raise exception 'Not enough tickets.';
  end if;

  select coalesce(sum(rate.rate), 0) into rate_total
    from public.banner_rates rate
   where rate.banner_id = banner_row.id;
  if rate_total <= 0 then
    raise exception 'Banner rarity rates are not configured.';
  end if;

  rate_draw := random() * rate_total;
  select chosen.rarity into selected_rarity
    from (
      select rate.rarity,
             sum(rate.rate) over (order by rate.rarity) as cumulative_rate
        from public.banner_rates rate
       where rate.banner_id = banner_row.id
    ) chosen
   where chosen.cumulative_rate > rate_draw
   order by chosen.cumulative_rate
   limit 1;

  select coalesce(sum(coalesce(pool.weight, 1)), 0) into pool_total
    from public.cards card
    left join public.banner_pool_cards pool
      on pool.card_id = card.id and pool.banner_id = banner_row.id
   where card.is_active
     and card.rarity = selected_rarity
     and (
       banner_row.kind = 'permanent'
       or banner_row.pool_mode = 'dynamic'
       or pool.card_id is not null
     );
  if pool_total <= 0 then
    raise exception 'No active cards match the selected banner rarity.';
  end if;

  pool_draw := random() * pool_total;
  select candidates.card_id into selected_card_id
    from (
      select card.id as card_id,
             sum(coalesce(pool.weight, 1)) over (order by card.id) as cumulative_weight
        from public.cards card
        left join public.banner_pool_cards pool
          on pool.card_id = card.id and pool.banner_id = banner_row.id
       where card.is_active
         and card.rarity = selected_rarity
         and (
           banner_row.kind = 'permanent'
           or banner_row.pool_mode = 'dynamic'
           or pool.card_id is not null
         )
    ) candidates
   where candidates.cumulative_weight >= pool_draw
   order by candidates.cumulative_weight
   limit 1;
  select * into selected_card from public.cards where id = selected_card_id;

  update public.wallets
     set tickets = tickets - banner_row.cost_tickets,
         updated_at = now()
   where user_id = p_user_id;
  insert into public.user_cards (user_id, card_id, acquired_via)
  values (p_user_id, selected_card.id, 'banner')
  returning id into new_inventory_id;
  insert into public.banner_pulls (user_id, banner_id, user_card_id)
  values (p_user_id, banner_row.id, new_inventory_id)
  returning id into new_pull_id;

  pull_id := new_pull_id;
  inventory_id := new_inventory_id;
  card_id := selected_card.id;
  card_name := selected_card.name;
  card_rarity := selected_card.rarity;
  card_image_url := selected_card.image_url;
  return next;
end;
$$;

revoke all on function public.pull_banner(uuid, text) from public, anon, authenticated;
grant execute on function public.pull_banner(uuid, text) to service_role;

commit;
