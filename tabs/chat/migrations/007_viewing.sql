-- Which channel each person has open on screen right now. The app refreshes this every 20 seconds while the channel
-- is visible and clears it when they leave, switch apps or lock the phone. It is only used to skip notifying people
-- about messages they are already watching arrive; nobody can read it from the website.
create table chat_viewing (
  user_id uuid primary key references profiles (id) on delete cascade,
  channel_id uuid not null references chat_channels (id) on delete cascade,
  at timestamptz not null default now()
);

-- Set (or clear, with null) the channel the signed-in person is looking at.
create or replace function chat_set_viewing(p_channel uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  if p_channel is null
    or not exists (select 1 from chat_channels c where c.id = p_channel and teamhub_in_team(c.team_id)) then
    delete from chat_viewing where user_id = auth.uid();
    return;
  end if;
  insert into chat_viewing (user_id, channel_id, at) values (auth.uid(), p_channel, now())
  on conflict (user_id) do update set channel_id = excluded.channel_id, at = excluded.at;
end $$;

-- Mark the signed-in person's chat notifications for a channel as read (they have it open).
create or replace function chat_mark_read(p_channel uuid) returns void
language sql security invoker set search_path = public as $$
  update notifications n set read_at = now()
  where n.user_id = auth.uid() and n.read_at is null and n.type in ('chat.mention', 'chat.message')
    and n.ref in (select 'chat:message:' || m.id from chat_messages m where m.channel_id = p_channel)
$$;

-- Don't notify someone about a message in the channel they are looking at (no bell entry, no phone notification).
-- Reports and other notification types are never skipped.
create or replace function chat_skip_if_viewing() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (
    select 1 from chat_viewing v join chat_messages m on m.channel_id = v.channel_id
    where v.user_id = new.user_id and v.at > now() - interval '45 seconds'
      and m.id::text = substr(new.ref, 14)
  ) then
    return null;
  end if;
  return new;
end $$;

create trigger chat_skip_if_viewing before insert on notifications
  for each row when (new.type in ('chat.mention', 'chat.message')) execute function chat_skip_if_viewing();
