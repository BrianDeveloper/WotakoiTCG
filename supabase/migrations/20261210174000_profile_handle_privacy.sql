begin;

-- Allow dots in handles for custom @handle values
alter table public.profiles
  drop constraint profiles_handle_check;

alter table public.profiles
  add constraint profiles_handle_check
  check (handle ~ '^[a-z0-9_.]{3,24}$');

-- Profile privacy setting
alter table public.profiles
  add column if not exists profile_privacy text not null default 'public'
  check (profile_privacy in ('public', 'friends_only', 'private'));

create index if not exists profiles_handle_idx on public.profiles (handle);
create index if not exists profiles_privacy_idx on public.profiles (profile_privacy);

-- RLS: allow public read of handle/display_name/avatar for public profiles
alter table public.profiles enable row level security;

drop policy if exists "Public profiles are readable by everyone" on public.profiles;
create policy "Public profiles are readable by everyone"
  on public.profiles
  for select
  to authenticated
  using (
    profile_privacy = 'public'
  );

drop policy if exists "Friends-only profiles are readable by friends" on public.profiles;
create policy "Friends-only profiles are readable by friends"
  on public.profiles
  for select
  to authenticated
  using (
    profile_privacy = 'friends_only'
    and exists (
      select 1
        from public.friendships
       where status = 'accepted'
         and (
           (user_low = auth.uid() and user_high = profiles.id)
           or (user_high = auth.uid() and user_low = profiles.id)
         )
    )
  );

drop policy if exists "Users can read their own profile" on public.profiles;
create policy "Users can read their own profile"
  on public.profiles
  for select
  to authenticated
  using (id = auth.uid());

drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile"
  on public.profiles
  for update
  to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

grant select (id, handle, display_name, about_me, avatar_url, banner_url, top_card_id, profile_privacy, created_at) on public.profiles to authenticated;
grant update (handle, display_name, about_me, avatar_url, banner_url, top_card_id, profile_privacy) on public.profiles to authenticated;
grant all on public.profiles to service_role;

commit;
