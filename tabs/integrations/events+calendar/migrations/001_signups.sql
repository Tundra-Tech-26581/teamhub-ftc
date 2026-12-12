-- A competition on the calendar with an event code means the team signed up for it (Tundra Tech customization, see
-- CUSTOMIZATIONS.md): it is added to evt_signups (source 'calendar') so it shows in Events & Results before FIRST
-- publishes the event's team list. Changing or deleting the calendar event updates or removes it. Program-wide
-- calendar events (no team) are skipped, since they don't say which team is going.

-- FTC season number for a date: seasons start in September ("2026–27" is season 2026).
create or replace function ix_evtcal_season(p_at timestamptz) returns int
language sql immutable set search_path = public as $$
  select case when extract(month from p_at) >= 9 then extract(year from p_at)::int else extract(year from p_at)::int - 1 end
$$;

create or replace function ix_evtcal_sync_signup() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and old.kind = 'competition' and old.team_id is not null and old.event_code is not null then
    delete from evt_signups
    where team_id = old.team_id and season = ix_evtcal_season(old.starts_at)
      and event_code = upper(trim(old.event_code)) and source = 'calendar';
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.kind = 'competition' and new.team_id is not null
    and upper(trim(coalesce(new.event_code, ''))) ~ '^[A-Z0-9_-]{2,20}$' then
    insert into evt_signups (team_id, season, event_code, source, added_by)
    values (new.team_id, ix_evtcal_season(new.starts_at), new.event_code, 'calendar', new.created_by)
    on conflict do nothing;
  end if;
  return null;
exception when others then
  -- Never let this stop a calendar change.
  raise warning 'Could not update signed-up events for calendar event %: %', coalesce(new.id, old.id), sqlerrm;
  return null;
end $$;

create trigger ix_evtcal_signup after insert or update or delete on cal_events
  for each row execute function ix_evtcal_sync_signup();

-- Competitions already on the calendar (skipped if the Events tab's table isn't there yet).
do $$
begin
  if to_regclass('public.evt_signups') is not null then
    insert into evt_signups (team_id, season, event_code, source, added_by)
    select team_id, ix_evtcal_season(starts_at), upper(trim(event_code)), 'calendar', created_by
    from cal_events
    where kind = 'competition' and team_id is not null and upper(trim(coalesce(event_code, ''))) ~ '^[A-Z0-9_-]{2,20}$'
    on conflict do nothing;
  end if;
end $$;
