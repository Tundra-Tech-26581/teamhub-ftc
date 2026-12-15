-- Read receipts and status (Tundra Tech customization, see CUSTOMIZATIONS.md).

-- How far each person has read each channel: the newest message they've had on screen. Everyone who can see the
-- channel can see it ("Seen by"). Written only through chat_set_read, which only moves forward.
create table chat_reads (
  user_id uuid not null references profiles (id) on delete cascade,
  channel_id uuid not null references chat_channels (id) on delete cascade,
  team_id uuid references teams (id) on delete cascade,
  read_at timestamptz not null,
  primary key (user_id, channel_id)
);
create index chat_reads_channel on chat_reads (channel_id);
select teamhub_realtime_add('chat_reads');

create or replace function chat_set_read(p_channel uuid, p_at timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare
  t uuid;
begin
  if auth.uid() is null or p_at is null then return; end if;
  select c.team_id into t from chat_channels c where c.id = p_channel and teamhub_in_team(c.team_id);
  if not found then return; end if;
  insert into chat_reads (user_id, channel_id, team_id, read_at)
  values (auth.uid(), p_channel, t, least(p_at, now()))
  on conflict (user_id, channel_id) do update set read_at = greatest(chat_reads.read_at, excluded.read_at);
end $$;

-- Each person's status and which tab they have open. Online, Do not disturb or Invisible is chosen by the person;
-- "offline" is simply not having TeamHub open (no heartbeat for a while). Only the tab is shared (like "chat" or
-- "driver-practice"), never what's open inside it, and only while it's on screen. Invisible people are hidden
-- from everyone else. Written only through chat_set_presence and chat_set_status.
create table chat_presence (
  user_id uuid primary key references profiles (id) on delete cascade,
  status text not null default 'online' check (status in ('online', 'dnd', 'invisible')),
  tab text check (tab ~ '^[a-z][a-z0-9-]{0,40}$'),
  seen_at timestamptz
);

-- Heartbeat from the open app (every 30 seconds while TeamHub is on screen; null tab when it's hidden).
create or replace function chat_set_presence(p_tab text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not teamhub_is_active() then return; end if;
  insert into chat_presence (user_id, tab, seen_at) values (auth.uid(), p_tab, case when p_tab is null then null else now() end)
  on conflict (user_id) do update set tab = excluded.tab, seen_at = excluded.seen_at;
end $$;

create or replace function chat_set_status(p_status text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not teamhub_is_active() then return; end if;
  insert into chat_presence (user_id, status) values (auth.uid(), p_status)
  on conflict (user_id) do update set status = excluded.status;
end $$;
