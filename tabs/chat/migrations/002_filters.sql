-- Word and phrase filters, managed by moderators. 'block' stops the message being sent; 'flag' sends it and opens a
-- report for the moderators. team_id null = every channel.
create table chat_filters (
  id uuid primary key default gen_random_uuid(),
  team_id uuid references teams (id) on delete cascade,
  pattern text not null check (char_length(btrim(pattern)) between 2 and 60),
  action text not null default 'block' check (action in ('block', 'flag')),
  created_by uuid references profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

-- Lowercase, squash spaces and undo common letter swaps (h3ll0, $pam) so simple tricks don't slip past a filter.
create or replace function chat_normalize(p_text text) returns text
language sql immutable as $$
  select translate(regexp_replace(lower(coalesce(p_text, '')), '\s+', ' ', 'g'), '013457@$', 'oieastas')
$$;

-- The first filter a message matches (whole words or phrases only, so "class" doesn't match "ass"). Block beats flag.
create or replace function chat_filter_match(p_body text, p_team uuid) returns chat_filters
language sql stable security definer set search_path = public as $$
  select f.* from chat_filters f
  where (f.team_id is null or p_team is null or f.team_id = p_team)
    and chat_normalize(p_body) ~ ('\m' || regexp_replace(chat_normalize(btrim(f.pattern)), '([.^$*+?()\[\]{}|\\-])', '\\\1', 'g') || '\M')
  order by (f.action = 'block') desc, f.created_at
  limit 1
$$;

-- Flagged messages get one open report from the filter (reported_by is empty), and the moderators are told.
create or replace function chat_messages_flag() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  f chat_filters;
begin
  if new.deleted_at is not null or (tg_op = 'UPDATE' and new.body is not distinct from old.body) then return null; end if;
  f := chat_filter_match(new.body, new.team_id);
  if f.id is null or f.action <> 'flag' then return null; end if;
  if exists (select 1 from chat_reports where message_id = new.id and reported_by is null and resolved_at is null) then return null; end if;
  insert into chat_reports (message_id, team_id, reported_by, reason) values (new.id, new.team_id, null, 'Matched the filter "' || f.pattern || '"');
  perform teamhub_notify(array(select teamhub_users_with('chat.moderate', new.team_id)), 'chat.report', 'chat:message:' || new.id);
  return null;
end $$;
create trigger chat_messages_flag after insert or update on chat_messages for each row execute function chat_messages_flag();
