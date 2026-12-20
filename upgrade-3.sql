-- Caleb's Cove upgrade 3: playlist voting and floating lanterns. Safe to run more than once.

-- Votes on the shared playlist
alter table public.songs add column if not exists votes int not null default 0;
grant select (votes) on public.songs to anon;
create or replace function public.vote_song(p uuid, delta int)
returns void language sql security definer set search_path = public as $$
  update songs set votes = greatest(0, votes + case when delta > 0 then 1 else -1 end) where id = p;
$$;
grant execute on function public.vote_song(uuid, int) to anon;

-- Lanterns released into the sky above the fire
create table if not exists public.lanterns (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 40),
  wish text check (char_length(wish) <= 80),
  color text not null default 'amber' check (color in ('amber', 'rose', 'mint', 'sky')),
  owner_token uuid not null,
  created_at timestamptz not null default now()
);
alter table public.lanterns enable row level security;
drop policy if exists "read lanterns" on public.lanterns;
drop policy if exists "add lanterns" on public.lanterns;
create policy "read lanterns" on public.lanterns for select to anon using (true);
create policy "add lanterns" on public.lanterns for insert to anon with check (true);
revoke all on public.lanterns from anon;
grant select (id, name, wish, color, created_at) on public.lanterns to anon;
grant insert (name, wish, color, owner_token) on public.lanterns to anon;
create or replace function public.remove_lantern(p uuid, token uuid)
returns void language sql security definer set search_path = public as $$
  delete from lanterns where id = p and owner_token = token;
$$;
grant execute on function public.remove_lantern(uuid, uuid) to anon;
do $$ begin
  alter publication supabase_realtime add table public.lanterns;
exception when others then null; end $$;

-- admin_remove learns about lanterns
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
  elsif kind = 'lanterns' then delete from lanterns where id = p;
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
