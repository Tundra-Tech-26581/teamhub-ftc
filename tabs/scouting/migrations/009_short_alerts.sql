-- Shorter phone notifications: what matters fits in the collapsed notification (title), details on one short line.
--   scouting.soon   "Q12 in 35 min · Red"            "26581 with 12651 · ~10:51 AM"
--   scouting.queue  "Queue now: Q12 · Red"           "26581 with 12651 · starts ~10:51 AM"
--   scouting.rank   "Event rank: 4th (up from 7th)"  "26581 · League Meet 2"
--   scouting.league "League rank: 4th (up from 7th)" "26581 · from the scoreboard"
-- Called by the push function with the service key (replaces sct_alert_text there; that one stays for older copies).
create or replace function sct_push_text(p_type text, p_ref text) returns table (title text, body text)
language plpgsql stable security definer set search_path = public as $$
declare
  m text[] := regexp_match(p_ref, '^scouting:match:([A-Za-z0-9_-]{2,20})\.([0-9]{1,3})\.([0-9]{1,6})$');
  rk text[] := regexp_match(p_ref, '^scouting:rank:([A-Za-z0-9_-]{2,20})\.([0-9]{1,6})$');
  lg text[] := regexp_match(p_ref, '^scouting:league:([0-9]{1,6})\.([0-9]{1,3})\.([0-9]{1,3})\.([sf])$');
  e sct_events;
  x jsonb;
  team int;
  side text;
  partner text;
  late interval;
  eta timestamptz;
  off interval;
  mins int;
  r int;
  prev int;
  clock text;
begin
  if lg is not null then
    r := lg[2]::int; prev := lg[3]::int;
    title := 'League rank: ' || sct_ordinal(r)
      || case when prev = 0 or prev = r then '' when r < prev then ' (up from ' || sct_ordinal(prev) || ')' else ' (down from ' || sct_ordinal(prev) || ')' end;
    body := lg[1] || ' · ' || case when lg[4] = 's' then 'from the scoreboard' else 'FIRST league rankings' end;
    return next;
    return;
  end if;
  if rk is not null then
    select * into e from sct_events where code = rk[1] and season = teamhub_season();
    r := (e.ranks->rk[2]->>'rank')::int;
    if r is null then return; end if;
    prev := (e.ranks->rk[2]->>'prev')::int;
    title := 'Event rank: ' || sct_ordinal(r)
      || case when prev is null or prev = r then '' when r < prev then ' (up from ' || sct_ordinal(prev) || ')' else ' (down from ' || sct_ordinal(prev) || ')' end;
    body := rk[2] || ' · ' || e.name;
    return next;
    return;
  end if;
  if m is null then return; end if;
  team := m[3]::int;
  select * into e from sct_events where code = m[1] and season = teamhub_season();
  if e.code is null then return; end if;
  select s into x from jsonb_array_elements(e.schedule) s where (s->>'n')::int = m[2]::int limit 1;
  if x is null then return; end if;
  side := case when x->'red' @> to_jsonb(team) then 'Red' else 'Blue' end;
  select string_agg(v, ', ') into partner from jsonb_array_elements_text(x->lower(side)) v where v::int <> team;
  late := sct_event_delay(e);
  eta := sct_match_at(e.schedule, m[2]::int) + late;
  off := coalesce((regexp_match(x->>'at', '([+-][0-9]{2}:[0-9]{2})$'))[1]::interval, interval '0');
  clock := ltrim(to_char((eta at time zone 'UTC') + off, 'HH12:MI AM'), '0');
  mins := greatest(0, round(extract(epoch from eta - now()) / 60)::int);
  if p_type = 'scouting.queue' then
    title := 'Queue now: Q' || m[2] || ' · ' || side;
    body := team || coalesce(' with ' || partner, '') || coalesce(' · starts ~' || clock, '');
  else
    title := 'Q' || m[2] || case when eta is null then ' coming up' when mins <= 1 then ' is up now' else ' in ' || mins || ' min' end || ' · ' || side;
    body := team || coalesce(' with ' || partner, '') || coalesce(' · ~' || clock, '');
  end if;
  if late >= interval '5 minutes' then body := body || ' (' || round(extract(epoch from late) / 60) || ' late)'; end if;
  return next;
end $$;

-- League sync, faster and easier to diagnose (replaces the versions from 008):
--   * a league's rankings are asked for as soon as the league is found (not 10 minutes later);
--   * answers without anything usable leave a clear note for admins instead of nothing;
--   * admins can ask right away (sct_league_sync_now) and see what was found (sct_league_status).
create or replace function sct_ftc_get(p_path text, p_what text, p_team int, p_region text, p_league text) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  auth text;
  year int := (regexp_match(teamhub_season(), '^([0-9]{4})'))[1]::int;
  rid bigint;
begin
  select value into auth from teamhub_private.config where key = 'ftc_api_auth';
  if auth is null or year is null then return false; end if;
  if not exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'net' and p.proname = 'http_get') then
    return false;
  end if;
  execute 'select net.http_get(url := $1, headers := $2, timeout_milliseconds := 15000)' into rid
    using 'https://ftc-api.firstinspires.org/v2.0/' || year || p_path,
          jsonb_build_object('Authorization', 'Basic ' || auth, 'Accept', 'application/json');
  insert into sct_api_requests (request_id, what, season, team_number, region, league)
  values (rid, p_what, teamhub_season(), p_team, p_region, p_league);
  return true;
end $$;

create or replace function sct_league_request() returns int
language plpgsql security definer set search_path = public as $$
declare
  t record;
  asked int := 0;
begin
  if not exists (select 1 from teamhub_private.config where key = 'ftc_api_auth') then return 0; end if;
  -- Each of our teams' league, found again once a day.
  for t in
    select tm.number from teams tm
    where not tm.archived and tm.number is not null
      and not exists (select 1 from sct_team_leagues l where l.season = teamhub_season() and l.team_number = tm.number and l.updated_at > now() - interval '1 day')
  loop
    if sct_ftc_get('/events?teamNumber=' || t.number, 'events', t.number, null, null) then asked := asked + 1; end if;
  end loop;
  for t in select distinct region, league from sct_team_leagues where season = teamhub_season() loop
    if sct_ftc_get('/leagues/rankings/' || t.region || '/' || t.league, 'rankings', null, t.region, t.league) then asked := asked + 1; end if;
  end loop;
  return asked;
exception when others then
  perform sct_api_note('Could not ask FIRST: ' || left(sqlerrm, 200));
  return asked;
end $$;

create or replace function sct_apply_team_events(p_season text, p_team int, p_doc jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  ev jsonb;
  reg text;
  lea text;
begin
  select x into ev from jsonb_array_elements(coalesce(p_doc->'events', p_doc->'Events', '[]')) x
  where nullif(coalesce(x->>'leagueCode', x->>'LeagueCode'), '') is not null
    and nullif(coalesce(x->>'regionCode', x->>'RegionCode'), '') is not null
  order by coalesce(x->>'dateStart', x->>'DateStart', '') desc limit 1;
  if ev is null then
    perform sct_api_note('FIRST lists no league events for team ' || p_team || ' this season, so its league isn''t known yet.');
    return;
  end if;
  reg := coalesce(ev->>'regionCode', ev->>'RegionCode');
  lea := coalesce(ev->>'leagueCode', ev->>'LeagueCode');
  insert into sct_team_leagues (season, team_number, region, league, updated_at)
  values (p_season, p_team, reg, lea, now())
  on conflict (season, team_number) do update set region = excluded.region, league = excluded.league, updated_at = now();
  -- Ask for the rankings now rather than at the next check.
  if not exists (select 1 from sct_api_requests where what = 'rankings' and region = reg and league = lea) then
    perform sct_ftc_get('/leagues/rankings/' || reg || '/' || lea, 'rankings', null, reg, lea);
  end if;
end $$;

-- Wraps 008's version: notes an answer with no rankings in it.
create or replace function sct_apply_league_ranks_checked(p_season text, p_region text, p_league text, p_doc jsonb) returns int
language plpgsql security definer set search_path = public as $$
begin
  if jsonb_array_length(coalesce(p_doc->'rankings', p_doc->'Rankings', '[]')) = 0 then
    perform sct_api_note('FIRST has no league rankings for ' || p_region || ' ' || p_league || ' yet.');
    return 0;
  end if;
  return sct_apply_league_ranks(p_season, p_region, p_league, p_doc);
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
      if q.created_at < now() - interval '10 minutes' then
        delete from sct_api_requests where request_id = q.request_id;
        perform sct_api_note('FIRST didn''t answer in time. It will try again.');
      end if;
      continue;
    end if;
    delete from sct_api_requests where request_id = q.request_id;
    handled := handled + 1;
    begin
      if st in (401, 403) then
        perform sct_api_note('FIRST didn''t accept the API username or key (' || st || '). Check them and enter them again.');
      elsif st = 404 then
        perform sct_api_note('FIRST doesn''t know ' || coalesce('team ' || q.team_number, q.region || ' ' || q.league) || ' this season (404).');
      elsif st <> 200 or body is null then
        perform sct_api_note('FIRST answered with an error (' || coalesce(st::text, case when timed_out then 'timed out' else err end) || '). It will try again.');
      elsif q.what = 'events' then
        delete from teamhub_private.config where key = 'ftc_api_error';
        perform sct_apply_team_events(q.season, q.team_number, body::jsonb);
      else
        perform sct_api_note(null);
        perform sct_apply_league_ranks_checked(q.season, q.region, q.league, body::jsonb);
      end if;
    exception when others then
      perform sct_api_note('Could not read FIRST''s answer: ' || left(sqlerrm, 200));
    end;
  end loop;
  return handled;
end $$;

-- Admins: ask FIRST now (finds the leagues again too). Answers arrive within a minute; the every-minute collect reads them.
create or replace function sct_league_sync_now() returns int
language plpgsql security definer set search_path = public as $$
begin
  if not teamhub_is_admin() then raise exception 'Only admins can do this' using errcode = '42501'; end if;
  update sct_team_leagues set updated_at = now() - interval '2 days' where season = teamhub_season();
  return sct_league_request();
end $$;

-- What the sync has found, for the admin status line.
create or replace function sct_league_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when teamhub_is_active() then jsonb_build_object(
    'connected', exists (select 1 from teamhub_private.config where key = 'ftc_api_auth'),
    'synced_at', (select value from teamhub_private.config where key = 'ftc_api_synced'),
    'error', case when teamhub_is_admin() then (select value from teamhub_private.config where key = 'ftc_api_error') end,
    'leagues', coalesce((select jsonb_agg(jsonb_build_object('team', l.team_number, 'region', l.region, 'league', l.league,
                         'ranked', (select count(*) from sct_league_ranks r where r.season = l.season and r.region = l.region and r.league = l.league)))
                         from sct_team_leagues l where l.season = teamhub_season()), '[]'),
    'waiting', (select count(*) from sct_api_requests)) end
$$;
