-- Caleb's Cove upgrade 4: spam protection. Safe to run more than once.
-- Each device can add at most a few things per minute, and posts with bad words are refused.

create or replace function public.cove_clean(t text)
returns boolean language sql immutable as $$
  select coalesce(t, '') !~* '(^|[^a-z])(f+u+c+k+\w*|sh[i1]+t+(s|ty|ter|head|hole|e)?|b[i1]+t+c+h+\w*|c+u+n+t+\w*|p+u+s+s+y+|a+s+s+h+o+l+e+\w*|wh[o0]+r+e+s?|sl+u+t+s?|n+[i1]+g+g+\w*|f+a+g+\w*|r+e+t+a+r+d+\w*|b+a+s+t+a+r+d+\w*|m+o+t+h+e+r+f+\w*|k+[i1]+l+l+ y+o+u+r+s+e+l+f+)([^a-z]|$)';
$$;

create or replace function public.cove_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare recent int; lim int := 6; txt text;
begin
  txt := concat_ws(' ', to_jsonb(new)->>'name', to_jsonb(new)->>'text', to_jsonb(new)->>'caption', to_jsonb(new)->>'title',
                   to_jsonb(new)->>'artist', to_jsonb(new)->>'message', to_jsonb(new)->>'wish', to_jsonb(new)->>'city');
  if not cove_clean(txt) then raise exception 'cove: please keep it kind' using errcode = 'P0001'; end if;
  if to_jsonb(new) ? 'owner_token' then
    if tg_table_name = 'memories' then lim := 4; end if;
    execute format('select count(*) from %I where owner_token = $1 and created_at > now() - interval ''1 minute''', tg_table_name)
      into recent using new.owner_token;
    if recent >= lim then raise exception 'cove: slow down' using errcode = 'P0001'; end if;
  end if;
  return new;
end $$;

do $$ declare t text; begin
  foreach t in array array['posts','songs','memories','visits','wishes','lanterns','scores'] loop
    execute format('drop trigger if exists cove_guard on public.%I', t);
    execute format('create trigger cove_guard before insert on public.%I for each row execute function public.cove_guard()', t);
  end loop;
end $$;

-- Scores have no device token, so cap them per name instead.
create or replace function public.cove_score_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from scores where lower(name) = lower(new.name) and created_at > now() - interval '1 minute') >= 6 then
    raise exception 'cove: slow down' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists cove_score_guard on public.scores;
create trigger cove_score_guard before insert on public.scores for each row execute function public.cove_score_guard();

-- Tidy up: remove the tiny connection-test picture from setup day.
do $$ begin
  delete from storage.objects where bucket_id = 'memories' and name like 'm/connection-test-%';
exception when others then null; end $$;
