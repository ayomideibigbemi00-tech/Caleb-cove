-- Caleb's Cove upgrade 1: run once in Supabase → SQL Editor → New query → Run.
-- Replace __ADMIN_KEY__ with your own secret first (the copy Claude gave you already has one).

-- Guestbook: where friends are visiting from
create table if not exists public.visits (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 40),
  country text not null check (char_length(country) between 2 and 60),
  city text check (char_length(city) <= 60),
  message text check (char_length(message) <= 160),
  owner_token uuid not null,
  created_at timestamptz not null default now()
);
alter table public.visits enable row level security;
drop policy if exists "read visits" on public.visits;
drop policy if exists "add visits" on public.visits;
create policy "read visits" on public.visits for select to anon using (true);
create policy "add visits" on public.visits for insert to anon with check (true);
revoke all on public.visits from anon;
grant select (id, name, country, city, message, created_at) on public.visits to anon;
grant insert (name, country, city, message, owner_token) on public.visits to anon;
create or replace function public.remove_visit(p uuid, token uuid)
returns void language sql security definer set search_path = public as $$
  delete from visits where id = p and owner_token = token;
$$;
grant execute on function public.remove_visit(uuid, uuid) to anon;

-- Moderation: whoever holds the admin key can remove anything.
-- Only a scrambled (bcrypt) copy of the key is stored. Nobody can read this table.
create table if not exists public.cove_admin (id int primary key default 1 check (id = 1), key_hash text not null);
alter table public.cove_admin enable row level security;
revoke all on public.cove_admin from anon, authenticated;
insert into public.cove_admin (id, key_hash) values (1, extensions.crypt('__ADMIN_KEY__', extensions.gen_salt('bf')))
  on conflict (id) do update set key_hash = excluded.key_hash;

create or replace function public.admin_check(k text)
returns boolean language sql security definer set search_path = public, extensions as $$
  select exists (select 1 from cove_admin where key_hash = crypt(k, key_hash));
$$;

create or replace function public.admin_remove(kind text, p uuid, k text)
returns boolean language plpgsql security definer set search_path = public, extensions as $$
declare ph text;
begin
  if not admin_check(k) then return false; end if;
  if kind = 'posts' then delete from posts where id = p;
  elsif kind = 'songs' then delete from songs where id = p;
  elsif kind = 'visits' then delete from visits where id = p;
  elsif kind = 'scores' then delete from scores where id = p;
  elsif kind = 'memories' then
    delete from memories where id = p returning path into ph;
    if ph is not null then
      begin delete from storage.objects where bucket_id = 'memories' and name = ph;
      exception when others then null; end;  -- the photo stays unlisted if storage refuses
    end if;
  else return false;
  end if;
  return true;
end $$;
grant execute on function public.admin_check(text) to anon;
grant execute on function public.admin_remove(text, uuid, text) to anon;
