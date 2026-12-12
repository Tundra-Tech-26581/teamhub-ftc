-- Copy scouting from one event to another (two events in one day, the same teams at both).
-- A copy keeps the original scout, time, match name and answers, and remembers where it came from, so:
--   * it counts in averages, highlights and pick scores at the new event;
--   * it never marks the new event's match of the same name as scouted, and never moves "on the field now";
--   * copying again only brings over what's new (each original is copied to an event once).
alter table sct_entries add column if not exists copied_from text check (char_length(copied_from) between 1 and 20);
alter table sct_entries add column if not exists copied_entry uuid;
create unique index if not exists sct_entries_copied_once on sct_entries (upper(event_code), copied_entry)
  where copied_entry is not null;

-- Replaces the version from 004: a copied match is another event's match, not progress at this one.
create or replace function sct_track_now_playing() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  n int;
begin
  if new.kind <> 'match' or new.copied_entry is not null or new.match_label !~* '^Q[0-9]{1,3}$' then return new; end if;
  n := substring(new.match_label from 2)::int + 1;
  update sct_events set now_playing = greatest(coalesce(now_playing, 1), least(n, 999))
  where upper(code) = upper(new.event_code) and season = new.season and jsonb_array_length(schedule) > 0;
  return new;
end $$;

-- Copies this season's entries from p_from to p_to: pit interviews and/or match scouting, optionally only for the
-- given teams (the new event's team list). Returns how many were copied. Anyone who can scout may copy.
create or replace function sct_copy_entries(p_from text, p_to text, p_pit boolean, p_match boolean, p_teams int[] default null)
returns int
language plpgsql security definer set search_path = public as $$
declare
  n int;
begin
  if not teamhub_can('scouting.scout', null) then
    raise exception 'You need permission to scout to copy scouting' using errcode = '42501';
  end if;
  if p_to !~ '^[A-Za-z0-9_-]{1,20}$' or upper(p_from) = upper(p_to) then
    raise exception 'Pick two different events' using errcode = '22023';
  end if;
  insert into sct_entries (template_id, template_version, kind, season, event_code, match_label, team_number, data,
                           scout, created_at, copied_from, copied_entry)
  select s.template_id, s.template_version, s.kind, s.season, p_to, s.match_label, s.team_number, s.data,
         s.scout, s.created_at, coalesce(s.copied_from, s.event_code), coalesce(s.copied_entry, s.id)
  from sct_entries s
  where s.season = teamhub_season() and upper(s.event_code) = upper(p_from)
    and ((s.kind = 'pit' and p_pit) or (s.kind = 'match' and p_match))
    and (p_teams is null or s.team_number = any (p_teams))
    -- Never copy an event's own entries back into it.
    and upper(coalesce(s.copied_from, s.event_code)) <> upper(p_to)
  on conflict (upper(event_code), copied_entry) where copied_entry is not null do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
