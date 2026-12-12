-- Events a team has signed up for (Tundra Tech customization, see CUSTOMIZATIONS.md). FIRST's official team lists,
-- which FTCScout copies, often aren't published until just before (or after) an event, so until then FTCScout says
-- the team isn't going. A row here makes the event show up anyway: in Events & Results, the Next event widget and
-- Home greeting, the calendar, Scouting and Competition Day. Once FTCScout lists the team, its data is used and the
-- row just stays as a record. Rows come from the Events tab ("Add an event we signed up for") or, with the
-- Calendar tab, from competitions on the calendar that have an event code.
create table evt_signups (
  team_id uuid not null references teams (id) on delete cascade,
  season int not null check (season between 2019 and 2100),
  event_code text not null check (event_code ~ '^[A-Z0-9_-]{2,20}$'),
  source text not null default 'manual' check (source in ('manual', 'calendar')),
  added_by uuid references profiles (id) on delete set null,
  added_at timestamptz not null default now(),
  primary key (team_id, season, event_code)
);

-- Event codes are stored upper-case (FTCScout's form), whatever was typed.
create or replace function evt_signups_normalize() returns trigger
language plpgsql set search_path = public as $$
begin
  new.event_code := upper(trim(new.event_code));
  return new;
end $$;
create trigger evt_signups_normalize before insert on evt_signups
  for each row execute function evt_signups_normalize();

-- Locked down from the start (rules in policies.sql).
alter table evt_signups enable row level security;
