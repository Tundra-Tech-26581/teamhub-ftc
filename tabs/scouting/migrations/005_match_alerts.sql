-- Phone notifications for our own teams' matches: "coming up" and "queue now".
-- Schedule matches may now carry a start time: {"n": 12, "red": [...], "blue": [...], "at": "2026-12-12T10:51:00-09:00"}
-- (from the paper schedule or copied from FTCScout). The expected start is that time shifted by how late the event is
-- running, measured from when "on the field now" last moved forward.

-- When "on the field now" last changed, to tell how far behind (or ahead of) the printed times the event is.
alter table sct_events add column if not exists now_playing_at timestamptz;

create or replace function sct_stamp_now_playing() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.now_playing is distinct from (case when tg_op = 'UPDATE' then old.now_playing end) then
    new.now_playing_at := case when new.now_playing is null then null else now() end;
  end if;
  return new;
end $$;
create trigger sct_events_now_playing_at before insert or update on sct_events
  for each row execute function sct_stamp_now_playing();

-- A schedule match's printed start time, or null.
create or replace function sct_match_at(p_schedule jsonb, p_n int) returns timestamptz
language plpgsql stable set search_path = public as $$
declare
  v text;
begin
  select m->>'at' into v from jsonb_array_elements(p_schedule) m where (m->>'n')::int = p_n limit 1;
  return v::timestamptz;
exception when others then
  return null;
end $$;

-- How late the event is running: when the match now on the field started compared with its printed time. Only
-- trusted for 12 hours (a new day starts on time) and between 30 minutes early and 3 hours late.
create or replace function sct_event_delay(e sct_events) returns interval
language sql stable set search_path = public as $$
  select coalesce(
    (select greatest(interval '-30 minutes', least(interval '3 hours', e.now_playing_at - at))
     from (select sct_match_at(e.schedule, e.now_playing) at) x
     where e.now_playing_at > now() - interval '12 hours' and at is not null),
    interval '0')
$$;

-- Notifications already sent: one of each kind per team per match.
create table sct_alerts (
  season text not null,
  code text not null,
  n int not null,
  team_number int not null,
  kind text not null check (kind in ('soon', 'queue')),
  sent_at timestamptz not null default now(),
  primary key (season, code, n, team_number, kind)
);
alter table sct_alerts enable row level security;

-- Runs every minute (cron.sql). For each of our teams (Admin > Teams numbers) in a match today that hasn't been played,
-- tells the team's active members when it's `heads_up` minutes away and again when it's `queue` minutes away.
-- A match already within the queue window only gets "queue now". Matches more than 5 minutes past their expected
-- start are left alone (an old schedule, or nobody moved "on the field now" forward).
create or replace function sct_send_match_alerts(p_queue int, p_heads_up int) returns int
language plpgsql security definer set search_path = public as $$
declare
  e sct_events;
  m record;
  sent int := 0;
  kind text;
begin
  if p_queue is null or p_queue <= 0 then return 0; end if;
  for e in
    select * from sct_events
    where season = teamhub_season() and jsonb_array_length(schedule) > 0
      and exists (select 1 from jsonb_array_elements(schedule) x
                  where x ? 'at' and sct_match_at(schedule, (x->>'n')::int) between now() - interval '4 hours' and now() + interval '6 hours')
  loop
    for m in
      select (x->>'n')::int n, t.id team_id, t.number team_number,
             sct_match_at(e.schedule, (x->>'n')::int) + sct_event_delay(e) eta
      from jsonb_array_elements(e.schedule) x
      join teams t on not t.archived and t.number is not null
        and (x->'red' @> to_jsonb(t.number) or x->'blue' @> to_jsonb(t.number))
      where x ? 'at' and (x->>'n')::int >= coalesce(e.now_playing, 1)
    loop
      continue when m.eta is null or m.eta < now() - interval '5 minutes';
      kind := case
        when m.eta <= now() + make_interval(mins => p_queue) then 'queue'
        when p_heads_up > p_queue and m.eta <= now() + make_interval(mins => p_heads_up) then 'soon'
      end;
      continue when kind is null;
      -- "Coming up" is pointless once "queue now" went out.
      continue when kind = 'soon' and exists (select 1 from sct_alerts a where a.season = e.season and a.code = e.code
        and a.n = m.n and a.team_number = m.team_number and a.kind = 'queue');
      insert into sct_alerts (season, code, n, team_number, kind) values (e.season, e.code, m.n, m.team_number, kind)
        on conflict do nothing;
      continue when not found;
      -- Straight into notifications (not teamhub_notify, which leaves out whoever is signed in: nobody is "doing" this).
      insert into notifications (user_id, type, ref, actor)
      select ms.user_id, 'scouting.' || kind, 'scouting:match:' || e.code || '.' || m.n || '.' || m.team_number, null
      from memberships ms join profiles p on p.id = ms.user_id and p.status = 'active'
      where ms.team_id = m.team_id and ms.status = 'active';
      if found then sent := sent + 1; end if;
    end loop;
  end loop;
  return sent;
end $$;

-- Words for a match notification on the phone (called by the push function with the service key):
-- "Queue now: Q12" / "Q12 in about 35 min", "26581 Red with 12651 vs 37454 and 12656 · around 10:51 AM (running 8 min late)".
create or replace function sct_alert_text(p_ref text) returns table (title text, body text)
language plpgsql stable security definer set search_path = public as $$
declare
  parts text[] := regexp_match(p_ref, '^scouting:match:([A-Za-z0-9_-]{2,20})\.([0-9]{1,3})\.([0-9]{1,6})$');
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
begin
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
  -- Show the time in the event's own time zone (the offset written in the schedule).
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
