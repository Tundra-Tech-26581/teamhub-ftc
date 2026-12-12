-- League ranks: the rank shown on the scoreboard at league meets.
-- Two sources: FIRST's FTC Events API (league rankings as FIRST publishes them, usually after each meet), synced every
-- 10 minutes with the program's own API key; and the rank someone at the event types in from the scoreboard, which
-- counts for the rest of that day. Either one changing tells the team (phone notification "scouting.league").

-- Each of our teams' league this season (found from its events on FIRST's API).
create table sct_team_leagues (
  season text not null,
  team_number int not null,
  region text not null check (region ~ '^[A-Za-z0-9]{1,12}$'),
  league text not null check (league ~ '^[A-Za-z0-9]{1,12}$'),
  updated_at timestamptz not null default now(),
  primary key (season, team_number)
);

-- FIRST's published league rankings (every team in our teams' leagues).
create table sct_league_ranks (
  season text not null,
  region text not null,
  league text not null,
  team_number int not null,
  rank int not null check (rank > 0),
  wins int, losses int, ties int, matches int,
  updated_at timestamptz not null default now(),
  primary key (season, region, league, team_number)
);

-- League rank typed in from the scoreboard at an event (one per team; counts for 12 hours).
create table sct_league_typed (
  season text not null,
  team_number int not null,
  rank int not null check (rank between 1 and 999),
  event_code text check (char_length(event_code) <= 20),
  typed_by uuid references profiles (id) on delete set null,
  typed_at timestamptz not null default now(),
  primary key (season, team_number)
);

-- Requests to FIRST's API waiting for pg_net's answer.
create table sct_api_requests (
  request_id bigint primary key,
  what text not null check (what in ('events', 'rankings')),
  season text not null,
  team_number int,
  region text,
  league text,
  created_at timestamptz not null default now()
);

-- Our team's league rank right now: the scoreboard's if typed in the last 12 hours, else FIRST's.
create or replace function sct_league_rank(p_team int)
returns table (rank int, source text, at timestamptz, region text, league text)
language sql stable security definer set search_path = public as $$
  with l as (select * from sct_team_leagues where season = teamhub_season() and team_number = p_team),
       t as (select * from sct_league_typed where season = teamhub_season() and team_number = p_team and typed_at > now() - interval '12 hours'),
       f as (select r.* from sct_league_ranks r join l on r.season = l.season and r.region = l.region and r.league = l.league
             where r.team_number = p_team)
  select coalesce(t.rank, f.rank), case when t.rank is not null then 'scoreboard' when f.rank is not null then 'first' end,
         coalesce(t.typed_at, f.updated_at), l.region, l.league
  from (select 1) one left join t on true left join f on true left join l on true
  where teamhub_is_active() and coalesce(t.rank, f.rank) is not null
$$;

-- Tell a team its league rank changed: "scouting:league:26581.4.7.s" (team, new, previous or 0, s = scoreboard / f = FIRST).
create or replace function sct_notify_league(p_team int, p_rank int, p_prev int, p_source text) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into notifications (user_id, type, ref, actor)
  select ms.user_id, 'scouting.league', 'scouting:league:' || p_team || '.' || p_rank || '.' || coalesce(p_prev, 0) || '.' || left(p_source, 1), null
  from teams t
  join memberships ms on ms.team_id = t.id and ms.status = 'active'
  join profiles p on p.id = ms.user_id and p.status = 'active'
  where t.number = p_team and not t.archived;
end $$;

-- The rank on the scoreboard, typed by someone at the event. Anyone who can scout.
create or replace function sct_type_league_rank(p_team int, p_rank int, p_event text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  prev int;
begin
  if not teamhub_can('scouting.scout', null) then
    raise exception 'You need permission to scout to update the league rank' using errcode = '42501';
  end if;
  if not exists (select 1 from teams where number = p_team and not archived) then
    raise exception 'Only our own teams'' league ranks can be typed in' using errcode = '22023';
  end if;
  if p_rank is null or p_rank < 1 or p_rank > 999 then
    raise exception 'Enter a rank from 1 to 999' using errcode = '22023';
  end if;
  select rank into prev from sct_league_rank(p_team);
  insert into sct_league_typed (season, team_number, rank, event_code, typed_by, typed_at)
  values (teamhub_season(), p_team, p_rank, nullif(btrim(coalesce(p_event, '')), ''), auth.uid(), now())
  on conflict (season, team_number) do update
    set rank = excluded.rank, event_code = excluded.event_code, typed_by = excluded.typed_by, typed_at = excluded.typed_at;
  if prev is distinct from p_rank then perform sct_notify_league(p_team, p_rank, prev, 'scoreboard'); end if;
end $$;

-- FIRST's API key ("username:key", from ftc-events.firstinspires.org/services/API). Admins only; never readable back.
create or replace function sct_set_ftc_api_key(p_username text, p_key text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not teamhub_is_admin() then raise exception 'Only admins can set the FTC Events API key' using errcode = '42501'; end if;
  if nullif(btrim(coalesce(p_username, '')), '') is null or nullif(btrim(coalesce(p_key, '')), '') is null then
    delete from teamhub_private.config where key in ('ftc_api_auth', 'ftc_api_error', 'ftc_api_synced');
    return;
  end if;
  insert into teamhub_private.config (key, value)
  values ('ftc_api_auth', translate(encode(convert_to(btrim(p_username) || ':' || btrim(p_key), 'UTF8'), 'base64'), E'\n', ''))
  on conflict (key) do update set value = excluded.value;
  delete from teamhub_private.config where key = 'ftc_api_error';
end $$;

-- Whether the key is set, when FIRST last answered, and the last problem (admins see the details).
create or replace function sct_ftc_api_status() returns table (connected boolean, synced_at timestamptz, error text)
language sql stable security definer set search_path = public as $$
  select exists (select 1 from teamhub_private.config where key = 'ftc_api_auth'),
         (select value::timestamptz from teamhub_private.config where key = 'ftc_api_synced'),
         case when teamhub_is_admin() then (select value from teamhub_private.config where key = 'ftc_api_error') end
  where teamhub_is_active()
$$;

create or replace function sct_api_note(p_error text) returns void
language sql security definer set search_path = public as $$
  insert into teamhub_private.config (key, value)
  values (case when p_error is null then 'ftc_api_synced' else 'ftc_api_error' end, coalesce(p_error, now()::text))
  on conflict (key) do update set value = excluded.value;
  delete from teamhub_private.config where p_error is null and key = 'ftc_api_error';
$$;

-- Every 10 minutes: find each of our teams' league (once a day), then ask for each league's rankings.
create or replace function sct_league_request() returns int
language plpgsql security definer set search_path = public as $$
declare
  auth text;
  year int := (regexp_match(teamhub_season(), '^([0-9]{4})'))[1]::int;
  base text;
  t record;
  rid bigint;
  asked int := 0;
begin
  select value into auth from teamhub_private.config where key = 'ftc_api_auth';
  if auth is null or year is null then return 0; end if;
  if not exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'net' and p.proname = 'http_get') then
    return 0;
  end if;
  base := 'https://ftc-api.firstinspires.org/v2.0/' || year;
  for t in
    select tm.number from teams tm
    where not tm.archived and tm.number is not null
      and not exists (select 1 from sct_team_leagues l where l.season = teamhub_season() and l.team_number = tm.number and l.updated_at > now() - interval '1 day')
  loop
    execute 'select net.http_get(url := $1, headers := $2, timeout_milliseconds := 15000)' into rid
      using base || '/events?teamNumber=' || t.number, jsonb_build_object('Authorization', 'Basic ' || auth, 'Accept', 'application/json');
    insert into sct_api_requests (request_id, what, season, team_number) values (rid, 'events', teamhub_season(), t.number);
    asked := asked + 1;
  end loop;
  for t in select distinct region, league from sct_team_leagues where season = teamhub_season() loop
    execute 'select net.http_get(url := $1, headers := $2, timeout_milliseconds := 15000)' into rid
      using base || '/leagues/rankings/' || t.region || '/' || t.league, jsonb_build_object('Authorization', 'Basic ' || auth, 'Accept', 'application/json');
    insert into sct_api_requests (request_id, what, season, region, league) values (rid, 'rankings', teamhub_season(), t.region, t.league);
    asked := asked + 1;
  end loop;
  return asked;
exception when others then
  perform sct_api_note('Could not ask FIRST: ' || left(sqlerrm, 200));
  return asked;
end $$;

-- FIRST's answer to "this team's events": the league of its most recent league event.
create or replace function sct_apply_team_events(p_season text, p_team int, p_doc jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  ev jsonb;
begin
  select x into ev from jsonb_array_elements(coalesce(p_doc->'events', p_doc->'Events', '[]')) x
  where nullif(coalesce(x->>'leagueCode', x->>'LeagueCode'), '') is not null
    and nullif(coalesce(x->>'regionCode', x->>'RegionCode'), '') is not null
  order by coalesce(x->>'dateStart', x->>'DateStart', '') desc limit 1;
  if ev is null then return; end if;
  insert into sct_team_leagues (season, team_number, region, league, updated_at)
  values (p_season, p_team, coalesce(ev->>'regionCode', ev->>'RegionCode'), coalesce(ev->>'leagueCode', ev->>'LeagueCode'), now())
  on conflict (season, team_number) do update set region = excluded.region, league = excluded.league, updated_at = now();
end $$;

-- FIRST's league rankings: store them, and tell our teams when their rank changed (and no scoreboard rank is newer).
create or replace function sct_apply_league_ranks(p_season text, p_region text, p_league text, p_doc jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare
  r jsonb;
  team int;
  rk int;
  old int;
  told int := 0;
begin
  for r in select x from jsonb_array_elements(coalesce(p_doc->'rankings', p_doc->'Rankings', '[]')) x loop
    team := coalesce(r->>'teamNumber', r->>'TeamNumber')::int;
    rk := coalesce(r->>'rank', r->>'Rank')::int;
    continue when team is null or rk is null or rk < 1;
    select rank into old from sct_league_ranks where season = p_season and region = p_region and league = p_league and team_number = team;
    insert into sct_league_ranks (season, region, league, team_number, rank, wins, losses, ties, matches, updated_at)
    values (p_season, p_region, p_league, team, rk, (r->>'wins')::int, (r->>'losses')::int, (r->>'ties')::int,
            coalesce(r->>'matchesPlayed', r->>'matchesCounted')::int, now())
    on conflict (season, region, league, team_number) do update
      set rank = excluded.rank, wins = excluded.wins, losses = excluded.losses, ties = excluded.ties, matches = excluded.matches, updated_at = now();
    if old is distinct from rk and old is not null
       and exists (select 1 from sct_team_leagues l where l.season = p_season and l.team_number = team and l.region = p_region and l.league = p_league)
       and not exists (select 1 from sct_league_typed t where t.season = p_season and t.team_number = team and t.typed_at > now() - interval '12 hours') then
      perform sct_notify_league(team, rk, old, 'first');
      told := told + 1;
    end if;
  end loop;
  return told;
end $$;

create or replace function sct_league_collect() returns int
language plpgsql security definer set search_path = public as $$
declare
  q sct_api_requests;
  st int;
  body text;
  timed_out boolean;
  err text;
  handled int := 0;
begin
  if not exists (select 1 from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'net' and c.relname = '_http_response') then
    return 0;
  end if;
  for q in select * from sct_api_requests order by created_at loop
    st := null; body := null; timed_out := null; err := null;
    execute 'select status_code, content::text, timed_out, error_msg from net._http_response where id = $1'
      into st, body, timed_out, err using q.request_id;
    if st is null and coalesce(timed_out, false) = false and err is null then
      if q.created_at < now() - interval '10 minutes' then delete from sct_api_requests where request_id = q.request_id; end if;
      continue;
    end if;
    delete from sct_api_requests where request_id = q.request_id;
    handled := handled + 1;
    begin
      if st = 401 then
        perform sct_api_note('FIRST didn''t accept the API username or key. Check them and enter them again.');
      elsif st <> 200 or body is null then
        perform sct_api_note('FIRST answered with an error (' || coalesce(st::text, case when timed_out then 'timed out' else err end) || '). It will try again.');
      elsif q.what = 'events' then
        perform sct_apply_team_events(q.season, q.team_number, body::jsonb);
        perform sct_api_note(null);
      else
        perform sct_apply_league_ranks(q.season, q.region, q.league, body::jsonb);
        perform sct_api_note(null);
      end if;
    exception when others then
      perform sct_api_note('Could not read FIRST''s answer: ' || left(sqlerrm, 200));
    end;
  end loop;
  return handled;
end $$;

-- Words for match, event rank and league rank notifications on the phone (called by the push function).
-- Replaces the version from 006, adding league ranks: "26581 is now 4th in the league" / "Up from 7th · from the scoreboard".
create or replace function sct_alert_text(p_ref text) returns table (title text, body text)
language plpgsql stable security definer set search_path = public as $$
declare
  parts text[] := regexp_match(p_ref, '^scouting:match:([A-Za-z0-9_-]{2,20})\.([0-9]{1,3})\.([0-9]{1,6})$');
  rk text[] := regexp_match(p_ref, '^scouting:rank:([A-Za-z0-9_-]{2,20})\.([0-9]{1,6})$');
  lg text[] := regexp_match(p_ref, '^scouting:league:([0-9]{1,6})\.([0-9]{1,3})\.([0-9]{1,3})\.([sf])$');
  e sct_events;
  x jsonb;
  team int;
  side text;
  partner text;
  opp text;
  at timestamptz;
  late interval;
  eta timestamptz;
  off interval;
  mins int;
  r int;
  prev int;
begin
  if lg is not null then
    title := lg[1] || ' is now ' || sct_ordinal(lg[2]::int) || ' in the league';
    body := case when lg[3]::int = 0 then '' when lg[2]::int < lg[3]::int then 'Up from ' || sct_ordinal(lg[3]::int) || ' · '
                 else 'Down from ' || sct_ordinal(lg[3]::int) || ' · ' end
            || case when lg[4] = 's' then 'from the scoreboard' else 'FIRST''s league rankings' end;
    return next;
    return;
  end if;
  if rk is not null then
    select * into e from sct_events where code = rk[1] and season = teamhub_season();
    r := (e.ranks->rk[2]->>'rank')::int;
    if r is null then return; end if;
    prev := (e.ranks->rk[2]->>'prev')::int;
    title := rk[2] || ' is now ranked ' || sct_ordinal(r);
    body := case when prev is null then 'First ranking' when r < prev then 'Up from ' || sct_ordinal(prev)
                 else 'Down from ' || sct_ordinal(prev) end || ' at ' || e.name;
    return next;
    return;
  end if;
  if parts is null then return; end if;
  team := parts[3]::int;
  select * into e from sct_events where code = parts[1] and season = teamhub_season();
  if e.code is null then return; end if;
  select m into x from jsonb_array_elements(e.schedule) m where (m->>'n')::int = parts[2]::int limit 1;
  if x is null then return; end if;
  side := case when x->'red' @> to_jsonb(team) then 'red' else 'blue' end;
  select string_agg(v, ' and ') into partner from jsonb_array_elements_text(x->side) v where v::int <> team;
  select string_agg(v, ' and ') into opp from jsonb_array_elements_text(x->(case side when 'red' then 'blue' else 'red' end)) v;
  at := sct_match_at(e.schedule, parts[2]::int);
  late := sct_event_delay(e);
  eta := at + late;
  off := coalesce((regexp_match(x->>'at', '([+-][0-9]{2}:[0-9]{2})$'))[1]::interval, interval '0');
  mins := greatest(0, round(extract(epoch from eta - now()) / 60)::int);
  title := case when mins <= 1 then 'Q' || parts[2] || ' is up now'
    else 'Q' || parts[2] || ' in about ' || mins || ' min' end;
  body := team || ' ' || initcap(side) || coalesce(' with ' || partner, '') || coalesce(' vs ' || opp, '')
    || coalesce(' · around ' || ltrim(to_char((eta at time zone 'UTC') + off, 'HH12:MI AM'), '0'), '')
    || case when late >= interval '3 minutes' then ' (running ' || round(extract(epoch from late) / 60) || ' min late)'
            when late <= interval '-3 minutes' then ' (running ' || round(extract(epoch from -late) / 60) || ' min early)'
            else '' end;
  return next;
end $$;
