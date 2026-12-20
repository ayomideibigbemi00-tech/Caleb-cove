-- Caleb's Cove: run this once in Supabase → SQL Editor → New query → Run.
-- It creates the tables for the gratitude wall, the shared playlist and the game leaderboard.

create extension if not exists pgcrypto;

-- Notes on the wall -------------------------------------------------------
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 40),
  cat text not null check (cat in ('people','growth','moments','little')),
  text text not null check (char_length(text) between 1 and 600),
  hearts int not null default 0,
  owner_token uuid not null,
  created_at timestamptz not null default now()
);

-- Songs people add to the shared playlist --------------------------------
create table if not exists public.songs (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 40),
  title text not null check (char_length(title) between 1 and 80),
  artist text check (char_length(artist) <= 80),
  link text check (link is null or link = '' or link like 'https://%'),
  owner_token uuid not null,
  created_at timestamptz not null default now()
);

-- Snowfall game scores ----------------------------------------------------
create table if not exists public.scores (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 40),
  score int not null check (score between 0 and 2000),
  created_at timestamptz not null default now()
);

alter table public.posts enable row level security;
alter table public.songs enable row level security;
alter table public.scores enable row level security;

-- Anyone with the site can read and add. Nobody can see owner tokens.
drop policy if exists "read posts" on public.posts;
drop policy if exists "add posts" on public.posts;
create policy "read posts" on public.posts for select to anon using (true);
create policy "add posts" on public.posts for insert to anon with check (true);

drop policy if exists "read songs" on public.songs;
drop policy if exists "add songs" on public.songs;
create policy "read songs" on public.songs for select to anon using (true);
create policy "add songs" on public.songs for insert to anon with check (true);

drop policy if exists "read scores" on public.scores;
drop policy if exists "add scores" on public.scores;
create policy "read scores" on public.scores for select to anon using (true);
create policy "add scores" on public.scores for insert to anon with check (true);

revoke all on public.posts, public.songs, public.scores from anon;
grant select (id, name, cat, text, hearts, created_at) on public.posts to anon;
grant insert (name, cat, text, owner_token) on public.posts to anon;
grant select (id, name, title, artist, link, created_at) on public.songs to anon;
grant insert (name, title, artist, link, owner_token) on public.songs to anon;
grant select, insert on public.scores to anon;

-- Hearts and removing your own notes go through these functions ----------
create or replace function public.heart_post(p uuid, delta int)
returns void language sql security definer set search_path = public as $$
  update posts set hearts = greatest(0, hearts + case when delta > 0 then 1 else -1 end) where id = p;
$$;

create or replace function public.remove_post(p uuid, token uuid)
returns void language sql security definer set search_path = public as $$
  delete from posts where id = p and owner_token = token;
$$;

create or replace function public.remove_song(p uuid, token uuid)
returns void language sql security definer set search_path = public as $$
  delete from songs where id = p and owner_token = token;
$$;

grant execute on function public.heart_post(uuid, int) to anon;
grant execute on function public.remove_post(uuid, uuid) to anon;
grant execute on function public.remove_song(uuid, uuid) to anon;

-- Live updates on the wall
do $$ begin
  alter publication supabase_realtime add table public.posts;
exception when others then null; end $$;

-- Memories of the year (photos) ------------------------------------------
create table if not exists public.memories (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 40),
  caption text check (char_length(caption) <= 200),
  path text not null check (path like 'm/%'),
  hearts int not null default 0,
  owner_token uuid not null,
  created_at timestamptz not null default now()
);
alter table public.memories enable row level security;
drop policy if exists "read memories" on public.memories;
drop policy if exists "add memories" on public.memories;
create policy "read memories" on public.memories for select to anon using (true);
create policy "add memories" on public.memories for insert to anon with check (true);
revoke all on public.memories from anon;
grant select (id, name, caption, path, hearts, created_at) on public.memories to anon;
grant insert (name, caption, path, owner_token) on public.memories to anon;

create or replace function public.heart_memory(p uuid, delta int)
returns void language sql security definer set search_path = public as $$
  update memories set hearts = greatest(0, hearts + case when delta > 0 then 1 else -1 end) where id = p;
$$;
create or replace function public.remove_memory(p uuid, token uuid)
returns void language sql security definer set search_path = public as $$
  delete from memories where id = p and owner_token = token;
$$;
grant execute on function public.heart_memory(uuid, int) to anon;
grant execute on function public.remove_memory(uuid, uuid) to anon;

-- Photo storage: public to view, anyone can upload images up to 5 MB into m/
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('memories', 'memories', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 5242880, allowed_mime_types = array['image/jpeg','image/png','image/webp'];

drop policy if exists "upload memories" on storage.objects;
create policy "upload memories" on storage.objects for insert to anon
  with check (bucket_id = 'memories' and (storage.foldername(name))[1] = 'm');


-- Then run upgrade-1.sql (guestbook map and moderation) , upgrade-2.sql (wishes, reactions, games, stats) , upgrade-3.sql (playlist votes, lanterns) , upgrade-4.sql (spam protection) and upgrade-5.sql (visitor reset).
