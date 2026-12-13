import { describe, expect, it } from 'vitest';
import { createTestDb, TEAM_A, TEAM_B, withModules } from '../../tools/tests/db/harness';

describe('scouting', () => {
  it('scouting lead builds versioned forms; members scout; pick list per team', async () => {
    const db = await createTestDb();
    await db.applyConfig(withModules(['scouting'], { positions: [{ id: 'pos_scouting_lead', name: 'Scouting Lead', grantsPermissions: true }] }), true);
    const lead = await db.user('Lead', { [TEAM_A]: 'member' }, { positions: ['pos_scouting_lead'] });
    const member = await db.user('Member', { [TEAM_A]: 'member' });
    expect(await db.denied(member, `insert into sct_templates (kind, fields) values ('match', '[]')`)).toBe(true);
    const [{ id }] = await db.as(lead, `insert into sct_templates (kind, fields) values ('match', '[{"id":"f1","label":"Cycles","type":"counter"}]') returning id`);
    await db.as(lead, `update sct_templates set fields = '[]' where id = $1`, [id]);
    expect((await db.admin('select version from sct_templates'))[0].version).toBe(2);
    await db.as(member, `insert into sct_entries (template_id, event_code, team_number, scout) values ($1, 'EV1', 1234, $2)`, [id, member]);
    // The offline queue makes each entry's id on the phone: a retry after a lost response is refused, not doubled.
    const queued = '6f1c2b0a-1d2e-4f3a-8b4c-5d6e7f8a9b0c';
    await db.as(member, `insert into sct_entries (id, template_id, event_code, match_label, team_number, scout) values ($1, $2, 'EV1', 'Q1', 1234, $3)`, [queued, id, member]);
    expect(await db.denied(member, `insert into sct_entries (id, template_id, event_code, match_label, team_number, scout) values ($1, $2, 'EV1', 'Q1', 1234, $3)`, [queued, id, member])).toBe(true);
    expect((await db.admin(`select count(*)::int n from sct_entries where id = $1`, [queued]))[0].n).toBe(1);
    expect(await db.denied(member, `insert into sct_picklist (event_code, team_id) values ('EV1', $1)`, [TEAM_A])).toBe(true);
    await db.as(lead, `insert into sct_picklist (event_code, team_id, ranking) values ('EV1', $1, '[{"team":1234}]')`, [TEAM_A]);
    expect(await db.denied(null, 'select * from sct_entries')).toBe(true);
  });
});

describe('past events are kept; only admins delete them', () => {
  it('summarizes past events and lets only admins delete one', async () => {
    const db = await createTestDb();
    await db.applyConfig(withModules(['scouting']), true);
    const admin = await db.user('Admin', { [TEAM_A]: 'mentor' }, { admin: true });
    const captain = await db.user('Captain', { [TEAM_A]: 'captain' });
    for (const code of ['OLD1', 'OLD1', 'NEW2']) await db.as(captain, `insert into sct_entries (event_code, team_number, scout) values ($1, 1234, $2)`, [code, captain]);
    await db.as(captain, `insert into sct_events (code, name, teams) values ('OLD1', 'Scrimmage', '{1234}')`);
    const sum = await db.as(captain, 'select event_code, entries, name from sct_event_summary() order by event_code');
    expect(sum).toEqual([{ event_code: 'NEW2', entries: 1, name: null }, { event_code: 'OLD1', entries: 2, name: 'Scrimmage' }]);
    expect(await db.denied(captain, `select sct_delete_event('OLD1', '2026–27')`)).toBe(true);
    expect(await db.denied(captain, `delete from sct_events returning code`)).toBe(true);
    expect((await db.as(admin, `select sct_delete_event('OLD1', '2026–27') n`))[0].n).toBe(2);
    expect((await db.admin('select count(*)::int n from sct_entries'))[0].n).toBe(1);
    expect(await db.admin('select * from sct_events')).toEqual([]);
  });
});

describe('schedules typed in at the event', () => {
  it('scouts save the schedule; scouting a match marks the earlier ones played', async () => {
    const db = await createTestDb();
    await db.applyConfig(withModules(['scouting']), true);
    const member = await db.user('Member', { [TEAM_A]: 'member' });
    const [{ id }] = await db.admin(`insert into sct_templates (kind, fields) values ('match', '[]') returning id`);
    const schedule = JSON.stringify([{ n: 1, red: [11111, 22222], blue: [33333, 44444] }, { n: 2, red: [55555, 66666], blue: [77777, 88888] }]);
    await db.as(member, `insert into sct_events (code, name, schedule) values ('AKCMP', 'Alaska Championship', $1::jsonb)`, [schedule]);
    expect(await db.denied(member, `update sct_events set schedule = '{"n":1}'::jsonb where code = 'AKCMP' returning code`)).toBe(true);
    await db.as(member, `insert into sct_entries (template_id, event_code, match_label, team_number, scout) values ($1, 'akcmp', 'Q2', 55555, $2)`, [id, member]);
    expect((await db.admin(`select now_playing from sct_events where code = 'AKCMP'`))[0].now_playing).toBe(3);
    // Catching up on an earlier match never moves it backwards.
    await db.as(member, `insert into sct_entries (template_id, event_code, match_label, team_number, scout) values ($1, 'AKCMP', 'Q1', 11111, $2)`, [id, member]);
    expect((await db.admin(`select now_playing from sct_events where code = 'AKCMP'`))[0].now_playing).toBe(3);
  });
});

describe('match notifications for our teams', () => {
  it('tells our team when to get ready and when to queue, shifted when the event runs late, once each', async () => {
    const db = await createTestDb();
    await db.applyConfig(withModules(['scouting']), true);
    const ours = await db.user('Ours', { [TEAM_A]: 'member' });
    const other = await db.user('Other', { [TEAM_B]: 'member' });
    // Team A is 12345. Q1 starts in 60 min, Q2 (ours) in 30, Q3 (ours) in 12, Q4 in 3 hours.
    const at = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
    const schedule = JSON.stringify([
      { n: 1, red: [11111, 22222], blue: [33333, 44444], at: at(60) },
      { n: 2, red: [12345, 22222], blue: [33333, 44444], at: at(30) },
      { n: 3, red: [11111, 22222], blue: [12345, 44444], at: at(12) },
      { n: 4, red: [12345, 22222], blue: [33333, 44444], at: at(180) },
    ]);
    await db.as(ours, `insert into sct_events (code, name, schedule) values ('AKM2', 'Meet 2', $1::jsonb)`, [schedule]);
    expect(await db.denied(ours, 'select sct_send_match_alerts(15, 40)')).toBe(true);
    expect((await db.admin('select sct_send_match_alerts(15, 40) n'))[0].n).toBe(2);
    const notes = await db.admin(`select user_id, type, ref from notifications where type like 'scouting.%' order by ref`);
    expect(notes).toEqual([
      { user_id: ours, type: 'scouting.soon', ref: 'scouting:match:AKM2.2.12345' },
      { user_id: ours, type: 'scouting.queue', ref: 'scouting:match:AKM2.3.12345' },
    ]);
    // Running again sends nothing new.
    expect((await db.admin('select sct_send_match_alerts(15, 40) n'))[0].n).toBe(0);
    // Words on the phone.
    const [text] = await db.admin(`select * from sct_alert_text('scouting:match:AKM2.3.12345')`);
    expect(text.title).toMatch(/^Q3 in about 1[12] min$/);
    expect(text.body).toMatch(/^12345 Blue with 44444 vs 11111 and 22222 · around /);
    // Q1 was printed for 20 minutes ago and is only on the field now: the event is running 20 minutes late.
    await db.admin(`update sct_events set schedule = jsonb_set(schedule, '{0,at}', to_jsonb($1::text)), now_playing = 1 where code = 'AKM2'`, [at(-20)]);
    const [late] = await db.admin(`select * from sct_alert_text('scouting:match:AKM2.3.12345')`);
    expect(late.body).toMatch(/\(running 20 min late\)$/);
    expect(await db.as(other, 'select n from sct_alerts')).toHaveLength(2);
    expect(await db.denied(ours, `insert into sct_alerts (season, code, n, team_number, kind) values ('x', 'AKM2', 9, 12345, 'queue')`)).toBe(true);
  });
});

describe('rank notifications for our teams', () => {
  it('tells our team when its rank first appears and when it changes, not when it stays the same', async () => {
    const db = await createTestDb();
    await db.applyConfig(withModules(['scouting']), true);
    const ours = await db.user('Ours', { [TEAM_A]: 'member' });
    const schedule = JSON.stringify([{ n: 1, red: [12345, 22222], blue: [33333, 44444] }]);
    await db.as(ours, `insert into sct_events (code, name, schedule) values ('AKM2', 'League Meet 2', $1::jsonb)`, [schedule]);
    const answer = (rank: number) => JSON.stringify({ data: { eventByCode: { teams: [{ teamNumber: 12345, stats: { rank } }, { teamNumber: 22222, stats: { rank: 1 } }] } } });
    const apply = async (rank: number) => (await db.admin(`select sct_apply_ranks('2026–27', 'AKM2', $1::jsonb) n`, [answer(rank)]))[0].n;
    expect(await db.denied(ours, `select sct_apply_ranks('2026–27', 'AKM2', '{}'::jsonb)`)).toBe(true);
    expect(await apply(7)).toBe(1);
    expect(await apply(7)).toBe(0);
    expect(await apply(4)).toBe(1);
    const notes = await db.admin(`select user_id, type, ref from notifications where type = 'scouting.rank'`);
    expect(notes).toEqual([
      { user_id: ours, type: 'scouting.rank', ref: 'scouting:rank:AKM2.12345' },
      { user_id: ours, type: 'scouting.rank', ref: 'scouting:rank:AKM2.12345' },
    ]);
    expect(await db.admin(`select * from sct_alert_text('scouting:rank:AKM2.12345')`)).toEqual([
      { title: '12345 is now ranked 4th', body: 'Up from 7th at League Meet 2' },
    ]);
    await apply(11);
    expect((await db.admin(`select body from sct_alert_text('scouting:rank:AKM2.12345')`))[0].body).toBe('Down from 4th at League Meet 2');
    // Without pg_net (as in tests) asking FTCScout does nothing rather than failing.
    expect((await db.admin('select sct_rank_request() n'))[0].n).toBe(0);
    expect(await db.as(ours, 'select * from sct_rank_requests')).toEqual([]);
    expect(await db.denied(ours, `insert into sct_rank_requests (request_id, season, code) values (1, 'x', 'AKM2')`)).toBe(true);
  });
});

describe('copying scouting between events', () => {
  it('copies pit and match scouting once, keeps who scouted it, and never counts as the new event’s matches', async () => {
    const db = await createTestDb();
    await db.applyConfig(withModules(['scouting']), true);
    const a = await db.user('Scout A', { [TEAM_A]: 'member' });
    const b = await db.user('Scout B', { [TEAM_A]: 'member' });
    const [{ id }] = await db.admin(`insert into sct_templates (kind, fields) values ('match', '[]') returning id`);
    for (const [kind, label, team, who] of [['match', 'Q3', 11111, a], ['match', 'Q4', 22222, b], ['pit', null, 11111, a], ['pit', null, 33333, b]] as const)
      await db.as(who, `insert into sct_entries (template_id, kind, event_code, match_label, team_number, data, scout) values ($1, $2, 'AKM1', $3, $4, '{"auto": 3}', $5)`, [id, kind, label, team, who]);
    const schedule = JSON.stringify([{ n: 3, red: [11111, 1], blue: [2, 3] }]);
    await db.as(a, `insert into sct_events (code, name, schedule) values ('AKM2', 'Meet 2', $1::jsonb)`, [schedule]);

    // Only teams at the new event, pit + match.
    expect((await db.as(b, `select sct_copy_entries('akm1', 'AKM2', true, true, '{11111,33333}') n`))[0].n).toBe(3);
    const copied = await db.admin(`select kind, match_label, team_number, scout, copied_from from sct_entries where event_code = 'AKM2' order by kind, team_number`);
    expect(copied).toEqual([
      { kind: 'match', match_label: 'Q3', team_number: 11111, scout: a, copied_from: 'AKM1' },
      { kind: 'pit', match_label: null, team_number: 11111, scout: a, copied_from: 'AKM1' },
      { kind: 'pit', match_label: null, team_number: 33333, scout: b, copied_from: 'AKM1' },
    ]);
    // A copied Q3 isn't progress at Meet 2.
    expect((await db.admin(`select now_playing from sct_events where code = 'AKM2'`))[0].now_playing).toBeNull();
    // Copying again brings only what's new; copying back into Meet 1 brings nothing.
    expect((await db.as(a, `select sct_copy_entries('AKM1', 'AKM2', true, true) n`))[0].n).toBe(1);
    expect((await db.as(a, `select sct_copy_entries('AKM2', 'AKM1', true, true) n`))[0].n).toBe(0);
    expect(await db.denied(a, `select sct_copy_entries('AKM1', 'akm1', true, true)`)).toBe(true);
    const outsider = await db.user('Outsider', {});
    expect(await db.denied(outsider, `select sct_copy_entries('AKM1', 'AKM3', true, true)`)).toBe(true);
  });
});

describe('league ranks', () => {
  it('finds our league from FIRST, keeps its rankings, and lets the scoreboard rank win for the day', async () => {
    const db = await createTestDb();
    await db.applyConfig(withModules(['scouting']), true);
    const admin = await db.user('Admin', { [TEAM_A]: 'mentor' }, { admin: true });
    const scout = await db.user('Scout', { [TEAM_A]: 'member' });
    // The API key: admins only, never readable.
    expect(await db.denied(scout, `select sct_set_ftc_api_key('tundra', 'SECRET-KEY')`)).toBe(true);
    await db.as(admin, `select sct_set_ftc_api_key('tundra', 'SECRET-KEY')`);
    expect((await db.as(scout, 'select connected, error from sct_ftc_api_status()'))[0]).toEqual({ connected: true, error: null });
    expect(await db.denied(scout, `select value from teamhub_private.config where key = 'ftc_api_auth'`)).toBe(true);
    expect((await db.admin(`select convert_from(decode(value, 'base64'), 'UTF8') v from teamhub_private.config where key = 'ftc_api_auth'`))[0].v).toBe('tundra:SECRET-KEY');

    // FIRST's answers (Team A is 12345).
    await db.admin(`select sct_apply_team_events('2026–27', 12345, $1::jsonb)`, [JSON.stringify({ events: [
      { code: 'USAKSCM1', regionCode: 'USAK', leagueCode: 'SC', dateStart: '2026-11-14T00:00:00' },
      { code: 'USAKCMP', regionCode: 'USAK', leagueCode: null, dateStart: '2027-02-20T00:00:00' },
    ] })]);
    const ranks = (r: number) => JSON.stringify({ rankings: [{ rank: r, teamNumber: 12345, wins: 4, losses: 1, ties: 0, matchesPlayed: 5 }, { rank: 1, teamNumber: 22323 }] });
    expect((await db.admin(`select sct_apply_league_ranks('2026–27', 'USAK', 'SC', $1::jsonb) n`, [ranks(7)]))[0].n).toBe(0); // first time: no "change"
    expect((await db.as(scout, 'select rank, source, region, league from sct_league_rank(12345)'))[0]).toEqual({ rank: 7, source: 'first', region: 'USAK', league: 'SC' });
    expect((await db.admin(`select sct_apply_league_ranks('2026–27', 'USAK', 'SC', $1::jsonb) n`, [ranks(5)]))[0].n).toBe(1);
    expect((await db.admin(`select * from sct_alert_text('scouting:league:12345.5.7.f')`))[0]).toEqual({ title: '12345 is now 5th in the league', body: 'Up from 7th · FIRST’s league rankings'.replace('’', "'") });

    // The scoreboard says 3rd: it wins for the day and tells the team.
    await db.as(scout, `select sct_type_league_rank(12345, 3, 'USAKSCM2')`);
    expect((await db.as(scout, 'select rank, source from sct_league_rank(12345)'))[0]).toEqual({ rank: 3, source: 'scoreboard' });
    const notes = await db.admin(`select ref from notifications where type = 'scouting.league' and user_id = $1 order by id`, [scout]);
    expect(notes.map((n) => n.ref)).toEqual(['scouting:league:12345.5.7.f', 'scouting:league:12345.3.5.s']);
    // While the scoreboard rank is fresh, FIRST's older ranking doesn't send a notification.
    expect((await db.admin(`select sct_apply_league_ranks('2026–27', 'USAK', 'SC', $1::jsonb) n`, [ranks(6)]))[0].n).toBe(0);
    expect(await db.denied(scout, `select sct_type_league_rank(22323, 1)`)).toBe(true); // not our team
    expect(await db.denied(scout, `insert into sct_league_typed (season, team_number, rank) values ('2026–27', 12345, 1)`)).toBe(true);
    // Without pg_net (tests) asking FIRST does nothing rather than failing.
    expect((await db.admin('select sct_league_request() n'))[0].n).toBe(0);
  });
});

describe('league sync end to end (pg_net stand-in)', () => {
  it('finds the league, asks for its rankings right away, stores them, and explains problems to admins', async () => {
    const db = await createTestDb();
    await db.applyConfig(withModules(['scouting']), true);
    const admin = await db.user('Admin', { [TEAM_A]: 'mentor' }, { admin: true });
    const scout = await db.user('Scout', { [TEAM_A]: 'member' });
    // Stand-in for pg_net: requests are logged; the test plays FIRST and writes the answers.
    for (const sql of [
      'create schema if not exists net',
      'create table net.calls (id bigserial primary key, url text, headers jsonb)',
      'create table net._http_response (id bigint, status_code int, content_type text, headers jsonb, content text, timed_out boolean, error_msg text, created timestamptz default now())',
      `create function net.http_get(url text, params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000) returns bigint
        language sql as $$ insert into net.calls (url, headers) values (url, headers) returning id $$`,
    ])
      await db.admin(sql);
    const answer = async (status: number, body: unknown, url = '') => {
      const [c] = await db.admin(`select id, url, headers from net.calls where id not in (select id from net._http_response) and url like '%' || $1 || '%' order by id limit 1`, [url]);
      await db.admin(`insert into net._http_response (id, status_code, content) values ($1, $2, $3)`, [c.id, status, JSON.stringify(body)]);
      return c as { url: string; headers: Record<string, string> };
    };

    expect((await db.admin('select sct_league_request() n'))[0].n).toBe(0); // no key yet
    await db.as(admin, `select sct_set_ftc_api_key('tundra', 'KEY')`);
    expect(await db.denied(scout, 'select sct_league_sync_now()')).toBe(true);
    expect((await db.as(admin, 'select sct_league_sync_now() n'))[0].n).toBe(2); // both teams' events
    const ev = await answer(200, { events: [{ code: 'USAKSCM2', regionCode: 'USAK', leagueCode: 'SC', dateStart: '2026-12-12T00:00:00' }] }, 'teamNumber=12345');
    await answer(200, { events: [{ code: 'USAKCMP', regionCode: 'USAK', leagueCode: null, dateStart: '2027-02-20T00:00:00' }] }, 'teamNumber=');
    expect(ev.url).toBe('https://ftc-api.firstinspires.org/v2.0/2026/events?teamNumber=12345');
    expect(ev.headers.Authorization).toBe(`Basic ${Buffer.from('tundra:KEY').toString('base64')}`);
    await db.admin('select sct_league_collect()');
    // The league was found and its rankings asked for in the same step.
    const rk = await answer(200, { rankings: [{ rank: 2, teamNumber: 12345 }, { rank: 1, teamNumber: 22323 }] }, 'rankings');
    expect(rk.url).toBe('https://ftc-api.firstinspires.org/v2.0/2026/leagues/rankings/USAK/SC');
    await db.admin('select sct_league_collect()');
    expect((await db.as(scout, 'select rank, source from sct_league_rank(12345)'))[0]).toEqual({ rank: 2, source: 'first' });
    const status = (await db.as(admin, 'select sct_league_status() s'))[0].s;
    // Team B has no league events: explained, and Team A's league still works.
    expect(status).toMatchObject({ connected: true, waiting: 0, leagues: [{ team: 12345, region: 'USAK', league: 'SC', ranked: 2 }] });
    expect(status.synced_at).toBeTruthy();

    // A wrong key is explained.
    await db.admin('select sct_league_request()');
    await answer(401, { message: 'Unauthorized' }, 'rankings');
    await db.admin('select sct_league_collect()');
    expect((await db.as(admin, 'select sct_league_status() s'))[0].s.error).toMatch(/didn't accept the API username or key/);
    expect((await db.as(scout, 'select sct_league_status() s'))[0].s.error).toBeNull(); // details for admins only

    // Phone text is short.
    expect((await db.admin(`select * from sct_push_text('scouting.league', 'scouting:league:12345.2.5.f')`))[0]).toEqual({ title: 'League rank: 2nd (up from 5th)', body: '12345 · FIRST league rankings' });
  });

  it('puts the match in the title for match notifications', async () => {
    const db = await createTestDb();
    await db.applyConfig(withModules(['scouting']), true);
    const ours = await db.user('Ours', { [TEAM_A]: 'member' });
    const at = new Date(Date.now() + 15 * 60_000).toISOString();
    await db.as(ours, `insert into sct_events (code, name, schedule) values ('AKM2', 'League Meet 2', $1::jsonb)`, [JSON.stringify([{ n: 12, red: [12345, 22222], blue: [33333, 44444], at }])]);
    const [q] = await db.admin(`select * from sct_push_text('scouting.queue', 'scouting:match:AKM2.12.12345')`);
    expect(q.title).toBe('Queue now: Q12 · Red');
    expect(q.body).toMatch(/^12345 with 22222 · starts ~\d{1,2}:\d{2} [AP]M$/);
    const [s] = await db.admin(`select * from sct_push_text('scouting.soon', 'scouting:match:AKM2.12.12345')`);
    expect(s.title).toMatch(/^Q12 in 1[45] min · Red$/);
  });
});
