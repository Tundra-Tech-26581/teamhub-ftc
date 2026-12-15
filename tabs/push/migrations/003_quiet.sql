-- Pause phone notifications (Tundra Tech customization, see CUSTOMIZATIONS.md): while paused, notifications still
-- reach the bell but aren't sent to phones. "until" null means until it's turned back on. "source" says who paused
-- it: 'self' from the Notifications panel, or another tab's feature (like chat's Do not disturb status), so each only
-- undoes its own pause.
create table push_quiet (
  user_id uuid not null references profiles (id) on delete cascade,
  source text not null default 'self' check (source ~ '^[a-z][a-z0-9-]{0,30}$'),
  until timestamptz,
  primary key (user_id, source)
);

create or replace function push_is_quiet(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from push_quiet q where q.user_id = p_user and (q.until is null or q.until > now()))
$$;

-- Replaces the version from 002: paused people's notifications aren't sent to phones either.
create or replace function push_on_notifications() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  ids bigint[];
  url text;
  secret text;
begin
  select array_agg(n.id) into ids from push_new n
  where exists (select 1 from push_subscriptions s where s.user_id = n.user_id)
    and not exists (select 1 from push_prefs p where p.user_id = n.user_id and p.type = n.type and p.level <> 'push')
    and not push_is_quiet(n.user_id);
  if ids is null then return null; end if;
  select value into url from teamhub_private.config where key = 'functions_url';
  select value into secret from teamhub_private.config where key = 'cleanup_secret';
  if url is null or secret is null
     or not exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'net' and p.proname = 'http_post') then
    return null;
  end if;
  execute 'select net.http_post(url := $1, headers := $2, body := $3)'
    using url || '/push',
          jsonb_build_object('Content-Type', 'application/json', 'x-teamhub-secret', secret),
          jsonb_build_object('ids', to_jsonb(ids));
  return null;
exception when others then
  raise warning 'push: could not ask the push function to send: %', sqlerrm;
  return null;
end $$;
