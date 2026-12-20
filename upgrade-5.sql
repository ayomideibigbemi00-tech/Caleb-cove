-- Caleb's Cove upgrade 5: let the host reset the visitor count. Safe to run more than once.
create or replace function public.admin_reset_visitors(k text)
returns boolean language plpgsql security definer set search_path = public, extensions as $$
begin
  if not admin_check(k) then return false; end if;
  delete from pings where true;
  return true;
end $$;
grant execute on function public.admin_reset_visitors(text) to anon;

-- Start the count fresh for launch (only the visitor tally; posts, photos and wishes are untouched).
delete from public.pings where true;
