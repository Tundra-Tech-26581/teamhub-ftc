-- @mentions and typing indicators.
--
-- Mentions are stored in the message text as <@person-id> (like Discord), so they keep working when someone changes
-- their name. @everyone tells everyone who can see the channel; only moderators can use it.

-- Ids mentioned in a message (at most what the check below allows).
create or replace function chat_mentioned_ids(p_body text) returns uuid[]
language sql immutable as $$
  select coalesce(array_agg(distinct m[1]::uuid), '{}')
  from regexp_matches(coalesce(p_body, ''), '<@([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})>', 'g') as m
$$;

create or replace function chat_mentions_everyone(p_body text) returns boolean
language sql immutable as $$
  select coalesce(p_body, '') ~ '(^|[^[:alnum:]_])@everyone([^[:alnum:]_]|$)'
$$;

-- Active people who can read a channel scoped to p_team (null = the whole program).
create or replace function chat_readers(p_team uuid) returns setof uuid
language sql stable security definer set search_path = public as $$
  select p.id from profiles p
  where p.status = 'active' and (
    p.is_admin
    or exists (select 1 from memberships m where m.user_id = p.id and m.status = 'active' and (p_team is null or m.team_id = p_team))
  )
$$;

-- Limits, checked for messages sent from the website (definer functions such as deleting run with no user).
create or replace function chat_messages_mention_check() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or new.deleted_at is not null then return new; end if;
  if tg_op = 'UPDATE' and new.body is not distinct from old.body then return new; end if;
  if cardinality(chat_mentioned_ids(new.body)) > 20 then raise exception 'Mention at most 20 people in one message'; end if;
  if chat_mentions_everyone(new.body) and not teamhub_can('chat.moderate', new.team_id)
     and not (tg_op = 'UPDATE' and chat_mentions_everyone(old.body)) then
    raise exception 'Only moderators can use @everyone';
  end if;
  return new;
end $$;
create trigger chat_messages_mention_check before insert or update on chat_messages
  for each row execute function chat_messages_mention_check();

-- Notify the people mentioned (only those who can read the channel). An edit only notifies people it newly adds.
create or replace function chat_messages_mention_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  ids uuid[];
  everyone boolean;
begin
  if new.deleted_at is not null or new.author is null then return null; end if;
  ids := chat_mentioned_ids(new.body);
  everyone := chat_mentions_everyone(new.body);
  if tg_op = 'UPDATE' then
    if new.body is not distinct from old.body then return null; end if;
    ids := array(select unnest(ids) except select unnest(chat_mentioned_ids(old.body)));
    everyone := everyone and not chat_mentions_everyone(old.body);
  end if;
  if everyone then
    perform teamhub_notify(array(select chat_readers(new.team_id)), 'chat.mention', 'chat:message:' || new.id);
  elsif cardinality(ids) > 0 then
    perform teamhub_notify(array(select r from chat_readers(new.team_id) r where r = any (ids)), 'chat.mention', 'chat:message:' || new.id);
  end if;
  return null;
end $$;
create trigger chat_messages_mention_notify after insert or update on chat_messages
  for each row execute function chat_messages_mention_notify();

-- Typing indicators: one row per person per channel, touched every few seconds while they type and removed when they
-- send. Kept in the database (not Realtime broadcast) so it carries no text and follows the same rules as posting.
create table chat_typing (
  channel_id uuid not null references chat_channels (id) on delete cascade,
  user_id uuid not null references profiles (id) on delete cascade,
  team_id uuid references teams (id) on delete cascade,
  at timestamptz not null default now(),
  primary key (channel_id, user_id)
);

create or replace function chat_typing_fill() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.team_id := (select team_id from chat_channels where id = new.channel_id);
  new.at := now();
  return new;
end $$;
create trigger chat_typing_fill before insert or update on chat_typing for each row execute function chat_typing_fill();

select teamhub_realtime_add('chat_typing');
