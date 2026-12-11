-- Emoji reactions on messages, like Discord and Google Chat. One row per person per emoji per message.
create table chat_reactions (
  message_id uuid not null references chat_messages (id) on delete cascade,
  user_id uuid not null references profiles (id) on delete cascade,
  emoji text not null,
  -- Copied from the message by a trigger, for security checks and realtime filters.
  channel_id uuid references chat_channels (id) on delete cascade,
  team_id uuid references teams (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);
create index chat_reactions_channel_idx on chat_reactions (channel_id);

-- A reaction is one emoji: short, no ASCII at all (so no letters, digits, spaces or HTML characters) and no letters
-- from other alphabets either.
-- A function (not a check constraint) so the rule can be widened later without breaking the expand-only rule.
create or replace function chat_valid_reaction(p_emoji text) returns boolean
language sql immutable as $$
  select char_length(coalesce(p_emoji, '')) between 1 and 12
    and p_emoji !~ '[\x00-\x7F]'
    and p_emoji !~ '[[:alpha:]]'
$$;

-- Can the signed-in person react to this message? Same as posting (permission, mutes, archived), except that
-- "moderators only" channels still take reactions from everyone.
create or replace function chat_can_react(p_message uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from chat_messages m join chat_channels c on c.id = m.channel_id
    where m.id = p_message and m.deleted_at is null and not c.archived
      and teamhub_in_team(c.team_id)
      and teamhub_can('chat.post', c.team_id)
      and not chat_is_muted(auth.uid(), c.team_id)
  )
$$;

create or replace function chat_reactions_fill() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select m.channel_id, m.team_id into new.channel_id, new.team_id from chat_messages m where m.id = new.message_id;
  new.created_at := now();
  if not chat_valid_reaction(new.emoji) then raise exception 'Pick an emoji to react with'; end if;
  if (select count(distinct emoji) from chat_reactions where message_id = new.message_id and emoji <> new.emoji) >= 20 then
    raise exception 'This message already has 20 different reactions';
  end if;
  return new;
end $$;
create trigger chat_reactions_fill before insert on chat_reactions for each row execute function chat_reactions_fill();

select teamhub_realtime_add('chat_reactions');
