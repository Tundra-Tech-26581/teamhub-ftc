-- Phone notifications when one of our teams' rank changes at an event, from FTCScout's live rankings.
-- Only events happening now (a schedule match within 12 hours, or "on the field now" moved in the last 12 hours) that
-- one of our teams is in are checked, every 2 minutes. Events whose results FTCScout doesn't get until afterwards simply
-- send nothing.

-- Our teams' last known rank here: {"26581": {"rank": 4, "prev": 7}}.
alter table sct_events add column if not exists ranks jsonb not null default '{}' check (jsonb_typeof(ranks) = 'object');

-- Requests to FTCScout waiting for their answer (pg_net answers a moment later).
create table sct_rank_requests (
  request_id bigint primary key,
  season text not null,
  code text not null,
  created_at timestamptz not null default now()
);
alter table sct_rank_requests enable row level security;

-- Our teams (Admin > Teams numbers) that are in this event's schedule.
create or replace function sct_our_teams_in(e sct_events) returns table (team_id uuid, team_number int)
language sql stable set search_path = public as $$
  select t.id, t.number from teams t
  where not t.archived and t.number is not null
    and exists (select 1 from jsonb_array_elements(e.schedule) x
                where x->'red' @> to_jsonb(t.number) or x->'blue' @> to_jsonb(t.number))
$$;

create or replace function sct_rank_request() returns int
language plpgsql security definer set search_path = public as $$
declare
  e sct_events;
  year int;
  rid bigint;
  asked int := 0;
begin
  if not exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'net' and p.proname = 'http_post') then
    return 0;
  end if;
  for e in
    select * from sct_events ev
    where season = teamhub_season() and jsonb_array_length(schedule) > 0
      and (ev.now_playing_at > now() - interval '12 hours'
           or exists (select 1 from jsonb_array_elements(schedule) x
                      where x ? 'at' and sct_match_at(schedule, (x->>'n')::int) between now() - interval '12 hours' and now() + interval '12 hours'))
      and exists (select 1 from sct_our_teams_in(ev))
  loop
    year := (regexp_match(e.season, '^([0-9]{4})'))[1]::int;
    continue when year is null;
    begin
      execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 15000)' into rid
        using 'https://api.ftcscout.org/graphql',
              jsonb_build_object(
                'query', 'query($s: Int!, $c: String!) { eventByCode(season: $s, code: $c) { teams { teamNumber stats { ... on TeamEventStats' || year || ' { rank } } } } }',
                'variables', jsonb_build_object('s', year, 'c', e.code)),
              jsonb_build_object('Content-Type', 'application/json');
      insert into sct_rank_requests (request_id, season, code) values (rid, e.season, e.code);
      asked := asked + 1;
    exception when others then
      raise warning 'scouting: could not ask FTCScout for ranks: %', sqlerrm;
    end;
  end loop;
  return asked;
end $$;

-- Takes FTCScout's answer ({"data": {"eventByCode": {"teams": [{"teamNumber": 26581, "stats": {"rank": 4}}]}}}) and
-- tells a team's active members when its rank changed (or first appears). Returns how many teams were told.
create or replace function sct_apply_ranks(p_season text, p_code text, p_doc jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare
  e sct_events;
  t record;
  r int;
  old int;
  told int := 0;
begin
  select * into e from sct_events where season = p_season and code = p_code;
  if e.code is null then return 0; end if;
  for t in select * from sct_our_teams_in(e) loop
    select (x->'stats'->>'rank')::int into r
    from jsonb_array_elements(coalesce(p_doc->'data'->'eventByCode'->'teams', '[]')) x
    where (x->>'teamNumber')::int = t.team_number;
    continue when r is null or r < 1;
    old := (e.ranks->(t.team_number::text)->>'rank')::int;
    continue when old = r;
    e.ranks := jsonb_set(e.ranks, array[t.team_number::text], jsonb_build_object('rank', r, 'prev', old));
    insert into notifications (user_id, type, ref, actor)
    select ms.user_id, 'scouting.rank', 'scouting:rank:' || e.code || '.' || t.team_number, null
    from memberships ms join profiles p on p.id = ms.user_id and p.status = 'active'
    where ms.team_id = t.team_id and ms.status = 'active';
    told := told + 1;
  end loop;
  update sct_events set ranks = e.ranks where season = p_season and code = p_code and ranks is distinct from e.ranks;
  return told;
end $$;

create or replace function sct_rank_collect() returns int
language plpgsql security definer set search_path = public as $$
declare
  q sct_rank_requests;
  st int;
  body text;
  timed_out boolean;
  err text;
  told int := 0;
begin
  if not exists (select 1 from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'net' and c.relname = '_http_response') then
    return 0;
  end if;
  for q in select * from sct_rank_requests order by created_at loop
    st := null; body := null; timed_out := null; err := null;
    execute 'select status_code, content::text, timed_out, error_msg from net._http_response where id = $1'
      into st, body, timed_out, err using q.request_id;
    if st is null and coalesce(timed_out, false) = false and err is null then
      if q.created_at < now() - interval '10 minutes' then delete from sct_rank_requests where request_id = q.request_id; end if;
      continue;
    end if;
    delete from sct_rank_requests where request_id = q.request_id;
    if st = 200 and body is not null then
      begin
        told := told + sct_apply_ranks(q.season, q.code, body::jsonb);
      exception when others then
        raise warning 'scouting: could not read FTCScout ranks: %', sqlerrm;
      end;
    end if;
  end loop;
  return told;
end $$;

-- Words for match and rank notifications on the phone (called by the push function with the service key).
-- Replaces the version from 005, adding ranks: "26581 is now ranked 4th" / "Up from 7th at League Meet 2".
create or replace function sct_alert_text(p_ref text) returns table (title text, body text)
language plpgsql stable security definer set search_path = public as $$
declare
  parts text[] := regexp_match(p_ref, '^scouting:match:([A-Za-z0-9_-]{2,20})\.([0-9]{1,3})\.([0-9]{1,6})$');
  rk text[] := regexp_match(p_ref, '^scouting:rank:([A-Za-z0-9_-]{2,20})\.([0-9]{1,6})$');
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

-- 1 → "1st", 12 → "12th", 22 → "22nd".
create or replace function sct_ordinal(n int) returns text
language sql immutable as $$
  select n || case when n % 100 in (11, 12, 13) then 'th' when n % 10 = 1 then 'st' when n % 10 = 2 then 'nd'
                   when n % 10 = 3 then 'rd' else 'th' end
$$;
