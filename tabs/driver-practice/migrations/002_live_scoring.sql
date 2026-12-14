-- Live practice scoring (Tundra Tech customization, December 2026).
-- Scoring rules the team edits in the app, live matches (a clock on a TV, +/- scoring on a tablet or phone), and a
-- link from a saved practice run back to the match it came from. The math lives in tabs/driver-practice/scoring.ts.

-- ── Scoring rules ───────────────────────────────────────────────────────────
-- One set per game (or variant). Anyone allowed to edit rules can change them; every change keeps the old version.
create table drv_rulesets (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  season text not null default teamhub_season(),
  periods jsonb not null default '[]' check (jsonb_typeof(periods) = 'array'),
  elements jsonb not null default '[]' check (jsonb_typeof(elements) = 'array'),
  penalty_mode text not null default 'opponent' check (penalty_mode in ('opponent', 'subtract')),
  archived boolean not null default false,
  created_by uuid references profiles (id) on delete set null,
  updated_by uuid references profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (pg_column_size(periods) + pg_column_size(elements) < 65536)
);

-- Earlier versions of a rule set: each row is a version as it was before a change, and who made that version.
create table drv_ruleset_history (
  id bigint generated always as identity primary key,
  ruleset_id uuid not null references drv_rulesets (id) on delete cascade,
  name text not null,
  periods jsonb not null,
  elements jsonb not null,
  penalty_mode text not null,
  changed_by uuid references profiles (id) on delete set null,
  changed_at timestamptz not null
);
create index drv_ruleset_history_idx on drv_ruleset_history (ruleset_id, id desc);

create or replace function drv_rulesets_stamp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_at := now();
  else
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    if (new.name, new.periods, new.elements, new.penalty_mode) is distinct from
       (old.name, old.periods, old.elements, old.penalty_mode) then
      insert into drv_ruleset_history (ruleset_id, name, periods, elements, penalty_mode, changed_by, changed_at)
      values (old.id, old.name, old.periods, old.elements, old.penalty_mode, old.updated_by, old.updated_at);
      -- Keep the 50 most recent versions per rule set.
      delete from drv_ruleset_history h where h.ruleset_id = old.id and h.id < (
        select min(x.id) from (select id from drv_ruleset_history where ruleset_id = old.id order by id desc limit 50) x
      );
    end if;
  end if;
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end $$;
create trigger drv_rulesets_stamp before insert or update on drv_rulesets
  for each row execute function drv_rulesets_stamp();

-- ── Live matches ────────────────────────────────────────────────────────────
-- A match is played once. Its rules are copied in when it starts, so editing the rules never changes a match.
-- Counts are per alliance ('red|tip@auto' = red's hive tips in auto); our robot alone uses red.
create table drv_matches (
  id uuid primary key default gen_random_uuid(),
  team_id uuid references teams (id) on delete cascade,
  ruleset_id uuid references drv_rulesets (id) on delete set null,
  rules jsonb not null default '{}',
  kind text not null default 'full' check (kind in ('full', 'auto', 'teleop')),
  two_alliances boolean not null default false,
  our_alliance text not null default 'red' check (our_alliance in ('red', 'blue')),
  red_label text check (char_length(red_label) <= 60),
  blue_label text check (char_length(blue_label) <= 60),
  state text not null default 'ready' check (state in ('ready', 'running', 'paused', 'done', 'saved', 'aborted')),
  started_at timestamptz,
  paused_at timestamptz,
  paused_ms int not null default 0 check (paused_ms >= 0),
  counts jsonb not null default '{}' check (jsonb_typeof(counts) = 'object'),
  -- Every tap: [ms into the match, key, change or value]. For cycle times later.
  log jsonb not null default '[]' check (jsonb_typeof(log) = 'array'),
  driver uuid references profiles (id) on delete set null,
  operator uuid references profiles (id) on delete set null,
  run_id uuid references drv_runs (id) on delete set null,
  season text not null default teamhub_season(),
  created_by uuid references profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index drv_matches_recent_idx on drv_matches (created_at desc);
select teamhub_realtime_add('drv_matches');

-- A saved run remembers its match and per-item points (nullable: runs logged by hand have neither).
alter table drv_runs add column if not exists match_id uuid;
alter table drv_runs add column if not exists breakdown jsonb;

-- The server's clock, so the TV and the tablet count down together even if their own clocks disagree.
create or replace function drv_now() returns timestamptz
language sql stable as $$ select now() $$;

-- Start, pause, resume, finish, reset or cancel a match. Uses the caller's own permissions (row-level security).
create or replace function drv_match_control(p_match uuid, p_action text) returns drv_matches
language plpgsql set search_path = public as $$
declare
  m drv_matches;
begin
  if p_action = 'start' then
    update drv_matches d set state = 'running', started_at = now(), paused_at = null, paused_ms = 0, updated_at = now(),
      rules = coalesce((select jsonb_build_object('periods', r.periods, 'elements', r.elements, 'penaltyMode', r.penalty_mode)
                        from drv_rulesets r where r.id = d.ruleset_id), d.rules)
    where d.id = p_match and d.state = 'ready' returning * into m;
  elsif p_action = 'pause' then
    update drv_matches set state = 'paused', paused_at = now(), updated_at = now()
    where id = p_match and state = 'running' returning * into m;
  elsif p_action = 'resume' then
    update drv_matches set state = 'running', updated_at = now(),
      paused_ms = paused_ms + greatest(0, (extract(epoch from now() - paused_at) * 1000)::int), paused_at = null
    where id = p_match and state = 'paused' returning * into m;
  elsif p_action = 'finish' then
    update drv_matches set state = 'done', paused_at = coalesce(paused_at, now()), updated_at = now()
    where id = p_match and state in ('running', 'paused') returning * into m;
  elsif p_action = 'reset' then
    update drv_matches set state = 'ready', started_at = null, paused_at = null, paused_ms = 0, counts = '{}',
      log = '[]', updated_at = now()
    where id = p_match and state <> 'saved' returning * into m;
  elsif p_action = 'abort' then
    update drv_matches set state = 'aborted', paused_at = coalesce(paused_at, now()), updated_at = now()
    where id = p_match and state <> 'saved' returning * into m;
  else
    raise exception 'Unknown action' using errcode = '22023';
  end if;
  if m.id is null then
    raise exception 'That match has moved on (someone else may have changed it). Reload and try again.' using errcode = 'P0002';
  end if;
  return m;
end $$;

-- One scoring tap. p_delta adds (kept between 0 and p_max); p_value sets instead (toggle 0/1, a choice's option id,
-- or JSON null to clear). Two scorers can tap at once without losing each other's taps.
create or replace function drv_match_score(p_match uuid, p_key text, p_delta int default 0, p_max int default null,
                                           p_value jsonb default null) returns drv_matches
language plpgsql set search_path = public as $$
declare
  m drv_matches;
begin
  if p_key !~ '^(red|blue)\|[A-Za-z0-9_-]{1,40}(@[A-Za-z0-9_-]{1,40})?$' then
    raise exception 'Unknown scoring item' using errcode = '22023';
  end if;
  update drv_matches set
    counts = case
      when p_value is null then counts || jsonb_build_object(p_key,
        greatest(0, least(coalesce(p_max, 999), coalesce((counts ->> p_key)::numeric::int, 0) + coalesce(p_delta, 0))))
      when jsonb_typeof(p_value) = 'null' then counts - p_key
      else counts || jsonb_build_object(p_key, p_value)
    end,
    log = case when jsonb_array_length(log) >= 3000 then log else log || jsonb_build_array(jsonb_build_array(
      case when started_at is null then 0
           else greatest(0, (extract(epoch from coalesce(paused_at, now()) - started_at) * 1000)::int - paused_ms) end,
      p_key, coalesce(p_value, to_jsonb(p_delta)))) end,
    updated_at = now()
  where id = p_match and state not in ('saved', 'aborted') returning * into m;
  if m.id is null then
    raise exception 'This match is closed. Start a new one to keep scoring.' using errcode = 'P0002';
  end if;
  return m;
end $$;
