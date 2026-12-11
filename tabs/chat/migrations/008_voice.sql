-- Voice channels, using LiveKit (see the chat README). A voice channel is a channel row with kind 'voice': same team
-- scope, archiving and managers as text channels, but no messages. Who is in each call and a record of who joined and
-- left are written by the "voice" server function from LiveKit's own reports (webhooks), never by the website.
alter table chat_channels add column if not exists kind text not null default 'text' check (kind in ('text', 'voice'));

-- Replaces the version from 001: a channel's kind can't change either.
create or replace function chat_channels_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('authenticated', 'anon') and new.team_id is distinct from old.team_id then
    raise exception 'A channel can''t move to another team. Archive it and create a new one.';
  end if;
  if current_user in ('authenticated', 'anon') and new.kind is distinct from old.kind then
    raise exception 'A channel can''t switch between text and voice. Create a new one instead.';
  end if;
  return new;
end $$;

-- Replaces the version from 001: nobody posts messages in a voice channel.
create or replace function chat_can_post(p_channel uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from chat_channels c
    where c.id = p_channel and not c.archived and c.kind = 'text'
      and teamhub_in_team(c.team_id)
      and teamhub_can('chat.post', c.team_id)
      and (c.post_mode = 'everyone' or teamhub_can('chat.moderate', c.team_id))
      and not chat_is_muted(auth.uid(), c.team_id)
  )
$$;

-- Who is in each call right now (shown beside the channel list).
create table chat_voice_presence (
  channel_id uuid not null references chat_channels (id) on delete cascade,
  user_id uuid not null references profiles (id) on delete cascade,
  team_id uuid references teams (id) on delete cascade,
  joined_at timestamptz not null default now(),
  camera boolean not null default false,
  screen boolean not null default false,
  primary key (channel_id, user_id)
);
select teamhub_realtime_add('chat_voice_presence');

-- Record of calls: who joined and left, and calls the server ended (youth protection). Kept like the message history.
create table chat_voice_log (
  id bigint generated always as identity primary key,
  channel_id uuid not null references chat_channels (id) on delete cascade,
  team_id uuid references teams (id) on delete cascade,
  user_id uuid references profiles (id) on delete set null,
  action text not null check (action in ('joined', 'left', 'removed', 'ended')),
  detail text not null default '' check (char_length(detail) <= 300),
  at timestamptz not null default now()
);
create index chat_voice_log_channel_idx on chat_voice_log (channel_id, at desc);
select teamhub_realtime_add('chat_voice_log');

-- Adults, for the voice calls rule: anyone who is an active mentor on a team.
create or replace function chat_is_adult(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from memberships m where m.user_id = p_user and m.status = 'active' and m.type = 'mentor')
$$;

-- What the voice server function needs to let the signed-in person into a call (it calls this with their sign-in).
-- Raises a readable error when they can't join. The rule (chat_voice_rule) comes from the tab's settings.
create or replace function chat_voice_ticket(p_channel uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  c chat_channels;
  me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in first'; end if;
  select * into c from chat_channels where id = p_channel;
  if not found or c.kind <> 'voice' or not teamhub_in_team(c.team_id) then
    raise exception 'That voice channel doesn''t exist or isn''t for your team';
  end if;
  if c.archived then raise exception 'This voice channel is archived'; end if;
  if not teamhub_can('chat.post', c.team_id) then raise exception 'You can''t join voice channels'; end if;
  if chat_is_muted(me, c.team_id) then raise exception 'You''re muted, so you can''t join calls right now'; end if;
  return jsonb_build_object(
    'room', 'teamhub-voice-' || c.id,
    'channel', c.id,
    'team', c.team_id,
    'user', me,
    'name', (select display_name from profiles where id = me),
    'adult', chat_is_adult(me),
    'rule', chat_voice_rule()
  );
end $$;
