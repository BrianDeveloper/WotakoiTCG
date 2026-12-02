begin;

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'banner-media',
  'banner-media',
  true,
  5242880,
  array['image/gif', 'image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set
  name = excluded.name,
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Admins can upload banner backgrounds" on storage.objects;
create policy "Admins can upload banner backgrounds"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'banner-media'
    and (select public.is_admin())
  );

drop policy if exists "Admins can view banner backgrounds" on storage.objects;
create policy "Admins can view banner backgrounds"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'banner-media'
    and (select public.is_admin())
  );

drop policy if exists "Admins can delete banner backgrounds" on storage.objects;
create policy "Admins can delete banner backgrounds"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'banner-media'
    and (select public.is_admin())
  );

create or replace function public.pull_banner_batch(
  p_user_id uuid,
  p_banner_slug text,
  p_count integer
)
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
  pull_number integer;
begin
  if p_count is null or p_count < 1 or p_count > 10 then
    raise exception 'Banner pull quantity must be between 1 and 10.';
  end if;

  for pull_number in 1..p_count loop
    return query
      select pulled.pull_id,
             pulled.inventory_id,
             pulled.card_id,
             pulled.card_name,
             pulled.card_rarity,
             pulled.card_image_url
        from public.pull_banner(p_user_id, p_banner_slug) as pulled;
  end loop;
end;
$$;

create or replace function public.admin_save_permanent_banner(
  p_name text,
  p_description text,
  p_background_url text,
  p_is_active boolean,
  p_cost_tickets integer,
  p_daily_pull_limit integer,
  p_rates jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  permanent_banner_id uuid;
begin
  if p_name is null or length(btrim(p_name)) = 0 or length(p_name) > 100 then
    raise exception 'Invalid permanent banner name.';
  end if;
  if p_description is null or length(p_description) > 1000 then
    raise exception 'Invalid permanent banner description.';
  end if;
  if p_is_active is null then
    raise exception 'Permanent banner active state is required.';
  end if;
  if p_cost_tickets is null or p_cost_tickets < 1 or p_cost_tickets > 100 then
    raise exception 'Invalid permanent banner ticket cost.';
  end if;
  if p_daily_pull_limit is null or p_daily_pull_limit < 1 or p_daily_pull_limit > 10 then
    raise exception 'Invalid permanent banner daily pull limit.';
  end if;
  if p_rates is null or jsonb_typeof(p_rates) <> 'array' then
    raise exception 'Banner rates must be an array.';
  end if;
  if exists (
    select rate_entry.value->>'rarity'
      from jsonb_array_elements(p_rates) as rate_entry(value)
     group by rate_entry.value->>'rarity'
    having count(*) > 1
  ) then
    raise exception 'Banner rates contain duplicate rarities.';
  end if;

  update public.banners
     set name = btrim(p_name),
         description = p_description,
         background_url = nullif(btrim(coalesce(p_background_url, '')), ''),
         is_active = p_is_active,
         cost_tickets = p_cost_tickets,
         daily_pull_limit = p_daily_pull_limit,
         updated_at = now()
   where kind = 'permanent'
   returning id into permanent_banner_id;

  if permanent_banner_id is null then
    raise exception 'Permanent banner not found.';
  end if;

  delete from public.banner_rates where banner_id = permanent_banner_id;
  insert into public.banner_rates (banner_id, rarity, rate)
  select permanent_banner_id, rate_entry.value->>'rarity', (rate_entry.value->>'rate')::numeric
    from jsonb_array_elements(p_rates) as rate_entry(value)
   where (rate_entry.value->>'rate')::numeric > 0;

  if not exists (
    select 1 from public.banner_rates
     where banner_id = permanent_banner_id and rate > 0
  ) then
    raise exception 'Configure at least one positive rarity rate.';
  end if;
  if exists (
    select 1
      from public.banner_rates rate
     where rate.banner_id = permanent_banner_id
       and rate.rate > 0
       and not exists (
         select 1
           from public.cards card
          where card.is_active and card.rarity = rate.rarity
       )
  ) then
    raise exception 'Every enabled rarity rate must have at least one active card.';
  end if;

  return permanent_banner_id;
end;
$$;

revoke all on function public.pull_banner_batch(uuid, text, integer)
  from public, anon, authenticated;
revoke all on function public.admin_save_permanent_banner(
  text, text, text, boolean, integer, integer, jsonb
) from public, anon, authenticated;

grant execute on function public.pull_banner_batch(uuid, text, integer) to service_role;
grant execute on function public.admin_save_permanent_banner(
  text, text, text, boolean, integer, integer, jsonb
) to service_role;

commit;
