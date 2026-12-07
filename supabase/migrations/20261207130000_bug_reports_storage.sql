begin;

create table if not exists public.bug_reports (
  id uuid primary key default gen_random_uuid(),
  report_type text not null check (report_type in ('bug', 'suggestion')),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  description text not null check (char_length(btrim(description)) between 1 and 4000),
  user_id uuid references auth.users(id) on delete set null,
  anon_id uuid,
  author_label text not null check (char_length(btrim(author_label)) between 1 and 160),
  attachment_paths text[] not null default '{}',
  created_at timestamptz not null default now(),
  constraint bug_reports_author_presence check ((user_id is not null) <> (anon_id is not null)),
  constraint bug_reports_attachments_limit check (cardinality(attachment_paths) <= 3)
);

create index if not exists bug_reports_created_at_idx
  on public.bug_reports (created_at desc);

create index if not exists bug_reports_user_id_idx
  on public.bug_reports (user_id)
  where user_id is not null;

alter table public.bug_reports enable row level security;

drop policy if exists "Users can read own reports" on public.bug_reports;
create policy "Users can read own reports"
  on public.bug_reports
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or (select public.is_admin())
  );

drop policy if exists "Users can create own reports" on public.bug_reports;
create policy "Users can create own reports"
  on public.bug_reports
  for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and anon_id is null
  );

drop policy if exists "Anonymous visitors can create reports" on public.bug_reports;
create policy "Anonymous visitors can create reports"
  on public.bug_reports
  for insert
  to anon
  with check (
    user_id is null
    and anon_id is not null
  );

drop policy if exists "Admins can manage reports" on public.bug_reports;
create policy "Admins can manage reports"
  on public.bug_reports
  for all
  to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

grant select, insert on public.bug_reports to authenticated;
grant insert on public.bug_reports to anon;
grant select, insert, update, delete on public.bug_reports to service_role;

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'report-attachments',
  'report-attachments',
  false,
  5242880,
  array['image/gif', 'image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set
  name = excluded.name,
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.can_upload_report_attachment(object_name text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  report_id_text text;
  owner_key text;
  report_row public.bug_reports%rowtype;
begin
  if object_name is null then
    return false;
  end if;

  report_id_text := split_part(object_name, '/', 1);
  owner_key := split_part(object_name, '/', 2);

  if report_id_text = '' or owner_key = '' then
    return false;
  end if;

  select *
    into report_row
    from public.bug_reports
   where id::text = report_id_text;

  if not found then
    return false;
  end if;

  if report_row.user_id is not null then
    return report_row.user_id = (select auth.uid())
      and owner_key = report_row.user_id::text;
  end if;

  return report_row.anon_id is not null
    and owner_key = report_row.anon_id::text;
end;
$$;

revoke all on function public.can_upload_report_attachment(text)
  from public, anon, authenticated;
grant execute on function public.can_upload_report_attachment(text)
  to anon, authenticated, service_role;

drop policy if exists "Report owners can upload attachments" on storage.objects;
create policy "Report owners can upload attachments"
  on storage.objects
  for insert
  to anon, authenticated
  with check (
    bucket_id = 'report-attachments'
    and (select public.can_upload_report_attachment(name))
  );

drop policy if exists "Admins can view report attachments" on storage.objects;
create policy "Admins can view report attachments"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'report-attachments'
    and (select public.is_admin())
  );

drop policy if exists "Admins can delete report attachments" on storage.objects;
create policy "Admins can delete report attachments"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'report-attachments'
    and (select public.is_admin())
  );

commit;
