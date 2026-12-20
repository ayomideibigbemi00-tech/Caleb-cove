-- Caleb's Cove upgrade 2: wishes jar, reactions, game boards, visitor stats.
-- Run after upgrade-1.sql. Safe to run more than once.

-- Wishes for 2027: anyone can drop one in, nobody can read them until New Year's Eve.
create table if not exists public.wishes (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 40),
  text text not null check (char_length(text) between 1 and 300),
  owner_token uuid not null,
  created_at timestamptz not null default now()
);
alter table public.wishes enable row level security;
drop policy if exists "read wishes" on public.wishes;
drop policy if exists "add wishes" on public.wishes;
-- The jar opens at 31 Dec 2026, 18:00 UTC (evening in Europe and Africa, afternoon in the Americas).
create policy "read wishes" on public.wishes for select to anon using (now() >= timestamptz '2026-12-31 18:00+00');
create policy "add wishes" on public.wishes for insert to anon with check (true);
revoke all on public.wishes from anon;
grant select (id, name, text, created_at) on public.wishes to anon;
grant insert (name, text, owner_token) on public.wishes to anon;
create or replace function public.wish_count()
returns int language sql security definer set search_path = public as $$ select count(*)::int from wishes; $$;
create or replace function public.remove_wish(p uuid, token uuid)
returns void language sql security definer set search_path = public as $$
  delete from wishes where id = p and owner_token = token;
$$;
grant execute on function public.wish_count() to anon;
grant execute on function public.remove_wish(uuid, uuid) to anon;

-- Reactions on notes and photos
alter table public.posts add column if not exists reactions jsonb not null default '{}'::jsonb;
alter table public.memories add column if not exists reactions jsonb not null default '{}'::jsonb;
grant select (reactions) on public.posts to anon;
grant select (reactions) on public.memories to anon;
create or replace function public.react(kind text, p uuid, emoji text, delta int)
returns void language plpgsql security definer set search_path = public as $$
declare d int := case when delta > 0 then 1 else -1 end;
begin
  if emoji not in ('tree', 'laugh', 'moved') then return; end if;
  if kind = 'posts' then
    update posts set reactions = jsonb_set(reactions, array[emoji], to_jsonb(greatest(0, coalesce((reactions->>emoji)::int, 0) + d))) where id = p;
  elsif kind = 'memories' then
    update memories set reactions = jsonb_set(reactions, array[emoji], to_jsonb(greatest(0, coalesce((reactions->>emoji)::int, 0) + d))) where id = p;
  end if;
end $$;
grant execute on function public.react(text, uuid, text, int) to anon;

-- One leaderboard per game
alter table public.scores add column if not exists game text not null default 'snow';
do $$ begin
  alter table public.scores add constraint scores_game_check check (game in ('snow', 'trivia', 'words'));
exception when others then null; end $$;

-- Visitor count: each device says hello once a day. Only the host can read the totals.
create table if not exists public.pings (
  token uuid not null,
  day date not null default current_date,
  primary key (token, day)
);
alter table public.pings enable row level security;
revoke all on public.pings from anon, authenticated;
create or replace function public.ping(token uuid)
returns void language sql security definer set search_path = public as $$
  insert into pings (token) values (token) on conflict do nothing;
$$;
grant execute on function public.ping(uuid) to anon;

create or replace function public.cove_stats(k text)
returns json language plpgsql security definer set search_path = public, extensions as $$
begin
  if not admin_check(k) then return null; end if;
  return json_build_object(
    'visitors', (select count(distinct token) from pings),
    'today', (select count(*) from pings where day = current_date),
    'week', (select count(distinct token) from pings where day > current_date - 7),
    'notes', (select count(*) from posts),
    'memories', (select count(*) from memories),
    'songs', (select count(*) from songs),
    'guests', (select count(*) from visits),
    'countries', (select count(distinct country) from visits),
    'wishes', (select count(*) from wishes),
    'games', (select count(*) from scores),
    'hearts', (select coalesce(sum(hearts), 0) from posts) + (select coalesce(sum(hearts), 0) from memories),
    'daily', (select coalesce(json_agg(json_build_object('day', day, 'n', n) order by day), '[]'::json)
              from (select day, count(*) n from pings where day > current_date - 14 group by day) t)
  );
end $$;
grant execute on function public.cove_stats(text) to anon;

-- admin_remove learns about wishes
create or replace function public.admin_remove(kind text, p uuid, k text)
returns boolean language plpgsql security definer set search_path = public, extensions as $$
declare ph text;
begin
  if not admin_check(k) then return false; end if;
  if kind = 'posts' then delete from posts where id = p;
  elsif kind = 'songs' then delete from songs where id = p;
  elsif kind = 'visits' then delete from visits where id = p;
  elsif kind = 'scores' then delete from scores where id = p;
  elsif kind = 'wishes' then delete from wishes where id = p;
  elsif kind = 'memories' then
    delete from memories where id = p returning path into ph;
    if ph is not null then
      begin delete from storage.objects where bucket_id = 'memories' and name = ph;
      exception when others then null; end;
    end if;
  else return false;
  end if;
  return true;
end $$;

-- Live "who's here" uses Supabase Realtime presence, which needs no table.
