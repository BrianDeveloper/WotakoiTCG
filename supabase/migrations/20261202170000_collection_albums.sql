begin;

create table if not exists public.collection_albums (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  description text not null default '' check (char_length(description) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists collection_albums_user_idx
  on public.collection_albums (user_id, created_at desc);

create table if not exists public.collection_album_cards (
  album_id uuid not null references public.collection_albums (id) on delete cascade,
  card_id uuid not null references public.cards (id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (album_id, card_id)
);

create index if not exists collection_album_cards_card_idx
  on public.collection_album_cards (card_id);

drop trigger if exists collection_albums_set_updated_at on public.collection_albums;
create trigger collection_albums_set_updated_at
  before update on public.collection_albums
  for each row execute function public.set_updated_at();

alter table public.collection_albums enable row level security;
alter table public.collection_album_cards enable row level security;

drop policy if exists "Users manage their own collection albums" on public.collection_albums;
create policy "Users manage their own collection albums"
  on public.collection_albums for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "Users manage cards in their own albums" on public.collection_album_cards;
create policy "Users manage cards in their own albums"
  on public.collection_album_cards for all to authenticated
  using (
    exists (
      select 1 from public.collection_albums album
       where album.id = album_id
         and album.user_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.collection_albums album
       where album.id = album_id
         and album.user_id = (select auth.uid())
    )
  );

grant select, insert, update, delete on public.collection_albums to authenticated;
grant select, insert, update, delete on public.collection_album_cards to authenticated;
grant all on public.collection_albums, public.collection_album_cards to service_role;

commit;
