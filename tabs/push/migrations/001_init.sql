-- Phone Notifications (Tundra Tech customization, see CUSTOMIZATIONS.md). Migrations are expand-only.
--
-- When someone turns notifications on for a device, the browser gives a push address (endpoint) and keys. When a
-- TeamHub notification is created for them (the bell), the database asks the `push` server function to send it.

create table push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles (id) on delete cascade,
  endpoint text not null unique check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  p256dh text not null check (char_length(p256dh) between 20 and 200),
  auth text not null check (char_length(auth) between 8 and 100),
  device text not null default '' check (char_length(device) <= 120),
  created_at timestamptz not null default now(),
  last_sent_at timestamptz,
  failures int not null default 0
);
create index push_subscriptions_user_idx on push_subscriptions (user_id);

-- The site's push keys (VAPID). Created and read only by the push function; locked away from the website.
create table push_vapid (
  id int primary key default 1 check (id = 1),
  public_key text not null,
  private_key text not null,
  created_at timestamptz not null default now()
);

-- The public half, which browsers need to subscribe. Null until the push function has run once.
create or replace function push_public_key() returns text
language sql stable security definer set search_path = public as $$
  select public_key from push_vapid where id = 1
$$;

-- This device now gets the signed-in person's notifications. A device belongs to one person at a time: signing in
-- as someone else on a shared laptop moves it to them.
create or replace function push_register(p_endpoint text, p_p256dh text, p_auth text, p_device text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  delete from push_subscriptions where endpoint = p_endpoint;
  insert into push_subscriptions (user_id, endpoint, p256dh, auth, device)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(coalesce(p_device, ''), 120));
  if (select count(*) from push_subscriptions where user_id = auth.uid()) > 10 then
    delete from push_subscriptions where id in (
      select id from push_subscriptions where user_id = auth.uid() order by created_at limit 1
    );
  end if;
end $$;

create or replace function push_unregister(p_endpoint text) returns void
language sql security definer set search_path = public as $$
  delete from push_subscriptions where endpoint = p_endpoint and user_id = auth.uid()
$$;

-- "Send me a test": a notification to yourself (TeamHub never notifies people about their own actions otherwise).
create or replace function push_test() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if exists (select 1 from notifications where user_id = auth.uid() and type = 'push.test' and created_at > now() - interval '30 seconds') then
    raise exception 'Wait a few seconds before sending another test';
  end if;
  insert into notifications (user_id, type, ref, actor) values (auth.uid(), 'push.test', 'core:person:' || auth.uid(), null);
end $$;

-- Counts for the Phone Notifications page (people with push.manage).
create or replace function push_stats() returns table (devices bigint, people bigint, failing bigint)
language sql stable security definer set search_path = public as $$
  select count(*), count(distinct user_id), count(*) filter (where failures > 0)
  from push_subscriptions where teamhub_can('push.manage', null)
$$;

-- After notifications are created (one statement can create many, e.g. @everyone), ask the push function to send
-- the ones for people with a device signed up. Uses the same address and secret as the daily cleanup function.
-- Never lets a push problem stop the notification itself.
create or replace function push_on_notifications() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  ids bigint[];
  url text;
  secret text;
begin
  select array_agg(n.id) into ids from push_new n where exists (select 1 from push_subscriptions s where s.user_id = n.user_id);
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
create trigger push_on_notifications after insert on notifications
  referencing new table as push_new for each statement execute function push_on_notifications();
