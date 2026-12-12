-- A match schedule typed or pasted in at the event, for when FTCScout doesn't have one yet (often the case until
-- after the event). Each match: {"n": 12, "red": [11111, 22222], "blue": [33333, 44444]}.
-- When FTCScout publishes the schedule, the app uses FTCScout's instead; entries stay attached (same Q1, Q2… names).
alter table sct_events add column if not exists schedule jsonb not null default '[]'
  check (jsonb_typeof(schedule) = 'array' and jsonb_array_length(schedule) <= 300);
-- The qualification match on the field now: earlier ones count as played (for "you're behind" and missed robots).
alter table sct_events add column if not exists now_playing int check (now_playing between 1 and 999);

-- Scouting a match moves "now playing" past it, so nobody has to keep it up to date by hand.
create or replace function sct_track_now_playing() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  n int;
begin
  if new.kind <> 'match' or new.match_label !~* '^Q[0-9]{1,3}$' then return new; end if;
  n := substring(new.match_label from 2)::int + 1;
  update sct_events set now_playing = greatest(coalesce(now_playing, 1), least(n, 999))
  where upper(code) = upper(new.event_code) and season = new.season and jsonb_array_length(schedule) > 0;
  return new;
end $$;
create trigger sct_entries_now_playing after insert on sct_entries for each row execute function sct_track_now_playing();
