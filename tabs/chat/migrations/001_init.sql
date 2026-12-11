-- Chat: shared team channels only. There are no direct messages and no private channels (youth protection):
-- everyone in a channel's team, mentors included, can read it. Migrations are expand-only.

create table chat_channels (
  id uuid primary key default gen_random_uuid(),
  team_id uuid references teams (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  description text not null default '' check (char_length(description) <= 300),
  -- 'everyone': anyone who can send messages; 'moderators': only people who can moderate (announcement-style)
  post_mode text not null default 'everyone' check (post_mode in ('everyone', 'moderators')),
  archived boolean not null default false,
  sort int not null default 0,
  created_by uuid references profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create table chat_messages (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references chat_channels (id) on delete cascade,
  -- Copied from the channel by a trigger, so security checks and realtime filters don't need a join.
  team_id uuid references teams (id) on delete cascade,
  author uuid references profiles (id) on delete set null,
  body text not null check (char_length(body) <= 4000),
  reply_to uuid references chat_messages (id) on delete set null,
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  deleted_at timestamptz,
  deleted_by uuid references profiles (id) on delete set null
);
create index chat_messages_channel_idx on chat_messages (channel_id, created_at desc);

-- The youth-protection record: the text of every message before it was edited or deleted.
-- Only people with chat.review (mentors by default) can read it. Nobody can change or delete it from the website.
create table chat_history (
  id bigint generated always as identity primary key,
  message_id uuid not null references chat_messages (id) on delete cascade,
  team_id uuid references teams (id) on delete cascade,
  action text not null check (action in ('edited', 'deleted')),
  body text not null,
  done_by uuid references profiles (id) on delete set null,
  done_at timestamptz not null default now()
);
create index chat_history_message_idx on chat_history (message_id);

create table chat_reports (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references chat_messages (id) on delete cascade,
  team_id uuid references teams (id) on delete cascade,
  reported_by uuid references profiles (id) on delete set null,
  reason text not null default '' check (char_length(reason) <= 500),
  created_at timestamptz not null default now(),
  resolved_by uuid references profiles (id) on delete set null,
  resolved_at timestamptz
);
create index chat_reports_open_idx on chat_reports (resolved_at, created_at desc);

-- A mute stops someone sending messages until a time. team_id null = every team.
create table chat_mutes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles (id) on delete cascade,
  team_id uuid references teams (id) on delete cascade,
  until timestamptz not null,
  reason text not null default '' check (char_length(reason) <= 300),
  created_by uuid references profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index chat_mutes_user_idx on chat_mutes (user_id, until);

-- ── Rules enforced by the database ──────────────────────────────────────────

create or replace function chat_is_muted(p_user uuid, p_team uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from chat_mutes
    where user_id = p_user and until > now() and (team_id is null or p_team is null or team_id = p_team)
  )
$$;

-- Can the signed-in person send a message in this channel right now?
create or replace function chat_can_post(p_channel uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from chat_channels c
    where c.id = p_channel and not c.archived
      and teamhub_in_team(c.team_id)
      and teamhub_can('chat.post', c.team_id)
      and (c.post_mode = 'everyone' or teamhub_can('chat.moderate', c.team_id))
      and not chat_is_muted(auth.uid(), c.team_id)
  )
$$;

-- A channel can't move to another team after it's created: its messages were written for the people who could see
-- it then. Archive it and make a new one instead.
create or replace function chat_channels_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon') and new.team_id is distinct from old.team_id then
    raise exception 'A channel can''t move to another team. Archive it and create a new one.';
  end if;
  return new;
end $$;
create trigger chat_channels_guard before update on chat_channels for each row execute function chat_channels_guard();

-- New messages take the channel's team. Edits from the website may only change the text, and deleted messages
-- can't be edited. Changes made by the database itself (the functions below, an account being deleted) skip this.
create or replace function chat_messages_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.team_id := (select team_id from chat_channels where id = new.channel_id);
    if current_user in ('authenticated', 'anon') then
      new.pinned := false;
      new.edited_at := null;
      new.deleted_at := null;
      new.deleted_by := null;
      new.created_at := now();
    end if;
    if char_length(btrim(new.body)) = 0 then raise exception 'Type a message first'; end if;
    return new;
  end if;
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if old.deleted_at is not null then raise exception 'This message was deleted'; end if;
  if char_length(btrim(new.body)) = 0 then raise exception 'Type a message first'; end if;
  new.channel_id := old.channel_id;
  new.team_id := old.team_id;
  new.reply_to := old.reply_to;
  new.pinned := old.pinned;
  new.created_at := old.created_at;
  new.deleted_at := old.deleted_at;
  new.deleted_by := old.deleted_by;
  new.edited_at := case when new.body is distinct from old.body then now() else old.edited_at end;
  return new;
end $$;
create trigger chat_messages_guard before insert or update on chat_messages for each row execute function chat_messages_guard();

-- Every edit keeps the old text in chat_history (deletes are logged by chat_delete_message).
create or replace function chat_messages_log_edit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.deleted_at is null and new.body is distinct from old.body then
    insert into chat_history (message_id, team_id, action, body, done_by) values (old.id, old.team_id, 'edited', old.body, auth.uid());
  end if;
  return null;
end $$;
create trigger chat_messages_log_edit after update on chat_messages for each row execute function chat_messages_log_edit();

-- Delete a message: the author can delete their own; moderators can delete anyone's. The text is kept in
-- chat_history for mentors, and the message shows as "deleted" to everyone else.
create or replace function chat_delete_message(p_message uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  m chat_messages;
begin
  select * into m from chat_messages where id = p_message;
  if not found or m.deleted_at is not null then return; end if;
  if not teamhub_in_team(m.team_id) then raise exception 'Not allowed'; end if;
  if not (
    (m.author = auth.uid() and teamhub_can('chat.post', m.team_id))
    or teamhub_can('chat.moderate', m.team_id)
  ) then
    raise exception 'Only the author or a moderator can delete this message';
  end if;
  insert into chat_history (message_id, team_id, action, body, done_by) values (m.id, m.team_id, 'deleted', m.body, auth.uid());
  update chat_messages set body = '', pinned = false, deleted_at = now(), deleted_by = auth.uid() where id = m.id;
  -- Reports about a deleted message are dealt with.
  update chat_reports set resolved_by = auth.uid(), resolved_at = now() where message_id = m.id and resolved_at is null;
end $$;

create or replace function chat_set_pinned(p_message uuid, p_pinned boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  m chat_messages;
begin
  select * into m from chat_messages where id = p_message;
  if not found or m.deleted_at is not null then raise exception 'Message not found'; end if;
  if not teamhub_can('chat.moderate', m.team_id) then raise exception 'Only moderators can pin messages'; end if;
  update chat_messages set pinned = p_pinned where id = m.id;
end $$;

-- Anyone who can read a message can report it. Moderators for that team get a notification.
create or replace function chat_report_message(p_message uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  m chat_messages;
begin
  select * into m from chat_messages where id = p_message;
  if not found or m.deleted_at is not null or not teamhub_in_team(m.team_id) then raise exception 'Message not found'; end if;
  if char_length(coalesce(p_reason, '')) > 500 then raise exception 'Keep the reason under 500 characters'; end if;
  if exists (select 1 from chat_reports where message_id = m.id and reported_by = auth.uid() and resolved_at is null) then return; end if;
  insert into chat_reports (message_id, team_id, reported_by, reason) values (m.id, m.team_id, auth.uid(), coalesce(p_reason, ''));
  perform teamhub_notify(array(select teamhub_users_with('chat.moderate', m.team_id)), 'chat.report', 'chat:message:' || m.id);
end $$;

create or replace function chat_resolve_report(p_report uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  r chat_reports;
begin
  select * into r from chat_reports where id = p_report;
  if not found then return; end if;
  if not teamhub_can('chat.moderate', r.team_id) then raise exception 'Only moderators can close reports'; end if;
  update chat_reports set resolved_by = auth.uid(), resolved_at = now() where id = r.id and resolved_at is null;
end $$;

-- Mute someone. Moderators can only mute people they outrank (captains can't mute mentors), never themselves.
create or replace function chat_mute(p_user uuid, p_team uuid, p_minutes int, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_minutes is null or p_minutes < 1 or p_minutes > 60 * 24 * 30 then raise exception 'Choose a time between 1 minute and 30 days'; end if;
  if not teamhub_can('chat.moderate', p_team) then raise exception 'Only moderators can mute people'; end if;
  if not people_outranks(p_user, p_team) then raise exception 'You can only mute people below you'; end if;
  insert into chat_mutes (user_id, team_id, until, reason, created_by)
  values (p_user, p_team, now() + make_interval(mins => p_minutes), left(coalesce(p_reason, ''), 300), auth.uid());
end $$;

create or replace function chat_unmute(p_user uuid, p_team uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not teamhub_can('chat.moderate', p_team) then raise exception 'Only moderators can unmute people'; end if;
  update chat_mutes set until = now()
  where user_id = p_user and until > now() and (p_team is null or team_id is null or team_id = p_team);
end $$;

select teamhub_realtime_add('chat_messages');

-- Start with one channel for the whole program so the tab isn't empty.
insert into chat_channels (name, description, sort) values ('general', 'Everyday team discussion', 0);
