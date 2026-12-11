-- Who gets notified about a channel: everything, only mentions (the default), or nothing. Each person can choose per
-- channel; channel managers choose the default (for example "All messages" for #announcements).
alter table chat_channels add column if not exists notify_default text not null default 'mentions'
  check (notify_default in ('all', 'mentions', 'none'));

create table chat_notify (
  channel_id uuid not null references chat_channels (id) on delete cascade,
  user_id uuid not null references profiles (id) on delete cascade,
  level text not null check (level in ('all', 'mentions', 'none')),
  primary key (channel_id, user_id)
);

-- A person's level for a channel: their own choice, or the channel's default.
create or replace function chat_notify_level(p_user uuid, p_channel uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select level from chat_notify where user_id = p_user and channel_id = p_channel),
    (select notify_default from chat_channels where id = p_channel),
    'mentions')
$$;

-- Replaces the version from 005: mentions skip people who chose "Nothing" for the channel, and new messages notify
-- people who chose "All messages" (once: someone mentioned in the message only gets the mention).
create or replace function chat_messages_mention_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  ids uuid[];
  everyone boolean;
  mentioned uuid[];
begin
  if new.deleted_at is not null or new.author is null then return null; end if;
  ids := chat_mentioned_ids(new.body);
  everyone := chat_mentions_everyone(new.body);
  if tg_op = 'UPDATE' then
    if new.body is not distinct from old.body then return null; end if;
    ids := array(select unnest(ids) except select unnest(chat_mentioned_ids(old.body)));
    everyone := everyone and not chat_mentions_everyone(old.body);
  end if;
  mentioned := array(
    select r from chat_readers(new.team_id) r
    where (everyone or r = any (ids)) and chat_notify_level(r, new.channel_id) <> 'none'
  );
  if cardinality(mentioned) > 0 then
    perform teamhub_notify(mentioned, 'chat.mention', 'chat:message:' || new.id);
  end if;
  if tg_op = 'INSERT' then
    perform teamhub_notify(
      array(
        select r from chat_readers(new.team_id) r
        where not (r = any (mentioned)) and chat_notify_level(r, new.channel_id) = 'all'
      ),
      'chat.message', 'chat:message:' || new.id);
  end if;
  return null;
end $$;
