-- What each person wants for each kind of notification: on the phone and in the bell (the default), in the bell
-- only, or not at all. One row per person per type they changed.
create table push_prefs (
  user_id uuid not null references profiles (id) on delete cascade,
  type text not null check (type ~ '^[a-z][a-z0-9-]*\.[a-z_]+$' and char_length(type) <= 60),
  level text not null check (level in ('push', 'bell', 'off')),
  primary key (user_id, type)
);

-- "Off" means the notification isn't created at all for that person (it never reaches the bell or the phone).
-- Security definer: notifications are usually created by someone else's action, who can't read these preferences.
create or replace function push_filter_notification() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from push_prefs where user_id = new.user_id and type = new.type and level = 'off') then
    return null;
  end if;
  return new;
end $$;
create trigger push_filter_notification before insert on notifications
  for each row execute function push_filter_notification();

-- Replaces the version from 001: "bell only" notifications aren't sent to phones.
create or replace function push_on_notifications() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  ids bigint[];
  url text;
  secret text;
begin
  select array_agg(n.id) into ids from push_new n
  where exists (select 1 from push_subscriptions s where s.user_id = n.user_id)
    and not exists (select 1 from push_prefs p where p.user_id = n.user_id and p.type = n.type and p.level <> 'push');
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
