begin;

alter table public.advent_calendar_rewards
  add column if not exists background_url text;

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'advent-calendar-media',
  'advent-calendar-media',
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

create policy "Admins can upload advent calendar backgrounds"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'advent-calendar-media'
    and (select public.is_admin())
  );

create policy "Admins can view advent calendar backgrounds"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'advent-calendar-media'
    and (select public.is_admin())
  );

create policy "Admins can delete advent calendar backgrounds"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'advent-calendar-media'
    and (select public.is_admin())
  );

commit;
